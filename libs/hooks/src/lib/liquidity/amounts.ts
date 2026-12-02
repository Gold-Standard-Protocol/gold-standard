import { integerSqrt, Q96 } from './tickMath';

const BPS_DENOMINATOR = 10_000n;

const divUp = (numerator: bigint, denominator: bigint): bigint => (numerator + denominator - 1n) / denominator;

const ordered = (a: bigint, b: bigint): [bigint, bigint] => (a <= b ? [a, b] : [b, a]);

/** The liquidity `amount0` buys between two square root prices (LiquidityAmounts.getLiquidityForAmount0). */
export function liquidityForAmount0(sqrtA: bigint, sqrtB: bigint, amount0: bigint): bigint {
	const [lower, upper] = ordered(sqrtA, sqrtB);
	if (lower === upper) return 0n;
	return (amount0 * ((lower * upper) / Q96)) / (upper - lower);
}

/** The liquidity `amount1` buys between two square root prices (LiquidityAmounts.getLiquidityForAmount1). */
export function liquidityForAmount1(sqrtA: bigint, sqrtB: bigint, amount1: bigint): bigint {
	const [lower, upper] = ordered(sqrtA, sqrtB);
	if (lower === upper) return 0n;
	return (amount1 * Q96) / (upper - lower);
}

/** Token0 that `liquidity` holds between two square root prices, rounded down as the pool pays out. */
export function amount0ForLiquidity(sqrtA: bigint, sqrtB: bigint, liquidity: bigint): bigint {
	const [lower, upper] = ordered(sqrtA, sqrtB);
	return (liquidity * Q96 * (upper - lower)) / upper / lower;
}

/** Token1 that `liquidity` holds between two square root prices, rounded down as the pool pays out. */
export function amount1ForLiquidity(sqrtA: bigint, sqrtB: bigint, liquidity: bigint): bigint {
	const [lower, upper] = ordered(sqrtA, sqrtB);
	return (liquidity * (upper - lower)) / Q96;
}

/** Token0 the pool takes for `liquidity`, rounded up as the pool charges (SqrtPriceMath.getAmount0Delta). */
export function amount0ToAdd(sqrtA: bigint, sqrtB: bigint, liquidity: bigint): bigint {
	const [lower, upper] = ordered(sqrtA, sqrtB);
	return divUp(divUp(liquidity * Q96 * (upper - lower), upper), lower);
}

/** Token1 the pool takes for `liquidity`, rounded up as the pool charges (SqrtPriceMath.getAmount1Delta). */
export function amount1ToAdd(sqrtA: bigint, sqrtB: bigint, liquidity: bigint): bigint {
	const [lower, upper] = ordered(sqrtA, sqrtB);
	return divUp(liquidity * (upper - lower), Q96);
}

export interface TokenAmounts {
	amount0: bigint;
	amount1: bigint;
}

/**
 * What a position of `liquidity` holds at the pool's price. Below its range it is all token0,
 * above it all token1 (LiquidityAmounts.getAmountsForLiquidity).
 */
export function amountsForLiquidity(sqrtPrice: bigint, sqrtLower: bigint, sqrtUpper: bigint, liquidity: bigint): TokenAmounts {
	const [lower, upper] = ordered(sqrtLower, sqrtUpper);
	if (sqrtPrice <= lower) return { amount0: amount0ForLiquidity(lower, upper, liquidity), amount1: 0n };
	if (sqrtPrice >= upper) return { amount0: 0n, amount1: amount1ForLiquidity(lower, upper, liquidity) };
	return {
		amount0: amount0ForLiquidity(sqrtPrice, upper, liquidity),
		amount1: amount1ForLiquidity(lower, sqrtPrice, liquidity),
	};
}

export interface PairedDeposit extends TokenAmounts {
	/** The liquidity the position manager will mint for these two amounts at this price. */
	liquidity: bigint;
}

export interface PairingInput {
	sqrtPrice: bigint;
	sqrtLower: bigint;
	sqrtUpper: bigint;
	/** Which token the amount is of: 0 or 1, in the pool's own order. */
	side: 0 | 1;
	amount: bigint;
}

/**
 * The deposit that goes with one typed amount: the liquidity that amount buys at the pool's
 * price, and what the pool takes of the other token for it, rounded up so the other token is
 * never what limits the position.
 *
 * Undefined when the price is not strictly inside the range (a position there would hold one
 * token only) or when the amount is too small to buy any liquidity.
 */
