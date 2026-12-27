import { settle, ZERO_POINTS } from '../ledger/account';
import type { Binding, LedgerAccount, PointsRaw } from '../ledger/account';
import type { PoolState } from '../ledger/poolMirror';
import {
  BPS_SCALE,
  LEADERBOARD_SIZE,
  REFERRED_BONUS_BPS,
  REFERRER_SHARE_BPS,
} from './programConfig';

/** What a referrer has coming: the bound raw points of its referred wallets, and their count. */
export interface RefIncome {
  raw: bigint;
  n: number;
}

export interface LeaderboardEntry {
  /** Lowercase address. */
  a: string;
  raw: bigint;
}

export interface LeaderboardDoc {
  asOfBlock: bigint;
  asOfTimestamp: number;
  participants: number;
  entries: LeaderboardEntry[];
}

export interface PointsBreakdown {
  borrowRaw: bigint;
  poolRaw: bigint;
  liquidityRaw: bigint;
  waitingRaw: bigint;
  bonusRaw: bigint;
  referralRaw: bigint;
  totalRaw: bigint;
}

/**
 * One wallet's points, with the referral amounts applied here, at read time, rounded down:
 * the bonus on its own post-binding points and its share of what its referred wallets
 * earned after their bindings.
 */
export const breakdown = (
  account: PointsRaw | undefined,
  income: RefIncome | undefined
): PointsBreakdown => {
  const { borrowRaw, poolRaw, liquidityRaw, waitingRaw, boundRaw } = account ?? ZERO_POINTS;
  const bonusRaw = (boundRaw * REFERRED_BONUS_BPS) / BPS_SCALE;
  const referralRaw = ((income?.raw ?? 0n) * REFERRER_SHARE_BPS) / BPS_SCALE;
  return {
    borrowRaw,
    poolRaw,
    liquidityRaw,
    waitingRaw,
    bonusRaw,
    referralRaw,
    totalRaw: borrowRaw + poolRaw + liquidityRaw + waitingRaw + bonusRaw + referralRaw,
  };
};

export interface SnapshotInput {
  accounts: ReadonlyMap<string, LedgerAccount>;
  /** Keyed by the lowercase referred wallet. */
  bindings: ReadonlyMap<string, Binding>;
  pool: PoolState;
  asOfBlock: bigint;
  asOfTimestamp: number;
  /** LEDGER_START_TIMESTAMP. */
  start: number;
  /** LEDGER_POINTS_END_TIMESTAMP, when the program has an end. */
  end?: number;
}

export interface Snapshot {
  leaderboard: LeaderboardDoc;
  /** Keyed by the lowercase referrer; every referrer with at least one bound wallet. */
  refincome: Map<string, RefIncome>;
}

const byTotalThenAddress = (left: LeaderboardEntry, right: LeaderboardEntry): number => {
  if (left.raw !== right.raw) return left.raw > right.raw ? -1 : 1;
  return left.a < right.a ? -1 : left.a > right.a ? 1 : 0;
};

export interface Scores {
  /** Every account settled to the index time, keyed by lowercase address. */
  views: Map<string, LedgerAccount>;
  /** Keyed by the lowercase referrer; every referrer with at least one bound wallet. */
  refincome: Map<string, RefIncome>;
  /** Every wallet with points, highest first, the lower address first on a tie. */
  scored: LeaderboardEntry[];
}

/**
 * Every wallet's score as of the index time. Each account is settled to that time in memory
 * only; stored records stay as their last event left them. The ledger's own figures
 * are not read here: a score is built from the points accumulators alone.
 */
export const scoreAccounts = (input: Omit<SnapshotInput, 'asOfBlock'>): Scores => {
  const views = new Map<string, LedgerAccount>();
  for (const [address, account] of input.accounts) {
    views.set(
      address,
      settle(account, input.asOfTimestamp, input.pool, input.start, { binding: input.bindings.get(address), end: input.end })
    );
  }
  const refincome = new Map<string, RefIncome>();
  for (const [wallet, binding] of input.bindings) {
    const referrer = binding.referrer.toLowerCase();
    const current = refincome.get(referrer) ?? { raw: 0n, n: 0 };
    refincome.set(referrer, { raw: current.raw + (views.get(wallet)?.points.boundRaw ?? 0n), n: current.n + 1 });
  }
  const addresses = new Set<string>([...views.keys(), ...refincome.keys()]);
  const scored: LeaderboardEntry[] = [];
  for (const address of addresses) {
    const raw = breakdown(views.get(address)?.points, refincome.get(address)).totalRaw;
    if (raw > 0n) scored.push({ a: address, raw });
  }
  scored.sort(byTotalThenAddress);
  return { views, refincome, scored };
};

/** The leaderboard and the referrers' income as of the index time. */
export const buildSnapshot = (input: SnapshotInput): Snapshot => {
  const { refincome, scored } = scoreAccounts(input);
  return {
    leaderboard: {
      asOfBlock: input.asOfBlock,
      asOfTimestamp: input.asOfTimestamp,
      participants: scored.length,
      entries: scored.slice(0, LEADERBOARD_SIZE),
    },
    refincome,
  };
};

/** The entries of `next` that differ from what was last written. */
export const changedRefIncome = (
  next: ReadonlyMap<string, RefIncome>,
  written: ReadonlyMap<string, RefIncome>
): Map<string, RefIncome> => {
  const changed = new Map<string, RefIncome>();
  for (const [referrer, income] of next) {
    const previous = written.get(referrer);
    if (previous === undefined || previous.raw !== income.raw || previous.n !== income.n) {
      changed.set(referrer, income);
    }
  }
  return changed;
};
