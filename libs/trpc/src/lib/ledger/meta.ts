import { createHash, randomBytes } from 'node:crypto';
import { SYNCING } from './codec';
import type { LedgerMeta } from './codec';
import type { LedgerConfig } from './env';
import {
  MAX_TRACKED_LIQUIDITY_POSITIONS,
  MIN_TRACKED_LIQUIDITY_VALUE,
  MIN_TRACKED_POOL_DEPOSIT,
  REBUILD_WINDOW_MS,
  WAITING_LOWEST_PRICE,
} from './limits';
import { GENESIS_POOL } from './poolMirror';
import type { PoolState } from './poolMirror';
import {
  BORROW_POINTS_PER_GSUSD_DAY,
  LIQUIDITY_POINTS_PER_DOLLAR_DAY,
  POOL_POINTS_PER_GSUSD_DAY,
  WAITING_POINTS_PER_DOLLAR_DAY,
} from '../points/programConfig';

const STATE_ID_BYTES = 8;

/** A new id for every commit, so a second writer notices that the state moved. */
export const newStateId = (): string => randomBytes(STATE_ID_BYTES).toString('hex');

/** The liquidity dimension's part of the fingerprint; undefined, and so absent, while it is off. */
const liquidityFingerprint = (config: LedgerConfig): Record<string, string | number> | undefined =>
  config.liquidity === undefined
    ? undefined
    : {
        pool: config.liquidity.pool.toLowerCase(),
        positionManager: config.liquidity.positionManager.toLowerCase(),
        minTrackedValue: MIN_TRACKED_LIQUIDITY_VALUE.toString(),
        maxTrackedPositions: MAX_TRACKED_LIQUIDITY_POSITIONS,
        waitingLowestPrice: `${WAITING_LOWEST_PRICE.numerator}/${WAITING_LOWEST_PRICE.denominator}`,
      };

/**
 * The points schedule's part of the fingerprint: every weight, and the program end when
 * there is one (JSON drops an undefined value). The referral rates are applied when a
 * score is read and are not part of it.
 */
const pointsFingerprint = (config: LedgerConfig): Record<string, unknown> => ({
  weights: {
    borrow: BORROW_POINTS_PER_GSUSD_DAY.toString(),
    pool: POOL_POINTS_PER_GSUSD_DAY.toString(),
    liquidity: LIQUIDITY_POINTS_PER_DOLLAR_DAY.toString(),
    waiting: WAITING_POINTS_PER_DOLLAR_DAY.toString(),
  },
  endTimestamp: config.pointsEndTimestamp,
});

/**
 * Identifies everything a stored figure depends on. A change to the deployment, the start
 * time, a tracking limit, the liquidity pool, a points weight or the program end changes
 * it, and the indexer then rebuilds from the deploy block. Off, the liquidity dimension adds
 * no key (JSON drops an undefined value); turning it on, or naming another pool or position
 * manager, changes the result.
 */
export const ledgerFingerprint = (config: LedgerConfig): string =>
  createHash('sha256')
    .update(
      JSON.stringify({
        // 2: every record carries the points accumulators beside its figures.
        // 3: liquidity waiting below the price is a figure of its own.
        v: 3,
        chainId: config.chainId,
        vault: config.vault.toLowerCase(),
        pool: config.pool.toLowerCase(),
        deployBlock: config.deployBlock.toString(),
        startTimestamp: config.startTimestamp,
        minTrackedPoolDeposit: MIN_TRACKED_POOL_DEPOSIT.toString(),
        maxAddresses: config.maxAddresses,
        liquidity: liquidityFingerprint(config),
        points: pointsFingerprint(config),
      })
    )
    .digest('hex');

export const encodePool = (pool: PoolState): LedgerMeta['pool'] => ({
  P: pool.P.toString(),
  scale: pool.scale.toString(),
  epoch: pool.epoch.toString(),
  total: pool.total.toString(),
});

export const decodePool = (pool: LedgerMeta['pool']): PoolState => ({
  P: BigInt(pool.P),
  scale: BigInt(pool.scale),
  epoch: BigInt(pool.epoch),
  total: BigInt(pool.total),
});

/** The rebuild times still inside the 24 hour window. */
export const recentRebuilds = (rebuilds: readonly number[], now: number): number[] =>
  rebuilds.filter((at) => now - at < REBUILD_WINDOW_MS && at <= now);

/** The meta of an index that has applied nothing yet. */
export const genesisMeta = (config: LedgerConfig, rebuilds: readonly number[]): LedgerMeta => ({
  v: 1,
  fingerprint: ledgerFingerprint(config),
  stateId: newStateId(),
  cursor: null,
  asOfTimestamp: 0,
  pool: encodePool(GENESIS_POOL),
  accounts: 0,
  truncated: false,
  syncedAt: SYNCING,
  rebuilds: [...rebuilds],
  ...(config.liquidity === undefined ? {} : { lp: { tick: null, positions: 0 } }),
});
