import type { TRPCMiddlewareOptions } from '@goldstandard/trpc';

import type { BindLimiterOptions } from './bindLimiter';

export interface PointsApiSurface {
  /** The bind limiter to mount; none while the program is off. */
  bindLimit: BindLimiterOptions | undefined;
  trpc: TRPCMiddlewareOptions;
}

/**
 * What the points program adds to the API shell. Off, it adds nothing: no bind limiter and
 * the 1 KiB body cap on every path, exactly as before the program existed. On, the bind
 * procedure gets its limiter and, alone, the larger body a Safe signature needs.
 */
export const pointsApiSurface = (programOn: boolean, bindLimit: BindLimiterOptions): PointsApiSurface =>
  programOn ? { bindLimit, trpc: { largeBodyPath: bindLimit.path } } : { bindLimit: undefined, trpc: {} };
