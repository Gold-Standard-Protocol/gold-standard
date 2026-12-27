import { newAccount, ZERO_POINTS } from '../ledger/account';
import type { Binding, LedgerAccount, PointsRaw } from '../ledger/account';
import { GENESIS_POOL } from '../ledger/poolMirror';
import { LEADERBOARD_SIZE } from './programConfig';
import { breakdown, buildSnapshot, changedRefIncome } from './totals';
import type { RefIncome } from './totals';

const START = 1_800_000_000;
const AS_OF = START + 1_000;
const addr = (n: number): string => `0x${n.toString(16).padStart(40, '0')}`;

/** A record already settled to the snapshot time, so its raw values pass through unchanged. */
const settledAccount = (raw: Partial<PointsRaw>): LedgerAccount => ({ ...newAccount(AS_OF), points: { ...ZERO_POINTS, ...raw } });
const binding = (referrer: string, boundAt = START): Binding => ({ referrer: referrer as `0x${string}`, boundAt });

const snapshot = (accounts: Map<string, LedgerAccount>, bindings = new Map<string, Binding>()) =>
  buildSnapshot({ accounts, bindings, pool: GENESIS_POOL, asOfBlock: 77n, asOfTimestamp: AS_OF, start: START });

describe('breakdown', () => {
  it('floors the 5% bonus and the 10% referrer share', () => {
    const result = breakdown({ borrowRaw: 100n, poolRaw: 50n, liquidityRaw: 0n, waitingRaw: 0n, boundRaw: 39n }, { raw: 19n, n: 1 });
    expect(result.bonusRaw).toBe(1n); // floor(39 * 500 / 10000) = floor(1.95)
    expect(result.referralRaw).toBe(1n); // floor(19 * 1000 / 10000) = floor(1.9)
    expect(result.totalRaw).toBe(152n);
  });

  it('counts liquidity points as a line of their own and in the total', () => {
    const result = breakdown({ borrowRaw: 100n, poolRaw: 50n, liquidityRaw: 700n, waitingRaw: 30n, boundRaw: 0n }, undefined);
    expect(result.liquidityRaw).toBe(700n);
    expect(result.waitingRaw).toBe(30n);
    expect(result.totalRaw).toBe(880n);
  });

  it('is exact where the division is', () => {
    const result = breakdown({ borrowRaw: 0n, poolRaw: 0n, liquidityRaw: 0n, waitingRaw: 0n, boundRaw: 10_000n }, { raw: 10_000n, n: 3 });
    expect(result.bonusRaw).toBe(500n);
    expect(result.referralRaw).toBe(1_000n);
  });

  it('is all zeros for a wallet with no record and no income', () => {
    expect(breakdown(undefined, undefined)).toEqual({ borrowRaw: 0n, poolRaw: 0n, liquidityRaw: 0n, waitingRaw: 0n, bonusRaw: 0n, referralRaw: 0n, totalRaw: 0n });
  });
});

