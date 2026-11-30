/** One dollar, and a full reading, in parts per million. */
export const PPM = 1_000_000n;

const Q192 = 1n << 192n;

/**
 * The price of GSUSD in the token it is paired with, in parts per million of that token,
 * from the pool's `slot0().sqrtPriceX96`. A Uniswap v3 pool prices token1 in token0 raw
 * units, so the answer turns over when GSUSD is token1 and is scaled by the two decimals.
 */
export const gsusdPricePpm = (sqrtPriceX96: bigint, gsusdIsToken0: boolean, gsusdDecimals: number, pairedDecimals: number): bigint => {
  if (sqrtPriceX96 <= 0n) throw new Error('the pool has no price');
  const square = sqrtPriceX96 * sqrtPriceX96;
  const gsusdUnit = 10n ** BigInt(gsusdDecimals);
  const pairedUnit = 10n ** BigInt(pairedDecimals);
  return gsusdIsToken0 ? (square * gsusdUnit * PPM) / (Q192 * pairedUnit) : (Q192 * gsusdUnit * PPM) / (square * pairedUnit);
};

/**
 * The room left before the price leaves a liquidity range, in parts per million of half the
 * range's width: 1,000,000 with the price at the middle, 0 at either edge and beyond. A
 * position in the range holds an even split near the middle and one token alone at an edge.
 */
export const rangeRoomPpm = (pricePpm: bigint, lowPpm: bigint, highPpm: bigint): bigint => {
  if (highPpm <= lowPpm) throw new Error('the range has no width');
  const nearer = pricePpm - lowPpm < highPpm - pricePpm ? pricePpm - lowPpm : highPpm - pricePpm;
  if (nearer <= 0n) return 0n;
  return (nearer * PPM * 2n) / (highPpm - lowPpm);
};

/** A price in parts per million as dollars to four places: 999900 reads 0.9999. */
export const formatPricePpm = (pricePpm: bigint): string => {
  const tenThousandths = pricePpm / 100n;
  return `${tenThousandths / 10_000n}.${(tenThousandths % 10_000n).toString().padStart(4, '0')}`;
};
