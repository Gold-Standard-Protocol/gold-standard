import { getAddress } from 'viem';
import { describeError } from '../config/redact';
import { settle } from '../ledger/account';
import { decodeAccount } from '../ledger/codec';
import type { LedgerConfig } from '../ledger/env';
import { decodePool } from '../ledger/meta';
import { compounded } from '../ledger/poolMirror';
import { usableMeta } from '../ledger/reader';
import type { LedgerStore } from '../ledger/store';
import { decodeBinding, decodeLeaderboard, decodeRefIncome } from './codec';
import { formatParts, formatPoints } from './format';
import {
  BORROW_POINTS_PER_GSUSD_DAY,
  LIQUIDITY_POINTS_PER_DOLLAR_DAY,
  POOL_POINTS_PER_GSUSD_DAY,
  REFERRED_BONUS_BPS,
  REFERRER_SHARE_BPS,
  WAITING_POINTS_PER_DOLLAR_DAY,
} from './programConfig';
import { breakdown } from './totals';

/** The schedule as the dapp shows it; every number on the page comes from here. */
export interface PointsProgram {
  startTimestamp: number;
  /** The program end, unix seconds: no points accrue after it. Null when the program has no end. */
  endTimestamp: number | null;
  borrowPointsPerGsusdDay: string;
  poolPointsPerGsusdDay: string;
  /**
   * Points per dollar of in-range liquidity in the configured pool per day. Null while the
   * liquidity dimension is off: the page then shows nothing about it.
   */
  liquidityPointsPerDollarDay: string | null;
  /** Points per dollar per day of liquidity waiting below the price. Null while the liquidity dimension is off. */
  waitingPointsPerDollarDay: string | null;
  referrerShareBps: number;
  referredBonusBps: number;
}

export type LeaderboardResponse =
  | { status: 'disabled' }
  | { status: 'unavailable'; program: PointsProgram; /** True from the program end on, by the API clock. */ ended: boolean }
  | {
      status: 'ok';
      program: PointsProgram;
      /** True from the program end on, by the API clock. */
      ended: boolean;
      /** Always false: the ledger keeps running after the program end, so no frozen final standings are published. */
      final: boolean;
      asOfBlock: string;
      asOfTimestamp: number;
      participants: number;
      /** True when the account cap was reached, so some accounts are missing. */
      incomplete: boolean;
      entries: { rank: number; address: string; points: string }[];
    };

export type AccountResponse =
  | { status: 'disabled' }
  | { status: 'unavailable' }
  | {
      status: 'ok';
      address: string;
      /** Always false, as in the leaderboard answer. */
      final: boolean;
      asOfBlock: string;
      asOfTimestamp: number;
      /** `liquidity` and `waiting` are zero while the liquidity dimension is off. */
      points: {
        borrow: string;
        pool: string;
        liquidity: string;
        waiting: string;
        referralBonus: string;
        referralIncome: string;
        total: string;
      };
      /**
       * Wei, as tracked by the index. `liquidity` is the value at the peg, in dollars with 18
       * decimals, of the wallet's positions that are in range, and `waiting` that of the ones that
       * wait below the price.
       */
      balances: { debt: string; poolDeposit: string; liquidity: string; waiting: string };
      referral: { referrer: string | null; boundAt: number | null; referredWallets: number };
    };

export interface ReaderDeps {
  config: LedgerConfig;
  store: Pick<LedgerStore, 'readLeaderboard' | 'readPointsView'>;
}

export const describeProgram = (config: LedgerConfig): PointsProgram => ({
  startTimestamp: config.startTimestamp,
  endTimestamp: config.pointsEndTimestamp ?? null,
  borrowPointsPerGsusdDay: BORROW_POINTS_PER_GSUSD_DAY.toString(),
  poolPointsPerGsusdDay: POOL_POINTS_PER_GSUSD_DAY.toString(),
  liquidityPointsPerDollarDay: config.liquidity === undefined ? null : LIQUIDITY_POINTS_PER_DOLLAR_DAY.toString(),
  waitingPointsPerDollarDay: config.liquidity === undefined ? null : WAITING_POINTS_PER_DOLLAR_DAY.toString(),
  referrerShareBps: Number(REFERRER_SHARE_BPS),
  referredBonusBps: Number(REFERRED_BONUS_BPS),
});

/** True from the program end on. A program with no end never ends. */
export const hasProgramEnded = (config: LedgerConfig, now: number): boolean =>
  config.pointsEndTimestamp !== undefined && Math.floor(now / 1000) >= config.pointsEndTimestamp;

