import { newAccount, settle, ZERO_POINTS } from '../ledger/account';
import type { Binding, LedgerAccount, PointsRaw } from '../ledger/account';
import { anchor, GENESIS_POOL } from '../ledger/poolMirror';
import type { PoolState } from '../ledger/poolMirror';
import { programSeconds } from './programClock';

const START = 1_800_000_000;
const DAY = 86_400;
const ONE = 10n ** 18n;
const REFERRER = '0x00000000000000000000000000000000000000aa';
const elapsed = (t: number): bigint => programSeconds(t, START);

const pool: PoolState = { ...GENESIS_POOL, total: 500n * ONE };
const account = (overrides: Partial<LedgerAccount> = {}): LedgerAccount => ({
  ...newAccount(START),
  debt: 1_000n * ONE,
  ...anchor(pool, 200n * ONE),
  ...overrides,
});
const withPoints = (raw: Partial<PointsRaw>): PointsRaw => ({ ...ZERO_POINTS, ...raw });
const bindingAt = (boundAt: number): Binding => ({ referrer: REFERRER, boundAt });
/** The points accumulators after settling: what the program reads of a record. */
const accrue = (record: LedgerAccount, t: number, state: PoolState, binding?: Binding, end?: number): PointsRaw =>
  settle(record, t, state, START, { binding, end }).points;

describe('points accrual in settle', () => {
  it('returns the same record when the time is not after its own', () => {
    const record = account({ ts: START + 100 });
    expect(settle(record, START + 100, pool, START)).toBe(record);
    expect(settle(record, START + 50, pool, START, { binding: bindingAt(START) })).toBe(record);
  });

  it('accrues 1 point per GSUSD of debt and 2 per GSUSD in the pool, by the second', () => {
    const points = accrue(account(), START + 3_600, pool);
    expect(points.borrowRaw).toBe(1_000n * ONE * 1n * 3_600n);
    expect(points.poolRaw).toBe(200n * ONE * 2n * 3_600n);
    expect(points.boundRaw).toBe(0n);
  });

  it('leaves the three ledger figures exactly what they are without the program', () => {
    const plain = settle(account(), START + 3_600, pool, START);
    const bound = settle(account(), START + 3_600, pool, START, { binding: bindingAt(START + 10), end: START + 1_000 });
    for (const settled of [plain, bound]) {
      expect(settled.debtRaw).toBe(1_000n * ONE * 3_600n);
      expect(settled.poolRaw).toBe(200n * ONE * 3_600n);
      expect(settled.liquidityRaw).toBe(0n);
      expect(settled.ts).toBe(START + 3_600);
    }
  });

  it('earns exactly the weight in points for one unit held one day: 1,000, 2,000 and 5,000 on 1,000', () => {
    const DAY_RAW = ONE * BigInt(DAY);
    const holder: LedgerAccount = { ...newAccount(START), debt: 1_000n * ONE, ...anchor(pool, 1_000n * ONE), liquidity: 1_000n * ONE };
    const points = accrue(holder, START + DAY, pool);
    expect(points.borrowRaw).toBe(1_000n * DAY_RAW);
    expect(points.poolRaw).toBe(2_000n * DAY_RAW);
    expect(points.liquidityRaw).toBe(5_000n * DAY_RAW);
  });

  it('earns at the same rate on every day of the program, however late', () => {
    const first = accrue(account(), START + DAY, pool);
    for (const day of [13, 14, 41, 42, 83, 84, 500]) {
      const from = START + day * DAY - 100;
      expect(accrue(account({ ts: from }), from + DAY, pool)).toEqual(first);
    }
  });

  it('accrues nothing before the ledger start, which is the program start', () => {
    const settled = settle(account({ ts: START - 5_000 }), START, pool, START, { binding: bindingAt(START - 9_000) });
    expect(settled.points).toEqual(ZERO_POINTS);
    expect(settled.ts).toBe(START);
  });

  it('uses the compounded pool balance, not the stored one', () => {
    const halved: PoolState = { ...pool, P: GENESIS_POOL.P / 2n };
    expect(accrue(account({ debt: 0n }), START + 10, halved).poolRaw).toBe(100n * ONE * 2n * 10n);
  });

  it('keeps the same accumulators object for a record that holds nothing', () => {
    const idle = { ...newAccount(START), points: withPoints({ borrowRaw: 7n }) };
    expect(settle(idle, START + DAY, pool, START).points).toBe(idle.points);
  });

  describe('with a referral binding', () => {
    const to = START + 1_000;
    const rate = 1_000n * ONE + 200n * ONE * 2n;

    it('counts the whole interval when the binding precedes it', () => {
      const points = accrue(account({ ts: START + 100 }), to, pool, bindingAt(START + 40));
      expect(points.boundRaw).toBe(rate * (elapsed(to) - elapsed(START + 100)));
      expect(points.boundRaw).toBe(points.borrowRaw + points.poolRaw);
    });

    it('counts only the part after a binding inside the interval', () => {
      const points = accrue(account({ ts: START + 100 }), to, pool, bindingAt(START + 600));
      expect(points.boundRaw).toBe(rate * (elapsed(to) - elapsed(START + 600)));
      expect(points.borrowRaw + points.poolRaw).toBe(rate * (elapsed(to) - elapsed(START + 100)));
    });

    it('counts nothing when the binding is at or after the end of the interval', () => {
      expect(accrue(account({ ts: START + 100 }), to, pool, bindingAt(to)).boundRaw).toBe(0n);
      expect(accrue(account({ ts: START + 100 }), to, pool, bindingAt(to + 1)).boundRaw).toBe(0n);
    });

    it('gives the same split however the interval is cut', () => {
      const program = { binding: bindingAt(START + 600) };
      const whole = settle(account(), to, pool, START, program);
      for (const cut of [START + 1, START + 599, START + 600, START + 601, START + 999]) {
        expect(settle(settle(account(), cut, pool, START, program), to, pool, START, program)).toEqual(whole);
      }
    });
  });

  it('does not mutate the record, the pool or the binding', () => {
    const record = Object.freeze(account({ points: Object.freeze(withPoints({})) }));
    const frozenPool = Object.freeze({ ...pool });
    const binding = Object.freeze(bindingAt(START + 5));
    const settled = settle(record, START + 10, frozenPool, START, { binding });
    expect(settled).not.toBe(record);
    expect(record.points.borrowRaw).toBe(0n);
    expect(record.ts).toBe(START);
  });
});

