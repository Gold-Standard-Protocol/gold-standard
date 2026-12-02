import { pointsApiSurface } from './pointsSurface';

const BIND_LIMIT = { path: 'pointsRouter.bindReferral', perClientPerHour: 10, perSitePerHour: 160 };

describe('pointsApiSurface', () => {
  it('adds nothing while the program is off: no bind limiter and no larger body cap', () => {
    expect(pointsApiSurface(false, BIND_LIMIT)).toEqual({ bindLimit: undefined, trpc: {} });
  });

  it('mounts the bind limiter and admits the larger body on the bind path alone while it is on', () => {
    expect(pointsApiSurface(true, BIND_LIMIT)).toEqual({
      bindLimit: BIND_LIMIT,
      trpc: { largeBodyPath: 'pointsRouter.bindReferral' },
    });
  });
});
