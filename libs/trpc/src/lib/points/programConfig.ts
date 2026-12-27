/**
 * The points schedule. Every number that decides how many points an activity earns lives
 * here and nowhere else: the indexer, the API and (through the API) the dapp all read these
 * constants. Changing a weight changes the ledger's state fingerprint, so the next indexer
 * run recomputes every figure from the deploy block under the new schedule. The two
 * referral rates are applied when a score is read, so changing them needs no recomputation.
 *
 * Points are computed beside the usage ledger, from the same balances over the same seconds.
 * The ledger's own figures stay unweighted. Points are a record of participation
 * only. They have no monetary value and cannot be redeemed.
 */

/** Points per GSUSD of vault debt principal per day. */
export const BORROW_POINTS_PER_GSUSD_DAY = 1n;
/** Points per GSUSD kept in the stability pool per day. */
export const POOL_POINTS_PER_GSUSD_DAY = 2n;
/**
 * Points per dollar of in-range liquidity in the configured Uniswap v3 pool per day. The
 * dollars are the position's value at the peg, with 18 decimals (ledger/liquidityMath.ts).
 */
export const LIQUIDITY_POINTS_PER_DOLLAR_DAY = 5n;

/**
 * Points per dollar per day of liquidity that waits below the price: a position of the
 * dollar token alone, ready to buy GSUSD (ledger/liquidity.ts, isWaiting). It is below the
 * rate of liquidity in range, which works both ways and at the price itself.
 */
export const WAITING_POINTS_PER_DOLLAR_DAY = 3n;

/** The denominator of the two referral rates below: 10,000 basis points make the whole. */
export const BPS_SCALE = 10_000n;

/** 10% of the points a referred wallet earns after its binding go to the referrer on top. */
export const REFERRER_SHARE_BPS = 1_000n;
/** 5% bonus on the points a referred wallet earns itself after its binding. */
export const REFERRED_BONUS_BPS = 500n;

export const SECONDS_PER_DAY = 86_400n;
export const GSUSD_UNIT = 10n ** 18n;
/** Raw units per point: wei of GSUSD times seconds (times the weight of the source). */
export const RAW_PER_POINT = GSUSD_UNIT * SECONDS_PER_DAY;

export const LEADERBOARD_SIZE = 100;
