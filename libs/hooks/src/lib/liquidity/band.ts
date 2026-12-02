import { LIQUIDITY_BAND_LOWER, LIQUIDITY_BAND_UPPER, type PriceFraction } from '@goldstandard/constants';
import { ceilTickForRatio, ceilToSpacing, floorTickForRatio, floorToSpacing, Q96, type Ratio } from './tickMath';

/**
 * How the pool holds its two tokens. Uniswap orders a pair by address, so which side GSUSD
 * is on, and how many decimals each has, are read from the chain and never assumed.
 */
export interface PoolTokens {
	gsusdIsToken0: boolean;
	gsusdDecimals: number;
	pairDecimals: number;
}

export interface TickRange {
	tickLower: number;
	tickUpper: number;
}

export interface PriceBand {
	lower: PriceFraction;
	upper: PriceFraction;
}

export const DEFAULT_BAND: PriceBand = { lower: LIQUIDITY_BAND_LOWER, upper: LIQUIDITY_BAND_UPPER };

const pow10 = (decimals: number): bigint => 10n ** BigInt(decimals);

/**
 * The pool's raw price (token1 per token0, in base units) at which one GSUSD costs `price`
 * of the paired token. With GSUSD as token1 the pool's price runs the other way round.
 */
export function rawRatioForDollarPrice(price: PriceFraction, tokens: PoolTokens): Ratio {
	const gsusdUnit = pow10(tokens.gsusdDecimals);
	const pairUnit = pow10(tokens.pairDecimals);
	return tokens.gsusdIsToken0
		? { numerator: price.numerator * pairUnit, denominator: price.denominator * gsusdUnit }
		: { numerator: price.denominator * gsusdUnit, denominator: price.numerator * pairUnit };
}

/**
 * The ticks of a dollar band, rounded outward to the pool's tick spacing, so the range sent
 * to the pool always contains the whole band. With GSUSD as token1 the band's upper dollar
 * price is the pool's lower tick.
 */
export function bandTicks(tokens: PoolTokens, tickSpacing: number, band: PriceBand = DEFAULT_BAND): TickRange {
	const [low, high] = tokens.gsusdIsToken0 ? [band.lower, band.upper] : [band.upper, band.lower];
	return {
		tickLower: floorToSpacing(floorTickForRatio(rawRatioForDollarPrice(low, tokens)), tickSpacing),
		tickUpper: ceilToSpacing(ceilTickForRatio(rawRatioForDollarPrice(high, tokens)), tickSpacing),
	};
}

/** Dollar prices are carried with six decimals: 1_000_000n is one dollar. */
export const DOLLAR_PRICE_DECIMALS = 6;
const DOLLAR_PRICE_UNIT = pow10(DOLLAR_PRICE_DECIMALS);

/**
 * What one GSUSD costs in the paired token at a pool square root price, with six decimals,
 * rounded to the nearest. Zero for a price too small to show.
 */
export function dollarPriceAtSqrtPrice(sqrtPriceX96: bigint, tokens: PoolTokens): bigint {
	if (sqrtPriceX96 <= 0n) throw new RangeError('a square root price must be positive');
	const squared = sqrtPriceX96 * sqrtPriceX96;
	const q192 = Q96 * Q96;
	const gsusdUnit = pow10(tokens.gsusdDecimals);
	const pairUnit = pow10(tokens.pairDecimals);
	const [numerator, denominator] = tokens.gsusdIsToken0
		? [squared * gsusdUnit * DOLLAR_PRICE_UNIT, q192 * pairUnit]
		: [q192 * gsusdUnit * DOLLAR_PRICE_UNIT, squared * pairUnit];
	return (numerator + denominator / 2n) / denominator;
}

/** True when a position over `range` is active at `tick`: the pool's own rule, lower inclusive, upper exclusive. */
export function isInRange(tick: number, range: TickRange): boolean {
	return tick >= range.tickLower && tick < range.tickUpper;
}
