import { newAccount, ZERO_POINTS } from '../ledger/account';
import type { LedgerAccount } from '../ledger/account';
import { encodeAccount, encodeMeta } from '../ledger/codec';
import type { LedgerMeta } from '../ledger/codec';
import { LEDGER_STALE_AFTER_MS } from '../ledger/limits';
import { encodeBinding, encodeLeaderboard, encodeRefIncome } from './codec';
import { createMemoryLedgerStore } from '../ledger/memoryStore';
import type { MemoryLedgerStore } from '../ledger/memoryStore';
import { genesisMeta } from '../ledger/meta';
import { RAW_PER_POINT } from './programConfig';
import { describeProgram, hasProgramEnded, readAccount, readLeaderboard } from './reader';
import { TEST_LIQUIDITY, TEST_START, testConfig } from '../ledger/testSupport';

const config = testConfig();
const CHAIN = config.chainId;
const NOW = (TEST_START + 5 * 86_400) * 1000;
const AS_OF = TEST_START + 5 * 86_400 - 30;
const WALLET = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const REFERRER = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const wallet = WALLET.toLowerCase();
const ONE = 10n ** 18n;

const program = describeProgram(config);

describe('describeProgram', () => {
  it('carries every schedule number the dapp shows', () => {
    expect(program).toEqual({
      startTimestamp: TEST_START,
      endTimestamp: null,
      borrowPointsPerGsusdDay: '1',
      poolPointsPerGsusdDay: '2',
      liquidityPointsPerDollarDay: null,
      waitingPointsPerDollarDay: null,
      referrerShareBps: 1_000,
      referredBonusBps: 500,
    });
  });

  it('carries the liquidity rate only while the liquidity source is on', () => {
    expect(describeProgram(testConfig({ liquidity: TEST_LIQUIDITY })).liquidityPointsPerDollarDay).toBe('5');
    expect(describeProgram(testConfig()).liquidityPointsPerDollarDay).toBeNull();
    // Waiting liquidity earns, and less than liquidity at the price.
    expect(describeProgram(testConfig({ liquidity: TEST_LIQUIDITY })).waitingPointsPerDollarDay).toBe('3');
  });
});

