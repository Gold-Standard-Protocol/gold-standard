import { randomBytes } from 'node:crypto';
import type { Redis } from 'ioredis';
import { newAccount } from '../ledger/account';
import type { LedgerAccount } from '../ledger/account';
import type { LedgerMeta } from '../ledger/codec';
import { ledgerKeys } from '../ledger/keys';
import type { LedgerKeys } from '../ledger/keys';
import { LEDGER_STATE_TTL_MS } from '../ledger/limits';
import { createMemoryLedgerStore } from '../ledger/memoryStore';
import { genesisMeta, newStateId } from '../ledger/meta';
import { createLedgerRedis } from '../ledger/redis';
import { createLedgerStore } from '../ledger/store';
import type { LedgerStore } from '../ledger/store';
import { testConfig } from '../ledger/testSupport';
import { decodeLeaderboard } from './codec';

const addr = (n: number): `0x${string}` => `0x${n.toString(16).padStart(40, '0')}`;
const account = (debt: bigint): LedgerAccount => ({ ...newAccount(1_800_000_000), debt });
const nextMeta = (meta: LedgerMeta, overrides: Partial<LedgerMeta> = {}): LedgerMeta => ({
  ...meta,
  stateId: newStateId(),
  ...overrides,
});
const board = { asOfBlock: 10n, asOfTimestamp: 5, participants: 1, entries: [{ a: addr(1), raw: 9n }] };

/** The points part of the store contract, the same for Redis and for the in-memory stand-in. */
const pointsStoreContract = (context: () => { store: LedgerStore; base: LedgerMeta; config: ReturnType<typeof testConfig> }): void => {
  it('commits income, leaderboard and meta together and reads them back', async () => {
    const { store, base } = context();
    const meta = nextMeta(base, { cursor: '10', accounts: 1 });
    const accepted = await store.commit(base.stateId, {
      meta,
      accounts: new Map([[addr(1), account(5n)]]),
      refincome: new Map([[addr(9), { raw: 77n, n: 2 }]]),
      leaderboard: board,
    });
    expect(accepted).toBe(true);
    const view = await store.readPointsView(addr(9));
    expect(view.account).toBeNull();
    expect(view.refincome).toBe('{"raw":"77","n":2}');
    expect(view.referral).toBeNull();
    expect((await store.readPointsView(addr(1))).account).not.toBeNull();
    const read = await store.readLeaderboard();
    expect(decodeLeaderboard(read.leaderboard)?.entries).toEqual(board.entries);
    expect(read.meta).toBe(view.meta);
    // The ledger's own account view is the two values it always was.
    expect(Object.keys(await store.readAccountView(addr(1))).sort()).toEqual(['account', 'meta']);
  });

  it('keeps the leaderboard and the income of an earlier commit when a later one names neither', async () => {
    const { store, base } = context();
    const first = nextMeta(base);
    await store.commit(base.stateId, { meta: first, accounts: new Map(), refincome: new Map([[addr(9), { raw: 1n, n: 1 }]]), leaderboard: board });
    await store.commit(first.stateId, { meta: nextMeta(first), accounts: new Map() });
    expect((await store.readLeaderboard()).leaderboard).not.toBeNull();
    expect((await store.readPointsView(addr(9))).refincome).toBe('{"raw":"1","n":1}');
  });

  it('resets the recomputable keys and keeps the referral bindings', async () => {
    const { store, base, config } = context();
    await store.bind(addr(5), { referrer: addr(6), boundAt: 1 }, 10);
    await store.commit(base.stateId, {
      meta: nextMeta(base),
      accounts: new Map([[addr(1), account(1n)]]),
      refincome: new Map([[addr(6), { raw: 0n, n: 1 }]]),
      leaderboard: board,
    });
    const fresh = genesisMeta(config, [123]);
    await store.reset(fresh);
    expect(await store.readMeta()).toEqual(fresh);
    expect((await store.loadAccounts()).size).toBe(0);
    expect(await store.readLeaderboard()).toEqual({ meta: expect.any(String), leaderboard: null });
    expect((await store.readPointsView(addr(6))).refincome).toBeNull();
    expect(await store.readBinding(addr(5))).toEqual({ referrer: addr(6), boundAt: 1 });
  });

  it('binds a wallet once: the second attempt answers the stored binding unchanged', async () => {
    const { store } = context();
    expect(await store.bind(addr(5), { referrer: addr(6), boundAt: 11 }, 10)).toEqual({ outcome: 'bound' });
    expect(await store.bind(addr(5), { referrer: addr(7), boundAt: 22 }, 10)).toEqual({
      outcome: 'exists',
      binding: { referrer: addr(6), boundAt: 11 },
    });
    expect(await store.readBinding(addr(5))).toEqual({ referrer: addr(6), boundAt: 11 });
    expect(await store.readBinding(addr(8))).toBeUndefined();
  });

  it('lets exactly one of many concurrent binds of one wallet win', async () => {
    const { store } = context();
    const attempts = await Promise.all(
      Array.from({ length: 20 }, (_, n) => store.bind(addr(5), { referrer: addr(100 + n), boundAt: n }, 10))
    );
    expect(attempts.filter((attempt) => attempt.outcome === 'bound')).toHaveLength(1);
    expect(attempts.filter((attempt) => attempt.outcome === 'exists')).toHaveLength(19);
  });

  it('refuses a new binding at the cap but still answers an existing one', async () => {
    const { store } = context();
    await store.bind(addr(1), { referrer: addr(9), boundAt: 1 }, 2);
    await store.bind(addr(2), { referrer: addr(9), boundAt: 1 }, 2);
    expect(await store.bind(addr(3), { referrer: addr(9), boundAt: 1 }, 2)).toEqual({ outcome: 'full' });
    expect((await store.bind(addr(1), { referrer: addr(8), boundAt: 5 }, 2)).outcome).toBe('exists');
    expect((await store.loadReferrals(-1))?.count).toBe(2);
  });

  it('refuses, in the same step that writes, a binding whose referrer is bound to the wallet', async () => {
    const { store } = context();
    await store.bind(addr(1), { referrer: addr(2), boundAt: 1 }, 10);
    expect(await store.bind(addr(2), { referrer: addr(1), boundAt: 2 }, 10)).toEqual({ outcome: 'cycle' });
    expect(await store.readBinding(addr(2))).toBeUndefined();
  });

  it('lets only one of two wallets that name each other at once be bound, every time', async () => {
    const { store } = context();
    for (let round = 0; round < 25; round += 1) {
      const left = addr(1_000 + 2 * round);
      const right = addr(1_001 + 2 * round);
      const outcomes = await Promise.all([
        store.bind(left, { referrer: right, boundAt: 1 }, 1_000),
        store.bind(right, { referrer: left, boundAt: 1 }, 1_000),
      ]);
      expect(outcomes.map((outcome) => outcome.outcome).sort()).toEqual(['bound', 'cycle']);
    }
  });

  it('drops bindings by wallet and leaves the others', async () => {
    const { store } = context();
    for (let n = 1; n <= 4; n += 1) await store.bind(addr(n), { referrer: addr(9), boundAt: n }, 10);
    await store.dropBindings([addr(2), addr(3), addr(77)]);
    await store.dropBindings([]);
    expect([...((await store.loadReferrals(-1))?.bindings.keys() ?? [])].sort()).toEqual([addr(1), addr(4)]);
  });

  it('loads the referrals only when their number changed', async () => {
    const { store } = context();
    expect(await store.loadReferrals(0)).toBeUndefined();
    await store.bind(addr(1), { referrer: addr(9), boundAt: 4 }, 10);
    expect(await store.loadReferrals(0)).toEqual({ count: 1, bindings: new Map([[addr(1), { referrer: addr(9), boundAt: 4 }]]), invalid: 0 });
    expect(await store.loadReferrals(1)).toBeUndefined();
  });
};