export function pairedDeposit({ sqrtPrice, sqrtLower, sqrtUpper, side, amount }: PairingInput): PairedDeposit | undefined {
	if (amount <= 0n || sqrtPrice <= sqrtLower || sqrtPrice >= sqrtUpper) return undefined;
	const liquidity = side === 0 ? liquidityForAmount0(sqrtPrice, sqrtUpper, amount) : liquidityForAmount1(sqrtLower, sqrtPrice, amount);
	if (liquidity <= 0n) return undefined;
	return side === 0
		? { liquidity, amount0: amount, amount1: amount1ToAdd(sqrtLower, sqrtPrice, liquidity) }
		: { liquidity, amount0: amount0ToAdd(sqrtPrice, sqrtUpper, liquidity), amount1: amount };
}

export interface MaxInput {
	sqrtPrice: bigint;
	sqrtLower: bigint;
	sqrtUpper: bigint;
	side: 0 | 1;
	/** What the wallet holds of the token on `side`, and of the other one. */
	balance: bigint;
	otherBalance: bigint;
}

/**
 * The most of one token a wallet can add: its balance, or less when the other token runs out
 * first. Rounded down, so the deposit it pairs to never asks for more than either balance.
 */
export function maxDepositAmount({ sqrtPrice, sqrtLower, sqrtUpper, side, balance, otherBalance }: MaxInput): bigint {
	const other: 0 | 1 = side === 0 ? 1 : 0;
	const fromOther = pairedDeposit({ sqrtPrice, sqrtLower, sqrtUpper, side: other, amount: otherBalance });
	if (!fromOther) return 0n;
	// What the other balance's liquidity holds of this token, rounded down.
	const affordable =
		side === 0
			? amount0ForLiquidity(sqrtPrice, sqrtUpper, fromOther.liquidity)
			: amount1ForLiquidity(sqrtLower, sqrtPrice, fromOther.liquidity);
	return affordable < balance ? affordable : balance;
}

export interface ToleranceBounds {
	/** The square root price with the price lowered by the tolerance. */
	sqrtDown: bigint;
	/** The square root price with the price raised by the tolerance. */
	sqrtUp: bigint;
}

/**
 * The pool's square root price with the PRICE moved by a tolerance in basis points each way:
 * sqrtP / sqrt(1 + t) and sqrtP * sqrt(1 + t). The lower one is rounded down and the upper
 * one up, so the bounds are never tighter than the tolerance.
 */
export function toleranceBounds(sqrtPrice: bigint, toleranceBps: bigint): ToleranceBounds {
	if (sqrtPrice <= 0n) throw new RangeError('a square root price must be positive');
	if (toleranceBps < 0n || toleranceBps > BPS_DENOMINATOR) throw new RangeError('a tolerance is between 0 and 10,000 basis points');
	const squared = sqrtPrice * sqrtPrice;
	const raised = squared * (BPS_DENOMINATOR + toleranceBps);
	const up = integerSqrt(raised / BPS_DENOMINATOR);
	return {
		sqrtDown: integerSqrt((squared * BPS_DENOMINATOR) / (BPS_DENOMINATOR + toleranceBps)),
		sqrtUp: up * up * BPS_DENOMINATOR === raised ? up : up + 1n,
	};
}

/**
 * The least of each token a deposit or a removal of `liquidity` accepts: what that liquidity
 * holds once the price has moved against the token by the tolerance. Token0 runs out as the
 * price rises, so its floor is taken at the raised price; token1 runs out as it falls, so its
 * floor is taken at the lowered price. Past an edge of the range the token is gone, and its
 * floor is zero. Written in the pool's own terms, so it holds whichever token GSUSD is.
 */
export function minimumAmounts(sqrtPrice: bigint, sqrtLower: bigint, sqrtUpper: bigint, liquidity: bigint, toleranceBps: bigint): TokenAmounts {
	const { sqrtDown, sqrtUp } = toleranceBounds(sqrtPrice, toleranceBps);
	return {
		amount0: amountsForLiquidity(sqrtUp, sqrtLower, sqrtUpper, liquidity).amount0,
		amount1: amountsForLiquidity(sqrtDown, sqrtLower, sqrtUpper, liquidity).amount1,
	};
}
