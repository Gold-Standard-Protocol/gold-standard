import type { Address } from 'viem';
import {
  BORROW_POINTS_PER_GSUSD_DAY,
  LIQUIDITY_POINTS_PER_DOLLAR_DAY,
  POOL_POINTS_PER_GSUSD_DAY,
  WAITING_POINTS_PER_DOLLAR_DAY,
} from '../points/programConfig';
import { programSeconds } from '../points/programClock';
import { compounded } from './poolMirror';
import type { PoolState } from './poolMirror';

/**
 * The points program's accumulators, computed beside the ledger figures and never
 * mixed into them (docs/POINTS.md). Raw units: wei times seconds times the weight of the
 * source.
 */
export interface PointsRaw {
  /** Raw points from vault debt accrued up to the record's `ts`. */
  borrowRaw: bigint;
  /** Raw points from the stability pool deposit accrued up to the record's `ts`. */
  poolRaw: bigint;
  /** Raw points from in-range liquidity accrued up to the record's `ts`. */
  liquidityRaw: bigint;
  /** Raw points from liquidity waiting below the price accrued up to the record's `ts`. */
  waitingRaw: bigint;
  /** The part of the four above that accrued after the wallet's referral binding time. */
  boundRaw: bigint;
}

export interface Binding {
  referrer: Address;
  /** Unix seconds from which the referral applies. */
  boundAt: number;
}

/** What points accrual needs beyond the ledger's own inputs. */
export interface PointsSettle {
  /** The wallet's referral binding, when it has one. */
  binding?: Binding;
  /** LEDGER_POINTS_END_TIMESTAMP, when the program has an end: time after it earns no points. */
  end?: number;
}

export const ZERO_POINTS: PointsRaw = { borrowRaw: 0n, poolRaw: 0n, liquidityRaw: 0n, waitingRaw: 0n, boundRaw: 0n };

export interface LedgerAccount {
  /** Tracked vault debt principal, wei. */
  debt: bigint;
  /** The pool mirror's record of this depositor. */
  stored: bigint;
  snapP: bigint;
  snapScale: bigint;
  snapEpoch: bigint;
  /**
   * The value at the peg of the account's liquidity positions that are in range, dollars
   * with 18 decimals. Zero while the liquidity dimension is off.
   */
  liquidity: bigint;
  /** The same, for the positions that wait below the price (ledger/liquidity.ts, isWaiting). */
  waiting: bigint;
  /** Vault debt held over time up to `ts`: wei times seconds. */
  debtRaw: bigint;
  /** Stability pool deposit held over time up to `ts`: wei times seconds. */
  poolRaw: bigint;
  /** In-range liquidity provided over time up to `ts`: dollar wei times seconds. */
  liquidityRaw: bigint;
  /** Waiting liquidity provided over time up to `ts`: dollar wei times seconds. */
  waitingRaw: bigint;
  /** Unix seconds the figures and the points accumulators are settled to. */
  ts: number;
  /** The points program's accumulators; no ledger figure is derived from them. */
  points: PointsRaw;
}

export const newAccount = (ts: number): LedgerAccount => ({
  debt: 0n,
  stored: 0n,
  snapP: 0n,
  snapScale: 0n,
  snapEpoch: 0n,
  liquidity: 0n,
  waiting: 0n,
  debtRaw: 0n,
  poolRaw: 0n,
  liquidityRaw: 0n,
  waitingRaw: 0n,
  ts,
  points: ZERO_POINTS,
});

/** The seconds between two times that lie at or after the start of the record. */
const recordedSeconds = (from: number, to: number, start: number): bigint =>
  BigInt(Math.max(0, to - Math.max(from, start)));

/**
 * Brings an account's figures up to `t` at its current balances: every second adds
 * the balance held during it, and nothing else. Pure: it returns a new record, or the same
 * one when `t` is not after the record's own time. The indexer calls it before every change
 * of a balance (the account's own events, every pool absorption and every move of the
 * liquidity pool's tick that takes one of its positions into or out of a figure), and the API reader calls it to
 * bring a stored record up to the index time, so the two cannot disagree. `start` is
 * LEDGER_START_TIMESTAMP: time before it is not recorded.
 *
 * The same call accrues the points accumulators over the same interval at the same
 * balances, each weighted by its source, counted from `start` until the program end.
 * `program` carries the wallet's referral binding and the program end; the ledger
 * figures do not depend on it.
 */
export const settle = (
  account: LedgerAccount,
  t: number,
  pool: PoolState,
  start: number,
  program: PointsSettle = {}
): LedgerAccount => {
  if (t <= account.ts) return account;
  const seconds = recordedSeconds(account.ts, t, start);
  const pooled = compounded(account, pool);
  return {
    ...account,
    debtRaw: account.debtRaw + account.debt * seconds,
    poolRaw: account.poolRaw + pooled * seconds,
    liquidityRaw: account.liquidityRaw + account.liquidity * seconds,
    waitingRaw: account.waitingRaw + account.waiting * seconds,
    ts: t,
    points: accruePoints(account, pooled, t, start, program),
  };
};

/**
 * The points accumulators at `t`. Accrual over an interval is rate times the program
 * seconds in it (points/programClock.ts), so a score does not depend on how the interval
 * is cut. The bound part counts only time after the binding.
 */
const accruePoints = (
  account: LedgerAccount,
  pooled: bigint,
  t: number,
  start: number,
  { binding, end }: PointsSettle
): PointsRaw => {
  const borrowRate = account.debt * BORROW_POINTS_PER_GSUSD_DAY;
  const poolRate = pooled * POOL_POINTS_PER_GSUSD_DAY;
  const liquidityRate = account.liquidity * LIQUIDITY_POINTS_PER_DOLLAR_DAY;
  const waitingRate = account.waiting * WAITING_POINTS_PER_DOLLAR_DAY;
  if (borrowRate === 0n && poolRate === 0n && liquidityRate === 0n && waitingRate === 0n) return account.points;
  const secondsAtT = programSeconds(t, start, end);
  const elapsed = secondsAtT - programSeconds(account.ts, start, end);
  const boundElapsed =
    binding !== undefined && t > binding.boundAt
      ? secondsAtT - programSeconds(Math.max(account.ts, binding.boundAt), start, end)
      : 0n;
  const { points } = account;
  return {
    borrowRaw: points.borrowRaw + borrowRate * elapsed,
    poolRaw: points.poolRaw + poolRate * elapsed,
    liquidityRaw: points.liquidityRaw + liquidityRate * elapsed,
    waitingRaw: points.waitingRaw + waitingRate * elapsed,
    boundRaw: points.boundRaw + (borrowRate + poolRate + liquidityRate + waitingRate) * boundElapsed,
  };
};
