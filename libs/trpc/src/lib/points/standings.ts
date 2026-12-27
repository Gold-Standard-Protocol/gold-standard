import { getAddress } from 'viem';
import { SYNCING } from '../ledger/codec';
import type { LedgerConfig } from '../ledger/env';
import { decodePool, ledgerFingerprint } from '../ledger/meta';
import type { LedgerStore } from '../ledger/store';
import { formatParts } from './format';
import { breakdown, scoreAccounts } from './totals';

/**
 * Every wallet's standing, not only the hundred rows of the leaderboard: what an operator
 * keeps before a change of schedule recomputes the scores (docs/POINTS.md section 7). The
 * figures are computed exactly as the API computes them, from the same stored records.
 */

export interface StandingsRow {
  /** Wallets with exactly equal points share a rank and the next rank skips past them. */
  rank: number;
  /** Checksummed. */
  address: string;
  borrow: string;
  pool: string;
  /** Zero for every wallet while the liquidity dimension is off, as `waiting` is. */
  liquidity: string;
  waiting: string;
  referralBonus: string;
  referralIncome: string;
  total: string;
}

export interface Standings {
  chainId: number;
  /** Checksummed. */
  vault: string;
  startTimestamp: number;
  endTimestamp: number | null;
  /** Always false: no frozen final standings are published (docs/POINTS.md section 2). */
  final: boolean;
  asOfBlock: string;
  asOfTimestamp: number;
  /** True when the account cap was reached, so some wallets are missing. */
  incomplete: boolean;
  participants: number;
  rows: StandingsRow[];
}

export interface StandingsDeps {
  config: LedgerConfig;
  store: Pick<LedgerStore, 'readMeta' | 'loadAccounts' | 'loadReferrals'>;
}

const NOT_READY = 'The usage ledger holds no finished state for this configuration; let the API finish its run first.';
const MOVED = 'The usage ledger changed while it was read; run the export again.';

/**
 * Reads the whole index and scores every wallet as of the index time. Throws, with a
 * message for the operator, when the index is absent, belongs to another configuration, is
 * being recomputed or moved during the read: an export is never partial.
 */
export const readStandings = async ({ config, store }: StandingsDeps): Promise<Standings> => {
  const meta = await store.readMeta();
  if (
    meta === undefined ||
    meta.cursor === null ||
    meta.syncedAt === SYNCING ||
    meta.fingerprint !== ledgerFingerprint(config)
  ) {
    throw new Error(NOT_READY);
  }
  const accounts = await store.loadAccounts();
  const referrals = await store.loadReferrals(-1);
  const bindings = referrals?.bindings ?? new Map();
  if ((await store.readMeta())?.stateId !== meta.stateId || accounts.size !== meta.accounts) throw new Error(MOVED);
  const { views, refincome, scored } = scoreAccounts({
    accounts,
    bindings,
    pool: decodePool(meta.pool),
    asOfTimestamp: meta.asOfTimestamp,
    start: config.startTimestamp,
    end: config.pointsEndTimestamp,
  });
  let rank = 0;
  const rows = scored.map((entry, index): StandingsRow => {
    if (index === 0 || entry.raw !== scored[index - 1].raw) rank = index + 1;
    const points = breakdown(views.get(entry.a)?.points, refincome.get(entry.a));
    const shown = formatParts([
      points.borrowRaw,
      points.poolRaw,
      points.liquidityRaw,
      points.waitingRaw,
      points.bonusRaw,
      points.referralRaw,
    ]);
    const [borrow, pool, liquidity, waiting, referralBonus, referralIncome] = shown.parts;
    return { rank, address: getAddress(entry.a), borrow, pool, liquidity, waiting, referralBonus, referralIncome, total: shown.total };
  });
  return {
    chainId: config.chainId,
    vault: getAddress(config.vault),
    startTimestamp: config.startTimestamp,
    endTimestamp: config.pointsEndTimestamp ?? null,
    final: false,
    asOfBlock: meta.cursor,
    asOfTimestamp: meta.asOfTimestamp,
    incomplete: meta.truncated,
    participants: rows.length,
    rows,
  };
};

const CSV_COLUMNS = ['rank', 'address', 'borrow', 'pool', 'liquidity', 'waiting', 'referralBonus', 'referralIncome', 'total'] as const;

/** One header line and one line per wallet. Every value is a number or a hex address, so nothing needs quoting. */
export const standingsToCsv = (standings: Standings): string =>
  [CSV_COLUMNS.join(','), ...standings.rows.map((row) => CSV_COLUMNS.map((column) => row[column]).join(','))]
    .join('\n')
    .concat('\n');
