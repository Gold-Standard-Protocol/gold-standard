import type { NextFunction, Request, RequestHandler, Response } from 'express';

import { clientKey, RATE_MAP_MAX_SIZE, siteKey } from './rateLimiter';

/**
 * A second, much tighter limit for the one procedure that writes: the referral binding. It
 * runs after the general limiter, so a request it counts has already passed that one. A
 * client (an IPv4 address or an IPv6 /64, as the general limiter keys it) gets a few binds
 * per hour. An IPv6 request also counts against its /48, as in the general limiter
 : a /48 holds 65,536 /64s, so one holder could otherwise rotate through them and
 * multiply its allowance by that number. A request passes only when both buckets have room
 * and is counted in both; a refused one is counted in neither.
 *
 * Only a POST is counted: tRPC answers any other method on a mutation with 405 and does no
 * work for it. There is no process-wide count here. The one thing that must be bounded for
 * the whole process, signature checks through the RPC endpoint, is counted where that call
 * is made (libs/trpc points/referral.ts), so requests that never reach it cannot use up the
 * allowance of the wallets that need it. Every other request passes straight through,
 * uncounted.
 */
export interface BindLimiterOptions {
  /** The tRPC path of the bind procedure, BIND_REFERRAL_PATH in libs/trpc. */
  path: string;
  perClientPerHour: number;
  /** Binds per hour for one IPv6 /48. */
  perSitePerHour: number;
  maxKeys?: number;
  /** Injected clock for specs; defaults to Date.now. */
  now?: () => number;
}

export interface BindLimiter {
  handle: RequestHandler;
  /** Live windows (clients and /48 sites), for specs and diagnostics. */
  size: () => number;
  /** Drops every expired window; runs on a timer in production. */
  prune: () => void;
  dispose: () => void;
}

interface FixedWindow {
  count: number;
  windowStart: number;
}

interface Bucket {
  key: string;
  limit: number;
  live: FixedWindow | undefined;
}

export const BIND_CLIENT_WINDOW_MS = 60 * 60_000;
const COUNTED_METHOD = 'POST';

/** The procedures a request names, read the way the tRPC adapter and requestCost read them. */
const proceduresOf = (req: Pick<Request, 'path'>): string[] => {
  const rawPath = req.path.replace(/^\//, '');
  try {
    return decodeURIComponent(rawPath).split(',');
  } catch {
    return rawPath.split(/,|%2c/i);
  }
};

const secondsUntil = (deadline: number, now: number): number => Math.max(1, Math.ceil((deadline - now) / 1000));

export function createBindLimiter(options: BindLimiterOptions): BindLimiter {
  const now = options.now ?? Date.now;
  const maxKeys = options.maxKeys ?? RATE_MAP_MAX_SIZE;
  // Insertion order doubles as window-start order because a reset window is re-inserted.
  const windows = new Map<string, FixedWindow>();

  const prune = (): void => {
    const at = now();
    for (const [key, window] of windows) {
      if (at - window.windowStart >= BIND_CLIENT_WINDOW_MS) windows.delete(key);
    }
  };

  const timer = setInterval(prune, BIND_CLIENT_WINDOW_MS);
  timer.unref();

  const bucketFor = (key: string, limit: number, at: number): Bucket => {
    const existing = windows.get(key);
    const live = existing !== undefined && at - existing.windowStart < BIND_CLIENT_WINDOW_MS ? existing : undefined;
    return { key, limit, live };
  };

  const record = ({ key, live }: Bucket, at: number): void => {
    if (live) {
      windows.set(key, { ...live, count: live.count + 1 });
      return;
    }
    if (windows.has(key)) windows.delete(key);
    else if (windows.size >= maxKeys) {
      const oldest = windows.keys().next();
      if (!oldest.done) windows.delete(oldest.value);
    }
    windows.set(key, { count: 1, windowStart: at });
  };

  const refuse = (res: Response, deadline: number, at: number): void => {
    res.setHeader('Retry-After', String(secondsUntil(deadline, at)));
    res.status(429).json({ error: 'Too many requests' });
  };

  const handle = (req: Request, res: Response, next: NextFunction): void => {
    const procedures = proceduresOf(req);
    if (!procedures.includes(options.path)) {
      next();
      return;
    }
    if (procedures.length > 1) {
      res.status(400).json({ error: 'bindReferral cannot be batched' });
      return;
    }
    if (req.method !== COUNTED_METHOD) {
      next();
      return;
    }
    const at = now();
    const site = siteKey(req.ip);
    const buckets = [
      bucketFor(clientKey(req.ip), options.perClientPerHour, at),
      ...(site === undefined ? [] : [bucketFor(site, options.perSitePerHour, at)]),
    ];
    const full = buckets.find((bucket) => (bucket.live?.count ?? 0) >= bucket.limit);
    if (full) {
      refuse(res, (full.live?.windowStart ?? at) + BIND_CLIENT_WINDOW_MS, at);
      return;
    }
    // Counted only when every bucket has room, as the general limiter counts its buckets.
    buckets.forEach((bucket) => record(bucket, at));
    next();
  };

  return { handle, size: () => windows.size, prune, dispose: () => clearInterval(timer) };
}
