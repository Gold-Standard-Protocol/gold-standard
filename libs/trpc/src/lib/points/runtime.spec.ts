import type { LedgerConfig } from '../ledger/env';

const redisConstructor = jest.fn();
let config: LedgerConfig | undefined;

jest.mock('ioredis', () => {
  const Redis = jest.fn().mockImplementation((...args: unknown[]) => {
    redisConstructor(...args);
    return { on: jest.fn(), disconnect: jest.fn() };
  });
  return { __esModule: true, default: Redis, Redis };
});
jest.mock('../ledger/env', () => ({ getLedgerConfig: () => config }));

import { getLedgerRuntime } from '../ledger/runtime';
import { testConfig } from '../ledger/testSupport';
import { getPointsRuntime } from './runtime';

describe('getPointsRuntime', () => {
  it('is undefined and opens nothing while the ledger is off', () => {
    config = undefined;
    expect(getPointsRuntime()).toBeUndefined();
    expect(getPointsRuntime()).toBeUndefined();
    expect(redisConstructor).not.toHaveBeenCalled();
  });

  it('shares the ledger router store, so one Redis client serves both surfaces', () => {
    config = testConfig();
    const runtime = getPointsRuntime();
    expect(runtime?.config).toBe(config);
    expect(Object.keys(runtime ?? {}).sort()).toEqual(['chainVerifications', 'client', 'config', 'store']);
    expect(runtime?.store).toBe(getLedgerRuntime()?.store);
    expect(getPointsRuntime()).toBe(runtime);
    expect(redisConstructor).toHaveBeenCalledTimes(1);
  });

  it('allows sixty signature checks through the RPC endpoint a minute', () => {
    const budget = getPointsRuntime()?.chainVerifications;
    const taken = Array.from({ length: 61 }, () => budget?.take());
    expect(taken.filter(Boolean)).toHaveLength(60);
    expect(taken[60]).toBe(false);
  });
});
