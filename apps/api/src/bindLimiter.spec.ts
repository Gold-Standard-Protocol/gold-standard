import type { NextFunction, Request, Response } from 'express';
import { BIND_CLIENT_WINDOW_MS, createBindLimiter, type BindLimiter } from './bindLimiter';

const BIND = 'pointsRouter.bindReferral';

interface Outcome {
  passed: boolean;
  status: number | undefined;
  body: unknown;
  retryAfter: string | undefined;
}

const send = (limiter: BindLimiter, path: string, ip = '203.0.113.7', method = 'POST'): Outcome => {
  const outcome: Outcome = { passed: false, status: undefined, body: undefined, retryAfter: undefined };
  const res = {
    setHeader: (name: string, value: string) => {
      if (name === 'Retry-After') outcome.retryAfter = value;
    },
    status: (code: number) => {
      outcome.status = code;
      return res;
    },
    json: (body: unknown) => {
      outcome.body = body;
      return res;
    },
  };
  const next: NextFunction = () => {
    outcome.passed = true;
  };
  limiter.handle({ path, ip, method } as unknown as Request, res as unknown as Response, next);
  return outcome;
};

describe('createBindLimiter', () => {
  let now = 1_000_000;
  let limiter: BindLimiter;
  const create = (overrides: Partial<Parameters<typeof createBindLimiter>[0]> = {}): BindLimiter => {
    limiter = createBindLimiter({ path: BIND, perClientPerHour: 3, perSitePerHour: 100, now: () => now, ...overrides });
    return limiter;
  };

  afterEach(() => limiter.dispose());

  it('passes every other procedure straight through, uncounted', () => {
    create({ perClientPerHour: 1 });
    for (let i = 0; i < 50; i += 1) {
      expect(send(limiter, '/pointsRouter.leaderboard').passed).toBe(true);
      expect(send(limiter, '/vaultsRouter.owners,pointsRouter.account').passed).toBe(true);
      expect(send(limiter, '/').passed).toBe(true);
    }
    expect(limiter.size()).toBe(0);
    expect(send(limiter, `/${BIND}`).passed).toBe(true);
  });

  it('does not mistake a longer or shorter procedure name for the bind', () => {
    create({ perClientPerHour: 1 });
    expect(send(limiter, `/${BIND}Twice`).passed).toBe(true);
    expect(send(limiter, '/pointsRouter.bind').passed).toBe(true);
    expect(limiter.size()).toBe(0);
  });

  it('allows a client its binds per hour, then answers 429 with Retry-After until the hour is over', () => {
    create();
    for (let i = 0; i < 3; i += 1) expect(send(limiter, `/${BIND}`).passed).toBe(true);
    now += 10 * 60_000;
    const refused = send(limiter, `/${BIND}`);
    expect(refused).toEqual({ passed: false, status: 429, body: { error: 'Too many requests' }, retryAfter: String(50 * 60) });
    now += 50 * 60_000 - 1;
    expect(send(limiter, `/${BIND}`).status).toBe(429);
    now += 1;
    expect(send(limiter, `/${BIND}`).passed).toBe(true);
  });

  it('counts each client on its own: an IPv4 address, or an IPv6 /64', () => {
    create({ perClientPerHour: 1 });
    expect(send(limiter, `/${BIND}`, '203.0.113.1').passed).toBe(true);
    expect(send(limiter, `/${BIND}`, '203.0.113.2').passed).toBe(true);
    expect(send(limiter, `/${BIND}`, '203.0.113.1').status).toBe(429);
    expect(send(limiter, `/${BIND}`, '2001:db8:1:2::1').passed).toBe(true);
    expect(send(limiter, `/${BIND}`, '2001:db8:1:2:ffff::9').status).toBe(429);
    expect(send(limiter, `/${BIND}`, '2001:db8:1:3::1').passed).toBe(true);
  });

  it('counts an IPv6 request against its /48 as well, so rotating /64s does not multiply the allowance', () => {
    create({ perClientPerHour: 3, perSitePerHour: 5 });
    // One /48, a fresh /64 for every request: each client bucket is new, the site bucket is not.
    for (let i = 0; i < 5; i += 1) expect(send(limiter, `/${BIND}`, `2001:db8:1:${i.toString(16)}::1`).passed).toBe(true);
    now += 10 * 60_000;
    const refused = send(limiter, `/${BIND}`, '2001:db8:1:ffff::1');
    expect(refused.status).toBe(429);
    expect(refused.retryAfter).toBe(String(50 * 60));
    // A request the site bucket refused is not counted against its /64.
    expect(limiter.size()).toBe(6);
    // Another /48 and an IPv4 client are untouched.
    expect(send(limiter, `/${BIND}`, '2001:db8:2:1::1').passed).toBe(true);
    expect(send(limiter, `/${BIND}`, '198.51.100.1').passed).toBe(true);
    now += 50 * 60_000;
    expect(send(limiter, `/${BIND}`, '2001:db8:1:ffff::1').passed).toBe(true);
  });

  it('does not count a request the client bucket refused against its /48', () => {
    create({ perClientPerHour: 1, perSitePerHour: 2 });
    expect(send(limiter, `/${BIND}`, '2001:db8:1:1::1').passed).toBe(true);
    for (let i = 0; i < 10; i += 1) expect(send(limiter, `/${BIND}`, '2001:db8:1:1::2').status).toBe(429);
    expect(send(limiter, `/${BIND}`, '2001:db8:1:2::1').passed).toBe(true);
  });

  it('has no process-wide count: one party cannot use up the allowance of every other client', () => {
    create({ perClientPerHour: 1, perSitePerHour: 1 });
    // 500 requests in one minute from 500 /48s; a separate client still gets through.
    for (let i = 0; i < 500; i += 1) expect(send(limiter, `/${BIND}`, `2001:db8:${i.toString(16)}::1`).passed).toBe(true);
    expect(send(limiter, `/${BIND}`, '198.51.100.9').passed).toBe(true);
  });

  it('counts only a POST: tRPC refuses any other method on the mutation and does no work for it', () => {
    create({ perClientPerHour: 1 });
    for (let i = 0; i < 10; i += 1) expect(send(limiter, `/${BIND}`, '198.51.100.1', 'GET').passed).toBe(true);
    expect(limiter.size()).toBe(0);
    expect(send(limiter, `/${BIND}`, '198.51.100.1').passed).toBe(true);
    expect(send(limiter, `/${BIND}`, '198.51.100.1').status).toBe(429);
  });

  it('refuses the bind inside a batch, plain or with an encoded comma', () => {
    create();
    const expected = { passed: false, status: 400, body: { error: 'bindReferral cannot be batched' }, retryAfter: undefined };
    expect(send(limiter, `/${BIND},pointsRouter.account`)).toEqual(expected);
    expect(send(limiter, `/pointsRouter.account%2C${BIND}`)).toEqual(expected);
    expect(send(limiter, `/${BIND},${BIND}`)).toEqual(expected);
    expect(limiter.size()).toBe(0);
  });

  it('reads a path that cannot be decoded without throwing', () => {
    create();
    expect(send(limiter, `/%E0%A4%A,${BIND}`).status).toBe(400);
    expect(send(limiter, '/%E0%A4%A').passed).toBe(true);
  });

  it('caps the client map, evicting the oldest window first', () => {
    create({ maxKeys: 3 });
    for (let i = 1; i <= 4; i += 1) {
      now += 1;
      send(limiter, `/${BIND}`, `198.51.100.${i}`);
    }
    expect(limiter.size()).toBe(3);
    // The first client was evicted, so it starts a fresh window.
    for (let i = 0; i < 3; i += 1) expect(send(limiter, `/${BIND}`, '198.51.100.1').passed).toBe(true);
  });

  it('prunes expired client windows', () => {
    create();
    send(limiter, `/${BIND}`, '198.51.100.1');
    now += BIND_CLIENT_WINDOW_MS / 2;
    send(limiter, `/${BIND}`, '198.51.100.2');
    now += BIND_CLIENT_WINDOW_MS / 2;
    limiter.prune();
    expect(limiter.size()).toBe(1);
  });

  it('keeps the process free to exit: the prune timer is unreferenced', () => {
    const unref = jest.fn();
    const timer = jest.spyOn(global, 'setInterval').mockReturnValue({ unref } as unknown as NodeJS.Timeout);
    create();
    expect(timer).toHaveBeenCalledWith(expect.any(Function), BIND_CLIENT_WINDOW_MS);
    expect(unref).toHaveBeenCalledTimes(1);
    timer.mockRestore();
  });
});
