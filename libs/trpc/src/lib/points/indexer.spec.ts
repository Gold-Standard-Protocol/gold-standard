// The referral store thresholds are lowered for this file so that the pressure can be
// reached with a handful of wallets.
jest.mock('./limits', () => ({
  ...jest.requireActual('./limits'),
  REFERRAL_WARN_AT: 3,
  REFERRAL_PRUNE_AT: 4,
  REFERRAL_UNCONFIRMED_GRACE_SECONDS: 600,
}));

import { decodeAccount, decodeMeta } from '../ledger/codec';
import type { LedgerMeta } from '../ledger/codec';
import { readLedger } from '../ledger/export';
import { createIndexerMemory, indexLedger } from '../ledger/indexer';
import type { IndexerMemory } from '../ledger/indexer';
import { createMemoryLedgerStore } from '../ledger/memoryStore';
import type { MemoryLedgerStore } from '../ledger/memoryStore';
import { ledgerFingerprint } from '../ledger/meta';
import { createFakeChain, testBlockTime, testConfig } from '../ledger/testSupport';
import type { FakeChain } from '../ledger/testSupport';
import { decodeLeaderboard, encodeBinding } from './codec';

const ONE = 10n ** 18n;
const addr = (n: number): `0x${string}` => `0x${n.toString(16).padStart(40, '0')}`;
const ALICE = addr(0xa1);
const BOB = addr(0xb2);
const CAROL = addr(0xc3);
const TOKEN = addr(0xf0);
const NOW = 1_900_000_000_000;
const config = testConfig();

/** Activity across blocks 400 to 800 (the ledger, and so the program, starts at block 400). */
const seedActivity = (chain: FakeChain): void => {
  chain.emit(400n, 'vault', 'DebtMinted', { user: ALICE, amount: 1_000n * ONE });
  chain.emit(420n, 'pool', 'Deposited', { user: BOB, amount: 600n * ONE });
  chain.emit(450n, 'pool', 'Deposited', { user: CAROL, amount: 400n * ONE });
  chain.emit(500n, 'pool', 'LiquidationAbsorbed', { token: TOKEN, debtAbsorbed: 250n * ONE, collateralGained: 1n });
  chain.emit(500n, 'vault', 'LiquidatedViaPool', { vaultOwner: ALICE, liquidator: BOB, debtRepaid: 250n * ONE, collateralSeized: 1n });
  chain.emit(600n, 'pool', 'CollateralClaimed', { user: BOB, token: TOKEN, amount: 1n });
  chain.emit(700n, 'vault', 'DebtRepaid', { user: ALICE, amount: 100n * ONE });
  chain.emit(800n, 'pool', 'Withdrawn', { user: CAROL, amount: 50n * ONE });
};

const metaOf = (store: MemoryLedgerStore): LedgerMeta => {
  const meta = decodeMeta(store.raw.meta);
  if (meta === undefined) throw new Error('the store holds no readable meta');
  return meta;
};

/** Everything a rebuild must reproduce: the records, the leaderboard, the income and the settled meta. */
const comparable = (store: MemoryLedgerStore) => {
  const { stateId: _stateId, syncedAt: _syncedAt, rebuilds: _rebuilds, ...meta } = metaOf(store);
  return {
    meta,
    accounts: new Map([...store.raw.accounts].sort()),
    refincome: new Map([...store.raw.refincome].sort()),
    leaderboard: store.raw.leaderboard,
  };
};

const incomeOf = (store: MemoryLedgerStore, referrer: string): { raw: string; n: number } | undefined => {
  const raw = store.raw.refincome.get(referrer);
  return raw === undefined ? undefined : (JSON.parse(raw) as { raw: string; n: number });
};