/**
 * Rows in stored order (points, then address) with competition ranks: wallets with exactly
 * equal points share a rank and the next rank skips past them.
 */
const rankedEntries = (
  entries: readonly { a: string; raw: bigint }[]
): { rank: number; address: string; points: string }[] => {
  let rank = 0;
  return entries.map((entry, index) => {
    if (index === 0 || entry.raw !== entries[index - 1].raw) rank = index + 1;
    return { rank, address: getAddress(entry.a), points: formatPoints(entry.raw) };
  });
};

/**
 * The leaderboard as the last finished run left it. Anything short of a fresh, readable
 * index for the configured chain (a stale stamp, a rebuild in progress, an unparsable
 * value, a Redis failure) answers `unavailable`: never an error and never partial numbers.
 */
export const readLeaderboard = async (deps: ReaderDeps, chainId: number, now: number): Promise<LeaderboardResponse> => {
  const program = describeProgram(deps.config);
  const ended = hasProgramEnded(deps.config, now);
  const unavailable: LeaderboardResponse = { status: 'unavailable', program, ended };
  if (chainId !== deps.config.chainId) return unavailable;
  try {
    const raw = await deps.store.readLeaderboard();
    const usable = usableMeta(raw.meta, deps.config, now);
    const leaderboard = decodeLeaderboard(raw.leaderboard);
    if (usable === undefined || leaderboard === undefined) return unavailable;
    return {
      status: 'ok',
      program,
      ended,
      final: false,
      asOfBlock: leaderboard.asOfBlock.toString(),
      asOfTimestamp: leaderboard.asOfTimestamp,
      participants: leaderboard.participants,
      incomplete: usable.meta.truncated,
      entries: rankedEntries(leaderboard.entries),
    };
  } catch (error) {
    console.error('Failed to read the points leaderboard:', describeError(error));
    return unavailable;
  }
};

/** Null when absent, undefined when present but unreadable. */
const optional = <Value>(raw: string | null, decode: (raw: string) => Value | undefined): Value | null | undefined =>
  raw === null ? null : decode(raw);

/**
 * One wallet's points: its stored record settled to the index time with the same function
 * the indexer uses. A wallet with no record has zeros, unless the ledger is incomplete, in
 * which case the record may be one the cap refused and the answer is `unavailable`.
 */
export const readAccount = async (
  deps: ReaderDeps,
  chainId: number,
  address: string,
  now: number
): Promise<AccountResponse> => {
  const unavailable: AccountResponse = { status: 'unavailable' };
  if (chainId !== deps.config.chainId) return unavailable;
  try {
    const raw = await deps.store.readPointsView(address.toLowerCase());
    const usable = usableMeta(raw.meta, deps.config, now);
    const account = optional(raw.account, decodeAccount);
    const income = optional(raw.refincome, decodeRefIncome);
    const binding = optional(raw.referral, decodeBinding);
    if (usable === undefined || account === undefined || income === undefined || binding === undefined) {
      return unavailable;
    }
    if (account === null && usable.meta.truncated) return unavailable;
    const pool = decodePool(usable.meta.pool);
    const view =
      account === null
        ? undefined
        : settle(account, usable.meta.asOfTimestamp, pool, deps.config.startTimestamp, {
            binding: binding ?? undefined,
            end: deps.config.pointsEndTimestamp,
          });
    const points = breakdown(view?.points, income ?? undefined);
    // The six figures add up to the total as shown; each is at most a hundredth above its own floor.
    const shown = formatParts([
      points.borrowRaw,
      points.poolRaw,
      points.liquidityRaw,
      points.waitingRaw,
      points.bonusRaw,
      points.referralRaw,
    ]);
    const [borrow, poolPoints, liquidity, waiting, referralBonus, referralIncome] = shown.parts;
    return {
      status: 'ok',
      address: getAddress(address),
      final: false,
      asOfBlock: usable.cursor,
      asOfTimestamp: usable.meta.asOfTimestamp,
      points: { borrow, pool: poolPoints, liquidity, waiting, referralBonus, referralIncome, total: shown.total },
      balances: {
        debt: (view?.debt ?? 0n).toString(),
        poolDeposit: (view === undefined ? 0n : compounded(view, pool)).toString(),
        liquidity: (view?.liquidity ?? 0n).toString(),
        waiting: (view?.waiting ?? 0n).toString(),
      },
      referral: {
        referrer: binding === null ? null : getAddress(binding.referrer),
        boundAt: binding?.boundAt ?? null,
        referredWallets: income?.n ?? 0,
      },
    };
  } catch (error) {
    console.error('Failed to read a points account:', describeError(error));
    return unavailable;
  }
};