describe('points store, in memory', () => {
  const config = testConfig();
  let store: ReturnType<typeof createMemoryLedgerStore>;
  let base: LedgerMeta;

  beforeEach(async () => {
    store = createMemoryLedgerStore();
    base = genesisMeta(config, []);
    await store.reset(base);
  });

  pointsStoreContract(() => ({ store, base, config }));

  it('leaves unreadable bindings out of a load and fails loudly on a direct read', async () => {
    store.raw.referrals.set(addr(2), 'garbage');
    expect(await store.loadReferrals(0)).toEqual({ count: 1, bindings: new Map(), invalid: 1 });
    await expect(store.readBinding(addr(2))).rejects.toThrow('unreadable');
    await expect(store.bind(addr(2), { referrer: addr(9), boundAt: 1 }, 10)).rejects.toThrow('unreadable');
    // An unreadable entry under the referrer is not a cycle.
    expect((await store.bind(addr(3), { referrer: addr(2), boundAt: 3 }, 10)).outcome).toBe('bound');
  });
});

// Runs against a real Redis when REDIS_HOST is set (REDIS_HOST=127.0.0.1 npx nx test trpc);
// skipped otherwise. Every key sits under a vault scope made for this run and is deleted after.
const describeWithRedis = process.env['REDIS_HOST'] ? describe : describe.skip;

describeWithRedis('points store on Redis', () => {
  const config = testConfig({ vault: `0x${randomBytes(20).toString('hex')}` });
  let redis: Redis;
  let keys: LedgerKeys;
  let store: LedgerStore;
  let base: LedgerMeta;

  beforeAll(() => {
    redis = createLedgerRedis('points store spec');
    keys = ledgerKeys(config.chainId, config.vault);
    store = createLedgerStore(redis, keys);
  });

  beforeEach(async () => {
    await redis.del(...Object.values(keys));
    base = genesisMeta(config, []);
    await store.reset(base);
  });

  afterAll(async () => {
    await redis.del(...Object.values(keys));
    redis.disconnect();
  });

  pointsStoreContract(() => ({ store, base, config }));

  it('refreshes the seven day TTL on every commit and never puts one on the referrals', async () => {
    await store.bind(addr(5), { referrer: addr(6), boundAt: 1 }, 10);
    const meta = nextMeta(base);
    await store.commit(base.stateId, {
      meta,
      accounts: new Map([[addr(1), account(1n)]]),
      refincome: new Map([[addr(6), { raw: 0n, n: 1 }]]),
      leaderboard: board,
    });
    for (const key of [keys.meta, keys.accounts, keys.refincome, keys.leaderboard]) {
      const ttl = await redis.pttl(key);
      expect(ttl).toBeGreaterThan(LEDGER_STATE_TTL_MS - 60_000);
      expect(ttl).toBeLessThanOrEqual(LEDGER_STATE_TTL_MS);
    }
    expect(await redis.pttl(keys.referrals)).toBe(-1);
  });

  it('leaves unreadable bindings out of a load, fails loudly on a direct read and sees no cycle in one', async () => {
    await redis.hset(keys.referrals, addr(2), 'garbage');
    expect(await store.loadReferrals(0)).toEqual({ count: 1, bindings: new Map(), invalid: 1 });
    await expect(store.readBinding(addr(2))).rejects.toThrow('unreadable');
    await expect(store.bind(addr(2), { referrer: addr(9), boundAt: 1 }, 10)).rejects.toThrow('unreadable');
    expect((await store.bind(addr(3), { referrer: addr(2), boundAt: 3 }, 10)).outcome).toBe('bound');
  });
});