describe('points accrual with a program end', () => {
  const END = START + 20 * DAY;
  const rate = 1_000n * ONE + 200n * ONE * 2n;

  it('accrues up to the end exactly as without one', () => {
    const binding = bindingAt(START + 50);
    for (const until of [END - 1, END]) {
      expect(settle(account(), until, pool, START, { binding, end: END })).toEqual(settle(account(), until, pool, START, { binding }));
    }
  });

  it('credits an interval that straddles the end for the part before it only', () => {
    const settled = settle(account({ ts: END - 600 }), END + 5_000, pool, START, { end: END });
    expect(settled.points.borrowRaw).toBe(1_000n * ONE * 600n);
    expect(settled.points.poolRaw).toBe(200n * ONE * 2n * 600n);
    expect(settled.ts).toBe(END + 5_000);
  });

  it('earns no points after the end while the ledger figures keep counting', () => {
    const record = account({ ts: END, points: withPoints({ borrowRaw: 7n, poolRaw: 8n, boundRaw: 9n }) });
    const settled = settle(record, END + 90 * DAY, pool, START, { binding: bindingAt(START), end: END });
    expect(settled.points).toEqual(record.points);
    expect(settled.debtRaw).toBe(1_000n * ONE * BigInt(90 * DAY));
    expect(settled.poolRaw).toBe(200n * ONE * BigInt(90 * DAY));
  });

  it('caps the bound points, and with them the bonus and the referrer share, at the end', () => {
    const points = accrue(account({ ts: END - 4_000 }), END + 30 * DAY, pool, bindingAt(END - 1_000), END);
    expect(points.boundRaw).toBe(rate * 1_000n);
    expect(points.borrowRaw + points.poolRaw).toBe(rate * 4_000n);
  });

  it('counts nothing for a binding at or after the end', () => {
    for (const boundAt of [END, END + 1, END + DAY]) {
      expect(accrue(account({ ts: END - 100 }), END + 2 * DAY, pool, bindingAt(boundAt), END).boundRaw).toBe(0n);
    }
  });

  it('gives the same result however the interval is cut around the end', () => {
    const program = { binding: bindingAt(END - 300), end: END };
    const whole = settle(account({ ts: END - 900 }), END + 900, pool, START, program);
    for (const cut of [END - 301, END - 300, END - 1, END, END + 1, END + 899]) {
      const first = settle(account({ ts: END - 900 }), cut, pool, START, program);
      expect(settle(first, END + 900, pool, START, program)).toEqual(whole);
    }
  });
});

describe('points accrual, liquidity', () => {
  const provider = (overrides: Partial<LedgerAccount> = {}): LedgerAccount => ({
    ...newAccount(START),
    liquidity: 2_000n * ONE,
    ...overrides,
  });

  it('accrues 5 points per dollar of in-range liquidity per day, by the second', () => {
    const settled = settle(provider(), START + 3_600, GENESIS_POOL, START);
    expect(settled.points).toEqual(withPoints({ liquidityRaw: 2_000n * ONE * 5n * 3_600n }));
    expect(settled.liquidity).toBe(2_000n * ONE);
    expect(settled.liquidityRaw).toBe(2_000n * ONE * 3_600n);
  });

  it('accrues beside debt and a pool deposit without changing either', () => {
    const points = accrue(account({ liquidity: 2_000n * ONE }), START + 100, pool);
    expect(points.borrowRaw).toBe(1_000n * ONE * 100n);
    expect(points.poolRaw).toBe(200n * ONE * 2n * 100n);
    expect(points.liquidityRaw).toBe(2_000n * ONE * 5n * 100n);
  });

  it('stops at the program end', () => {
    const end = START + 1_000;
    expect(accrue(provider(), end + 5_000, GENESIS_POOL, undefined, end).liquidityRaw).toBe(2_000n * ONE * 5n * 1_000n);
    expect(accrue(provider({ ts: end }), end + 5_000, GENESIS_POOL, undefined, end).liquidityRaw).toBe(0n);
  });

  it('counts liquidity points after the binding toward the bound points', () => {
    expect(accrue(provider(), START + 1_000, GENESIS_POOL, bindingAt(START + 400)).boundRaw).toBe(2_000n * ONE * 5n * 600n);
    const all = accrue(account({ liquidity: 2_000n * ONE }), START + 1_000, pool, bindingAt(START));
    expect(all.boundRaw).toBe(all.borrowRaw + all.poolRaw + all.liquidityRaw);
  });

  it('accrues nothing with no liquidity in range', () => {
    expect(accrue(provider({ liquidity: 0n }), START + DAY, GENESIS_POOL).liquidityRaw).toBe(0n);
  });
});