describe('points readers', () => {
  let store: MemoryLedgerStore;
  let errorLog: jest.SpyInstance;

  const meta = (overrides: Partial<LedgerMeta> = {}): LedgerMeta => ({
    ...genesisMeta(config, []),
    cursor: '9000',
    asOfTimestamp: AS_OF,
    syncedAt: String(NOW - 20_000),
    accounts: 1,
    ...overrides,
  });
  const install = (overrides: Partial<LedgerMeta> = {}): void => {
    store.raw.meta = encodeMeta(meta(overrides));
    store.raw.leaderboard = encodeLeaderboard({
      asOfBlock: 9_000n,
      asOfTimestamp: AS_OF,
      participants: 240,
      entries: [
        { a: wallet, raw: RAW_PER_POINT * 1_234n + RAW_PER_POINT / 2n },
        { a: REFERRER.toLowerCase(), raw: RAW_PER_POINT * 7n },
      ],
    });
  };
  const deps = () => ({ config, store });

  beforeEach(() => {
    store = createMemoryLedgerStore();
    errorLog = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => errorLog.mockRestore());

  describe('readLeaderboard', () => {
    const unavailable = { status: 'unavailable', program, ended: false };

    it('answers ok with ranks, checksummed addresses and two decimal points', async () => {
      install();
      expect(await readLeaderboard(deps(), CHAIN, NOW)).toEqual({
        status: 'ok',
        program,
        ended: false,
        final: false,
        asOfBlock: '9000',
        asOfTimestamp: AS_OF,
        participants: 240,
        incomplete: false,
        entries: [
          { rank: 1, address: WALLET, points: '1234.50' },
          { rank: 2, address: REFERRER, points: '7.00' },
        ],
      });
    });

    it('gives wallets with exactly equal points the same rank and skips the ranks they take', async () => {
      install();
      const tied = (n: number): string => `0x${n.toString(16).padStart(40, '0')}`;
      store.raw.leaderboard = encodeLeaderboard({
        asOfBlock: 9_000n,
        asOfTimestamp: AS_OF,
        participants: 5,
        entries: [
          { a: tied(9), raw: RAW_PER_POINT * 3_000n },
          { a: tied(1), raw: RAW_PER_POINT * 3_000n },
          { a: tied(5), raw: RAW_PER_POINT * 3_000n - 1n },
          { a: tied(2), raw: RAW_PER_POINT * 10n },
          { a: tied(3), raw: RAW_PER_POINT * 10n },
        ],
      });
      const answer = await readLeaderboard(deps(), CHAIN, NOW);
      if (answer.status !== 'ok') throw new Error('expected ok');
      expect(answer.entries.map((entry) => entry.rank)).toEqual([1, 1, 3, 4, 4]);
      // A raw unit apart is another rank even where two decimals show the same figure.
      expect(answer.entries.map((entry) => entry.points)).toEqual(['3000.00', '3000.00', '2999.99', '10.00', '10.00']);
    });

    it('marks a truncated index incomplete', async () => {
      install({ truncated: true });
      expect(await readLeaderboard(deps(), CHAIN, NOW)).toMatchObject({ status: 'ok', incomplete: true });
    });

    it('answers unavailable for another chain than the configured one', async () => {
      install();
      expect(await readLeaderboard(deps(), 1, NOW)).toEqual(unavailable);
    });

    it.each<[string, (store: MemoryLedgerStore) => void]>([
      ['no state at all', () => undefined],
      ['a stale stamp', (s) => (s.raw.meta = encodeMeta(meta({ syncedAt: String(NOW - LEDGER_STALE_AFTER_MS) })))],
      ['a rebuild in progress', (s) => (s.raw.meta = encodeMeta(meta({ syncedAt: 'syncing' })))],
      ['a meta with no cursor', (s) => (s.raw.meta = encodeMeta(meta({ cursor: null })))],
      ['an unparsable meta', (s) => (s.raw.meta = '{"v":1}')],
      ['a meta from another configuration', (s) => (s.raw.meta = encodeMeta(meta({ fingerprint: 'f'.repeat(64) })))],
      ['a missing leaderboard', (s) => (s.raw.leaderboard = null)],
      ['an unparsable leaderboard', (s) => (s.raw.leaderboard = '{"entries":"none"}')],
    ])('answers unavailable for %s, never partial numbers', async (_name, corrupt) => {
      install();
      if (_name === 'no state at all') {
        store.raw.meta = null;
        store.raw.leaderboard = null;
      }
      corrupt(store);
      expect(await readLeaderboard(deps(), CHAIN, NOW)).toEqual(unavailable);
    });

    it('answers unavailable, without throwing, when Redis fails', async () => {
      store.readLeaderboard = async () => {
        throw new Error('connect ECONNREFUSED redis://:hunter2@cache.example.org:6379');
      };
      expect(await readLeaderboard(deps(), CHAIN, NOW)).toEqual(unavailable);
      expect(JSON.stringify(errorLog.mock.calls)).not.toContain('hunter2');
    });
  });

  describe('readAccount', () => {
    const stored: LedgerAccount = {
      ...newAccount(AS_OF - 100),
      debt: 1_000n * ONE,
      stored: 200n * ONE,
      snapP: ONE,
      snapScale: 0n,
      snapEpoch: 0n,
      points: { ...ZERO_POINTS, borrowRaw: RAW_PER_POINT * 10n, poolRaw: RAW_PER_POINT * 20n, boundRaw: RAW_PER_POINT * 4n },
    };
    const read = (address = WALLET, chainId = CHAIN) => readAccount(deps(), chainId, address, NOW);

    it('settles the stored record to the index time with the indexer function', async () => {
      install();
      store.raw.accounts.set(wallet, encodeAccount(stored));
      const answer = await read();
      // 100 seconds: 1,000 GSUSD of debt at one point and 200 GSUSD in the pool at two.
      const borrowRaw = RAW_PER_POINT * 10n + 1_000n * ONE * 100n;
      const poolRaw = RAW_PER_POINT * 20n + 200n * ONE * 2n * 100n;
      const hundredths = (raw: bigint): string => {
        const value = (raw * 100n) / RAW_PER_POINT;
        return `${value / 100n}.${(value % 100n).toString().padStart(2, '0')}`;
      };
      expect(hundredths(borrowRaw)).toBe('11.15');
      expect(answer).toEqual({
        status: 'ok',
        address: WALLET,
        final: false,
        asOfBlock: '9000',
        asOfTimestamp: AS_OF,
        points: {
          // 11.157 is floored to 11.15 and then takes the one hundredth the parts lost against the total.
          borrow: '11.16',
          pool: hundredths(poolRaw),
          liquidity: '0.00',
          waiting: '0.00',
          referralBonus: '0.20',
          referralIncome: '0.00',
          total: hundredths(borrowRaw + poolRaw + (RAW_PER_POINT * 4n * 500n) / 10_000n),
        },
        balances: { debt: (1_000n * ONE).toString(), poolDeposit: (200n * ONE).toString(), liquidity: '0', waiting: '0' },
        referral: { referrer: null, boundAt: null, referredWallets: 0 },
      });
    });

    it('reads nothing from the ledger figures: a record with usage and no points scores zero', async () => {
      install();
      store.raw.accounts.set(
        wallet,
        encodeAccount({ ...newAccount(AS_OF), debtRaw: 10n ** 30n, poolRaw: 10n ** 30n, liquidityRaw: 10n ** 30n })
      );
      expect(await read()).toMatchObject({ status: 'ok', points: { borrow: '0.00', pool: '0.00', liquidity: '0.00', total: '0.00' } });
    });

    it('shows figures that add up to the total shown', async () => {
      install();
      // 0.006 points each from borrowing and the pool: 0.00 and 0.00 beside a total of 0.01 before.
      const sliver = (RAW_PER_POINT * 6n) / 1_000n;
      store.raw.accounts.set(wallet, encodeAccount({ ...newAccount(AS_OF), points: { ...ZERO_POINTS, borrowRaw: sliver, poolRaw: sliver } }));
      const answer = await read();
      if (answer.status !== 'ok') throw new Error('expected ok');
      expect(answer.points).toEqual({ borrow: '0.01', pool: '0.00', liquidity: '0.00', waiting: '0.00', referralBonus: '0.00', referralIncome: '0.00', total: '0.01' });
    });

    it('credits the bonus only for time after the binding and names the referrer', async () => {
      install();
      store.raw.accounts.set(wallet, encodeAccount({ ...stored, points: { ...stored.points, boundRaw: 0n } }));
      store.raw.referrals.set(wallet, encodeBinding({ referrer: REFERRER, boundAt: AS_OF - 40 }));
      const answer = await read();
      const boundRaw = (1_000n * ONE + 400n * ONE) * 40n;
      const bonus = (boundRaw * 500n * 100n) / 10_000n / RAW_PER_POINT;
      expect(answer).toMatchObject({
        status: 'ok',
        points: { referralBonus: `${bonus / 100n}.${(bonus % 100n).toString().padStart(2, '0')}` },
        referral: { referrer: REFERRER, boundAt: AS_OF - 40, referredWallets: 0 },
      });
    });

    it('gives no bonus for a binding made after the index time', async () => {
      install();
      store.raw.accounts.set(wallet, encodeAccount({ ...stored, points: { ...stored.points, boundRaw: 0n } }));
      store.raw.referrals.set(wallet, encodeBinding({ referrer: REFERRER, boundAt: AS_OF + 1 }));
      expect(await read()).toMatchObject({ status: 'ok', points: { referralBonus: '0.00' }, referral: { boundAt: AS_OF + 1 } });
    });

    it('answers zeros for a wallet with no record, plus any income from referrals', async () => {
      install();
      store.raw.refincome.set(wallet, encodeRefIncome({ raw: RAW_PER_POINT * 50n, n: 3 }));
      expect(await read()).toEqual({
        status: 'ok',
        address: WALLET,
        final: false,
        asOfBlock: '9000',
        asOfTimestamp: AS_OF,
        points: { borrow: '0.00', pool: '0.00', liquidity: '0.00', waiting: '0.00', referralBonus: '0.00', referralIncome: '5.00', total: '5.00' },
        balances: { debt: '0', poolDeposit: '0', liquidity: '0', waiting: '0' },
        referral: { referrer: null, boundAt: null, referredWallets: 3 },
      });
    });

    it('settles waiting liquidity at three points a dollar a day, on a line apart from liquidity in range', async () => {
      install();
      const provider: LedgerAccount = { ...newAccount(AS_OF - 86_400), waiting: 2_000n * ONE };
      store.raw.accounts.set(wallet, encodeAccount(provider));
      const answer = await read();
      if (answer.status !== 'ok') throw new Error('expected ok');
      expect(answer.points).toMatchObject({ liquidity: '0.00', waiting: '6000.00', total: '6000.00' });
      expect(answer.balances).toMatchObject({ liquidity: '0', waiting: (2_000n * ONE).toString() });
    });

    it('settles in-range liquidity at five points a dollar a day and shows it as its own line', async () => {
      install();
      // 2,000 dollars of liquidity in range, 100 seconds, on top of 7 liquidity points already earned.
      const provider: LedgerAccount = {
        ...newAccount(AS_OF - 100),
        liquidity: 2_000n * ONE,
        points: { ...ZERO_POINTS, liquidityRaw: RAW_PER_POINT * 7n },
      };
      store.raw.accounts.set(wallet, encodeAccount(provider));
      const answer = await read();
      if (answer.status !== 'ok') throw new Error('expected ok');
      // 2,000 * 5 * 100 / 86,400 = 11.57 points.
      expect(answer.points).toEqual({
        borrow: '0.00',
        pool: '0.00',
        liquidity: '18.57',
        waiting: '0.00',
        referralBonus: '0.00',
        referralIncome: '0.00',
        total: '18.57',
      });
      expect(answer.balances).toEqual({ debt: '0', poolDeposit: '0', liquidity: (2_000n * ONE).toString(), waiting: '0' });
    });

    it('shows every figure so that they add up to the total when liquidity is one of them', async () => {
      install();
      const sliver = (RAW_PER_POINT * 4n) / 1_000n;
      store.raw.accounts.set(
        wallet,
        encodeAccount({ ...newAccount(AS_OF), points: { ...ZERO_POINTS, borrowRaw: sliver, poolRaw: sliver, liquidityRaw: sliver + 1n } })
      );
      const answer = await read();
      if (answer.status !== 'ok') throw new Error('expected ok');
      // 0.004 each is 0.012 in all: one hundredth, given to the line that lost the most.
      expect(answer.points).toEqual({ borrow: '0.00', pool: '0.00', liquidity: '0.01', waiting: '0.00', referralBonus: '0.00', referralIncome: '0.00', total: '0.01' });
    });

    it('credits the referral bonus on liquidity points earned after the binding', async () => {
      install();
      const provider: LedgerAccount = { ...newAccount(AS_OF - 100), liquidity: 86_400n * ONE };
      store.raw.accounts.set(wallet, encodeAccount(provider));
      store.raw.referrals.set(wallet, encodeBinding({ referrer: REFERRER, boundAt: AS_OF - 50 }));
      const answer = await read();
      if (answer.status !== 'ok') throw new Error('expected ok');
      // 86,400 dollars earn 5 points a second: 500 in all, 250 of them after the binding, 5% of which is 12.50.
      expect(answer.points).toMatchObject({ liquidity: '500.00', waiting: '0.00', referralBonus: '12.50', total: '512.50' });
    });

    it('accepts the address in any case and looks it up lowercase', async () => {
      install();
      store.raw.accounts.set(wallet, encodeAccount(stored));
      expect(await read(wallet)).toMatchObject({ status: 'ok', address: WALLET });
    });

    it('answers unavailable for a missing record when the index is truncated', async () => {
      install({ truncated: true });
      expect(await read()).toEqual({ status: 'unavailable' });
    });

    it('still answers a tracked account when the index is truncated', async () => {
      install({ truncated: true });
      store.raw.accounts.set(wallet, encodeAccount(stored));
      expect(await read()).toMatchObject({ status: 'ok' });
    });

    it.each<[string, (store: MemoryLedgerStore) => void]>([
      ['a stale stamp', (s) => (s.raw.meta = encodeMeta(meta({ syncedAt: String(NOW - LEDGER_STALE_AFTER_MS) })))],
      ['a rebuild in progress', (s) => (s.raw.meta = encodeMeta(meta({ syncedAt: 'syncing' })))],
      ['an unparsable meta', (s) => (s.raw.meta = 'nonsense')],
      ['no meta', (s) => (s.raw.meta = null)],
      ['an unreadable account record', (s) => s.raw.accounts.set(wallet, '{"d":"x"}')],
      ['an unreadable income record', (s) => s.raw.refincome.set(wallet, '[]')],
      ['an unreadable binding', (s) => s.raw.referrals.set(wallet, '{}')],
    ])('answers unavailable for %s', async (_name, corrupt) => {
      install();
      store.raw.accounts.set(wallet, encodeAccount(stored));
      corrupt(store);
      expect(await read()).toEqual({ status: 'unavailable' });
    });

    it('answers unavailable for another chain and when Redis fails', async () => {
      install();
      expect(await read(WALLET, 1)).toEqual({ status: 'unavailable' });
      store.readPointsView = async () => {
        throw new Error('Command timed out');
      };
      expect(await read()).toEqual({ status: 'unavailable' });
    });
  });
});

describe('points readers with a program end', () => {
  const END = TEST_START + 30 * 86_400;
  const ending = testConfig({ pointsEndTimestamp: END });
  const endingProgram = describeProgram(ending);
  const LONG_AFTER = (END + 400 * 86_400) * 1000;
  let store: MemoryLedgerStore;
  const deps = () => ({ config: ending, store });

  const stored: LedgerAccount = {
    ...newAccount(END - 100),
    debt: 1_000n * ONE,
    points: { ...ZERO_POINTS, borrowRaw: RAW_PER_POINT * 10n, boundRaw: RAW_PER_POINT * 4n },
  };
  const install = (overrides: Partial<LedgerMeta>): void => {
    store.raw.meta = encodeMeta({ ...genesisMeta(ending, []), cursor: '9000', accounts: 1, ...overrides });
    store.raw.leaderboard = encodeLeaderboard({
      asOfBlock: 9_000n,
      asOfTimestamp: overrides.asOfTimestamp ?? END,
      participants: 1,
      entries: [{ a: wallet, raw: RAW_PER_POINT * 12n }],
    });
    store.raw.accounts.set(wallet, encodeAccount(stored));
  };

  beforeEach(() => {
    store = createMemoryLedgerStore();
  });

  it('carries the end in the schedule, and null for a program with no end', () => {
    expect(endingProgram.endTimestamp).toBe(END);
    expect(describeProgram(config).endTimestamp).toBeNull();
    expect({ ...endingProgram, endTimestamp: null }).toEqual(program);
  });

  it('says the program has ended from the end second on, and never for a program with no end', () => {
    expect(hasProgramEnded(ending, END * 1000 - 1)).toBe(false);
    expect(hasProgramEnded(ending, END * 1000)).toBe(true);
    expect(hasProgramEnded(ending, LONG_AFTER)).toBe(true);
    expect(hasProgramEnded(config, LONG_AFTER)).toBe(false);
  });

  it('answers a running program as before, with the end and not ended', async () => {
    const now = (END - 86_400) * 1000;
    install({ asOfTimestamp: END - 86_400 - 30, syncedAt: String(now - 20_000) });
    expect(await readLeaderboard(deps(), CHAIN, now)).toMatchObject({
      status: 'ok',
      program: { endTimestamp: END },
      ended: false,
      final: false,
    });
    expect(await readAccount(deps(), CHAIN, WALLET, now)).toMatchObject({ status: 'ok', final: false });
  });

  it('answers ended from the end on; the ledger keeps running so nothing is marked final', async () => {
    const now = (END + 60) * 1000;
    install({ asOfTimestamp: END - 90, syncedAt: String(now - 20_000) });
    expect(await readLeaderboard(deps(), CHAIN, now)).toMatchObject({
      status: 'ok',
      ended: true,
      final: false,
    });
  });

  it('answers the same account figures however long after the end they are read', async () => {
    // 100 seconds up to the end on 1,000 GSUSD of debt, and nothing after it.
    const borrowRaw = RAW_PER_POINT * 10n + 1_000n * ONE * 100n;
    const value = (borrowRaw * 100n) / RAW_PER_POINT;
    const answers = [];
    for (const asOf of [END, END + 86_400, END + 400 * 86_400]) {
      install({ asOfTimestamp: asOf, syncedAt: String(asOf * 1000 + 10_000) });
      const answer = await readAccount(deps(), CHAIN, WALLET, asOf * 1000 + 20_000);
      if (answer.status !== 'ok') throw new Error('expected ok');
      expect(answer.final).toBe(false);
      answers.push(answer.points);
    }
    expect(answers[0].borrow).toBe(`${value / 100n}.${(value % 100n).toString().padStart(2, '0')}`);
    expect(answers[1]).toEqual(answers[0]);
    expect(answers[2]).toEqual(answers[0]);
  });

  it('refuses an aged stamp after the end as before it, and a state of another configuration', async () => {
    install({ asOfTimestamp: END - 90, syncedAt: String(END * 1000) });
    const unavailable = { status: 'unavailable', program: endingProgram, ended: true };
    expect(await readLeaderboard(deps(), CHAIN, LONG_AFTER)).toEqual(unavailable);
    expect(await readAccount(deps(), CHAIN, WALLET, LONG_AFTER)).toEqual({ status: 'unavailable' });
    // Under another end the fingerprint differs, so it is not this program's standing.
    install({ asOfTimestamp: END, syncedAt: String(END * 1000) });
    const moved = { config: testConfig({ pointsEndTimestamp: END + 1 }), store };
    expect((await readLeaderboard(moved, CHAIN, END * 1000 + 1_000)).status).toBe('unavailable');
    expect((await readAccount(moved, CHAIN, WALLET, END * 1000 + 1_000)).status).toBe('unavailable');
  });
});