describe('buildSnapshot', () => {
  it('orders by total descending, then by address ascending on a tie', () => {
    const accounts = new Map([
      [addr(3), settledAccount({ borrowRaw: 500n })],
      [addr(1), settledAccount({ poolRaw: 900n })],
      [addr(9), settledAccount({ borrowRaw: 500n })],
      [addr(2), settledAccount({ borrowRaw: 200n, poolRaw: 300n })],
    ]);
    expect(snapshot(accounts).leaderboard.entries).toEqual([
      { a: addr(1), raw: 900n },
      { a: addr(2), raw: 500n },
      { a: addr(3), raw: 500n },
      { a: addr(9), raw: 500n },
    ]);
  });

  it('leaves out addresses with no points and counts only the rest as participants', () => {
    const accounts = new Map([
      [addr(1), settledAccount({ borrowRaw: 1n })],
      [addr(2), settledAccount({})],
    ]);
    const { leaderboard } = snapshot(accounts);
    expect(leaderboard.participants).toBe(1);
    expect(leaderboard.entries).toEqual([{ a: addr(1), raw: 1n }]);
    expect(leaderboard.asOfBlock).toBe(77n);
    expect(leaderboard.asOfTimestamp).toBe(AS_OF);
  });

  it('cuts the list at the top 100 while counting every participant', () => {
    const accounts = new Map<string, LedgerAccount>();
    for (let n = 1; n <= LEADERBOARD_SIZE + 25; n += 1) {
      accounts.set(addr(n), settledAccount({ borrowRaw: BigInt(n) }));
    }
    const { leaderboard } = snapshot(accounts);
    expect(leaderboard.entries).toHaveLength(LEADERBOARD_SIZE);
    expect(leaderboard.participants).toBe(LEADERBOARD_SIZE + 25);
    expect(leaderboard.entries[0]).toEqual({ a: addr(LEADERBOARD_SIZE + 25), raw: BigInt(LEADERBOARD_SIZE + 25) });
    expect(leaderboard.entries[LEADERBOARD_SIZE - 1]).toEqual({ a: addr(26), raw: 26n });
  });

  it('adds the bonus to a referred wallet and the share to its referrer', () => {
    const accounts = new Map([
      [addr(1), settledAccount({ borrowRaw: 1_000n })],
      [addr(2), settledAccount({ borrowRaw: 40_000n, boundRaw: 30_000n })],
      [addr(3), settledAccount({ poolRaw: 10_000n, boundRaw: 10_000n })],
    ]);
    const bindings = new Map([
      [addr(2), binding(addr(1))],
      [addr(3), binding(addr(1))],
    ]);
    const result = snapshot(accounts, bindings);
    expect(result.refincome).toEqual(new Map([[addr(1), { raw: 40_000n, n: 2 }]]));
    expect(result.leaderboard.entries).toEqual([
      { a: addr(2), raw: 40_000n + 1_500n },
      { a: addr(3), raw: 10_000n + 500n },
      { a: addr(1), raw: 1_000n + 4_000n },
    ]);
  });

  it('ranks a referrer that has no account of its own', () => {
    const accounts = new Map([[addr(2), settledAccount({ borrowRaw: 100_000n, boundRaw: 100_000n })]]);
    const result = snapshot(accounts, new Map([[addr(2), binding(addr(7))]]));
    expect(result.leaderboard.entries).toEqual([
      { a: addr(2), raw: 105_000n },
      { a: addr(7), raw: 10_000n },
    ]);
    expect(result.leaderboard.participants).toBe(2);
  });

  it('counts a bound wallet with no activity toward the referrer count', () => {
    const result = snapshot(new Map(), new Map([[addr(2), binding(addr(7))]]));
    expect(result.refincome).toEqual(new Map([[addr(7), { raw: 0n, n: 1 }]]));
    expect(result.leaderboard.entries).toEqual([]);
  });

  it('settles each account to the snapshot time without changing the stored record', () => {
    const stored: LedgerAccount = { ...newAccount(START), debt: 10n ** 18n };
    const accounts = new Map([[addr(1), stored]]);
    const { leaderboard } = snapshot(accounts);
    expect(leaderboard.entries[0].raw).toBe(10n ** 18n * 1_000n);
    expect(accounts.get(addr(1))).toBe(stored);
    expect(stored.points.borrowRaw).toBe(0n);
    // The ledger's own figure is not part of a score.
    expect(stored.debtRaw).toBe(0n);
  });
});

describe('changedRefIncome', () => {
  it('returns only the entries that differ from what was written', () => {
    const written = new Map<string, RefIncome>([
      [addr(1), { raw: 5n, n: 1 }],
      [addr(2), { raw: 5n, n: 1 }],
      [addr(3), { raw: 5n, n: 1 }],
    ]);
    const next = new Map<string, RefIncome>([
      [addr(1), { raw: 5n, n: 1 }],
      [addr(2), { raw: 6n, n: 1 }],
      [addr(3), { raw: 5n, n: 2 }],
      [addr(4), { raw: 0n, n: 1 }],
    ]);
    expect([...changedRefIncome(next, written).keys()]).toEqual([addr(2), addr(3), addr(4)]);
  });
});