describe('points in the ledger indexing pass', () => {
  let chain: FakeChain;
  let store: MemoryLedgerStore;
  let memory: IndexerMemory;
  let warn: jest.SpyInstance;
  let error: jest.SpyInstance;
  let now: number;
  const clock = (): number => now;
  const run = (targetMemory: IndexerMemory = memory, targetStore: MemoryLedgerStore = store, targetConfig = config) =>
    indexLedger(chain, targetStore, targetConfig, targetMemory, clock);

  beforeEach(() => {
    chain = createFakeChain(config);
    store = createMemoryLedgerStore();
    memory = createIndexerMemory();
    now = NOW;
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
    error.mockRestore();
  });

  it('publishes the leaderboard with the stamp, in the commit that makes the state readable', async () => {
    seedActivity(chain);
    chain.head = 1_000n;
    await run();
    const meta = metaOf(store);
    expect(meta.syncedAt).toBe(String(NOW));
    expect(meta.fingerprint).toBe(ledgerFingerprint(config));
    const leaderboard = decodeLeaderboard(store.raw.leaderboard);
    expect(leaderboard?.asOfBlock).toBe(1_000n);
    expect(leaderboard?.asOfTimestamp).toBe(meta.asOfTimestamp);
    expect(leaderboard?.participants).toBe(3);
    // Bob's 600 GSUSD in the pool at two points lead Alice's 1,000 GSUSD of debt at one, which lead Carol's 400 in the pool.
    expect(leaderboard?.entries.map((entry) => entry.a)).toEqual([BOB, ALICE, CAROL]);
    expect(error).not.toHaveBeenCalled();
  });

  it('weights each source, beside figures that stay unweighted', async () => {
    chain.emit(400n, 'vault', 'DebtMinted', { user: ALICE, amount: 1_000n * ONE });
    chain.emit(400n, 'pool', 'Deposited', { user: BOB, amount: 1_000n * ONE });
    chain.head = 500n;
    await run();
    const seconds = BigInt(testBlockTime(500n) - testBlockTime(400n));
    const leaderboard = decodeLeaderboard(store.raw.leaderboard);
    expect(leaderboard?.entries).toEqual([
      { a: BOB, raw: 1_000n * ONE * 2n * seconds },
      { a: ALICE, raw: 1_000n * ONE * 1n * seconds },
    ]);
    // The published ledger gives the two addresses the same figure: nothing in it is weighted.
    const ledger = await readLedger({ config, store });
    const [alice, bob] = ledger.rows;
    expect(alice.debtGsusdDays).toBe(bob.poolGsusdDays);
    expect(Object.keys(alice)).toEqual(['address', 'debtGsusdDays', 'poolGsusdDays', 'liquidityDollarDays', 'waitingDollarDays', 'debtGsusd', 'poolGsusd', 'liquidityDollars', 'waitingDollars']);
  });

  it('recomputes the same points from a wiped store as the incremental runs produced', async () => {
    seedActivity(chain);
    const binding = encodeBinding({ referrer: ALICE, boundAt: testBlockTime(480n) });
    store.raw.referrals.set(BOB, binding);
    for (const head of [410n, 455n, 500n, 640n, 799n, 1_000n]) {
      chain.head = head;
      await run();
    }
    const incremental = comparable(store);
    const wiped = createMemoryLedgerStore();
    wiped.raw.referrals.set(BOB, binding);
    await run(createIndexerMemory(), wiped);
    expect(comparable(wiped)).toEqual(incremental);
    expect(incremental.refincome.size).toBe(1);
    expect(decodeAccount(store.raw.accounts.get(BOB))?.points.boundRaw).toBeGreaterThan(0n);
  });

  it('rebuilds when the meta is missing, and the referral bindings survive', async () => {
    seedActivity(chain);
    store.raw.referrals.set(BOB, encodeBinding({ referrer: ALICE, boundAt: testBlockTime(480n) }));
    chain.head = 1_000n;
    await run();
    const before = comparable(store);
    store.raw.meta = null;
    await run();
    expect(comparable(store)).toEqual(before);
    expect(store.raw.referrals.size).toBe(1);
  });

  it('recomputes everything from the deploy block when the stored state is of another schedule', async () => {
    seedActivity(chain);
    chain.head = 1_000n;
    await run();
    const before = comparable(store);
    // What a change of weight does: the stored fingerprint no longer matches.
    store.raw.meta = JSON.stringify({ ...metaOf(store), fingerprint: 'f'.repeat(64) });
    store.raw.leaderboard = 'stale';
    await run();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('another configuration'));
    expect(chain.windows).toEqual([
      [100n, 1_000n],
      [100n, 1_000n],
    ]);
    expect(comparable(store)).toEqual(before);
  });

  it('picks up a referral binding stored between runs, as a rebuild would', async () => {
    seedActivity(chain);
    chain.head = 450n;
    await run();
    const boundAt = metaOf(store).asOfTimestamp + 1;
    store.raw.referrals.set(BOB, encodeBinding({ referrer: ALICE, boundAt }));
    chain.head = 1_000n;
    await run();

    const rebuilt = createMemoryLedgerStore();
    rebuilt.raw.referrals.set(BOB, encodeBinding({ referrer: ALICE, boundAt }));
    await run(createIndexerMemory(), rebuilt);
    expect(comparable(store)).toEqual(comparable(rebuilt));
    expect(incomeOf(store, ALICE)?.n).toBe(1);
    expect(BigInt(incomeOf(store, ALICE)?.raw ?? '0')).toBeGreaterThan(0n);
  });

  it('leaves the ledger figures of a bound wallet exactly as they are without the binding', async () => {
    seedActivity(chain);
    chain.head = 1_000n;
    await run();
    const plain = await readLedger({ config, store });

    const bound = createMemoryLedgerStore();
    bound.raw.referrals.set(BOB, encodeBinding({ referrer: ALICE, boundAt: testBlockTime(430n) }));
    await run(createIndexerMemory(), bound);
    expect(await readLedger({ config, store: bound })).toEqual(plain);
  });

  it('stops the points at the program end while the ledger figures keep counting', async () => {
    const ending = testConfig({ pointsEndTimestamp: testBlockTime(600n) });
    chain.emit(400n, 'vault', 'DebtMinted', { user: ALICE, amount: 1_000n * ONE });
    chain.head = 700n;
    await run(memory, store, ending);
    const atSevenHundred = decodeLeaderboard(store.raw.leaderboard)?.entries;
    expect(atSevenHundred).toEqual([{ a: ALICE, raw: 1_000n * ONE * BigInt(testBlockTime(600n) - testBlockTime(400n)) }]);
    const usageBefore = (await readLedger({ config: ending, store })).rows[0].debtGsusdDays;
    chain.head = 900n;
    now += 60_000;
    await run(memory, store, ending);
    expect(decodeLeaderboard(store.raw.leaderboard)?.entries).toEqual(atSevenHundred);
    expect((await readLedger({ config: ending, store })).rows[0].debtGsusdDays).not.toBe(usageBefore);
  });

  it('warns about unreadable referral bindings and ignores them', async () => {
    store.raw.referrals.set(BOB, 'garbage');
    chain.head = 200n;
    await run();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('1 unreadable referral binding'));
    expect(metaOf(store).syncedAt).toBe(String(NOW));
  });

  describe('the referral store under pressure', () => {
    const junk = (n: number): string => addr(0x9000 + n);

    const seed = (): void => {
      chain.emit(400n, 'vault', 'DebtMinted', { user: ALICE, amount: 1_000n * ONE });
      chain.head = 1_000n;
      // Alice has a ledger record; the others never borrowed or deposited.
      store.raw.referrals.set(ALICE, encodeBinding({ referrer: BOB, boundAt: testBlockTime(400n) }));
    };
    const bindJunk = (from: number, to: number): void => {
      for (let n = from; n <= to; n += 1) store.raw.referrals.set(junk(n), encodeBinding({ referrer: CAROL, boundAt: testBlockTime(400n) }));
    };

    it('removes nothing below the threshold', async () => {
      seed();
      bindJunk(1, 1);
      await run();
      expect(store.raw.referrals.size).toBe(2);
      expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('referral store'));
    });

    it('warns as the store nears the threshold', async () => {
      seed();
      bindJunk(1, 2);
      await run();
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('Points referral store holds 3 bindings'));
      expect(store.raw.referrals.size).toBe(3);
    });

    it('past the threshold removes bindings of wallets with no record once the grace is over, and no others', async () => {
      seed();
      bindJunk(1, 3);
      // Bound five minutes before the index time: still inside the grace.
      store.raw.referrals.set(junk(4), encodeBinding({ referrer: CAROL, boundAt: testBlockTime(1_000n) - 300 }));
      await run();
      expect([...store.raw.referrals.keys()].sort()).toEqual([ALICE, junk(4)].sort());
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('removed 3 bindings'));
      expect(incomeOf(store, CAROL)?.n).toBe(1);
      expect(incomeOf(store, BOB)?.n).toBe(1);
      expect(metaOf(store).syncedAt).toBe(String(NOW));
    });

    it('writes a zero for a referrer that lost every binding, and sees bindings made after the removal', async () => {
      seed();
      store.raw.referrals.set(junk(9), encodeBinding({ referrer: BOB, boundAt: testBlockTime(400n) }));
      await run();
      expect(incomeOf(store, BOB)?.n).toBe(2);

      bindJunk(1, 3);
      chain.head = 1_010n;
      now += 60_000;
      await run();
      expect([...store.raw.referrals.keys()]).toEqual([ALICE]);
      expect(incomeOf(store, CAROL)?.n ?? 0).toBe(0);
      expect(incomeOf(store, BOB)?.n).toBe(1);

      store.raw.referrals.set(CAROL, encodeBinding({ referrer: ALICE, boundAt: testBlockTime(1_010n) }));
      chain.head = 1_020n;
      now += 60_000;
      await run();
      expect(incomeOf(store, ALICE)?.n).toBe(1);
    });

    it('removes nothing while the ledger is incomplete, because a refused wallet has no record', async () => {
      const capped = testConfig({ maxAddresses: 2 });
      chain.emit(400n, 'pool', 'Deposited', { user: ALICE, amount: ONE });
      chain.emit(420n, 'pool', 'Deposited', { user: BOB, amount: ONE });
      chain.emit(500n, 'vault', 'DebtMinted', { user: CAROL, amount: 5_000n * ONE });
      chain.head = 1_000n;
      bindJunk(1, 5);
      await run(memory, store, capped);
      expect(metaOf(store).truncated).toBe(true);
      expect(store.raw.referrals.size).toBe(5);
    });
  });
});
