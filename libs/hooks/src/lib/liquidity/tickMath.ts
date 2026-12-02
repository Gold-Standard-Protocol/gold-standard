/**
 * Uniswap v3 tick arithmetic in exact integers: the square root price of a tick, a port of
 * the pool's own TickMath, and the tick of a price given as a fraction. Nothing here goes
 * through a float, so a tick computed in the browser is the tick the pool would compute.
 */

export const MIN_TICK = -887_272;
export const MAX_TICK = 887_272;
export const Q96 = 1n << 96n;
const Q192 = Q96 * Q96;
const MAX_UINT256 = (1n << 256n) - 1n;

/** sqrt(1.0001^-(2^bit)) as a Q128 number, for bit 1 to 19, as in the pool's TickMath. */
const TICK_BIT_FACTORS: readonly bigint[] = [
	0xfff97272373d413259a46990580e213an,
	0xfff2e50f5f656932ef12357cf3c7fdccn,
	0xffe5caca7e10e4e61c3624eaa0941cd0n,
	0xffcb9843d60f6159c9db58835c926644n,
	0xff973b41fa98c081472e6896dfb254c0n,
	0xff2ea16466c96a3843ec78b326b52861n,
	0xfe5dee046a99a2a811c461f1969c3053n,
	0xfcbe86c7900a88aedcffc83b479aa3a4n,
	0xf987a7253ac413176f2b074cf7815e54n,
	0xf3392b0822b70005940c7a398e4b70f3n,
	0xe7159475a2c29b7443b29c7fa6e889d9n,
	0xd097f3bdfd2022b8845ad8f792aa5825n,
	0xa9f746462d870fdf8a65dc1f90e061e5n,
	0x70d869a156d2a1b890bb3df62baf32f7n,
	0x31be135f97d08fd981231505542fcfa6n,
	0x9aa508b5b7a84e1c677de54f3e99bc9n,
	0x5d6af8dedb81196699c329225ee604n,
	0x2216e584f5fa1ea926041bedfe98n,
	0x48a170391f7dc42444e8fa2n,
];
const TICK_BIT_ZERO_FACTOR = 0xfffcb933bd6fad37aa2d162d1a594001n;

export const isTick = (value: unknown): value is number =>
	typeof value === 'number' && Number.isInteger(value) && value >= MIN_TICK && value <= MAX_TICK;

/** sqrt(1.0001^tick) as a Q96 number, exactly as the pool computes it. */
export function getSqrtRatioAtTick(tick: number): bigint {
	if (!isTick(tick)) throw new RangeError(`tick ${String(tick)} is outside the Uniswap v3 range`);
	const magnitude = Math.abs(tick);
	const start = (magnitude & 1) !== 0 ? TICK_BIT_ZERO_FACTOR : 1n << 128n;
	const ratio = TICK_BIT_FACTORS.reduce(
		(running, factor, index) => ((magnitude & (1 << (index + 1))) !== 0 ? (running * factor) >> 128n : running),
		start
	);
	const oriented = tick > 0 ? MAX_UINT256 / ratio : ratio;
	return (oriented >> 32n) + (oriented % (1n << 32n) === 0n ? 0n : 1n);
}

/** A raw price, token1 per token0 in base units, as an exact fraction. */
export interface Ratio {
	readonly numerator: bigint;
	readonly denominator: bigint;
}

/** True when the price of `tick` is at or below `ratio`. */
const tickPriceAtMost = (tick: number, ratio: Ratio): boolean => {
	const sqrt = getSqrtRatioAtTick(tick);
	return sqrt * sqrt * ratio.denominator <= ratio.numerator * Q192;
};

/** The highest tick whose price is not above `ratio`. Throws when the ratio is outside what a pool can hold. */
export function floorTickForRatio(ratio: Ratio): number {
	if (ratio.numerator <= 0n || ratio.denominator <= 0n) throw new RangeError('a price must be positive');
	if (!tickPriceAtMost(MIN_TICK, ratio)) throw new RangeError('the price is below the lowest Uniswap v3 tick');
	const search = (low: number, high: number): number => {
		// Invariant: the price of `low` is at or below the ratio, the price of `high` is above it.
		if (high - low <= 1) return low;
		const middle = Math.floor((low + high) / 2);
		return tickPriceAtMost(middle, ratio) ? search(middle, high) : search(low, middle);
	};
	return tickPriceAtMost(MAX_TICK, ratio) ? MAX_TICK : search(MIN_TICK, MAX_TICK);
}

/** The lowest tick whose price is not below `ratio`. */
export function ceilTickForRatio(ratio: Ratio): number {
	const floor = floorTickForRatio(ratio);
	const sqrt = getSqrtRatioAtTick(floor);
	const exact = sqrt * sqrt * ratio.denominator === ratio.numerator * Q192;
	return exact || floor === MAX_TICK ? floor : floor + 1;
}

const assertSpacing = (spacing: number): void => {
	if (!Number.isInteger(spacing) || spacing <= 0) throw new RangeError('tick spacing must be a positive whole number');
};

/** The nearest usable tick at or below `tick`. Adding zero turns a negative zero into zero. */
export function floorToSpacing(tick: number, spacing: number): number {
	assertSpacing(spacing);
	return Math.floor(tick / spacing) * spacing + 0;
}

/** The nearest usable tick at or above `tick`. */
export function ceilToSpacing(tick: number, spacing: number): number {
	assertSpacing(spacing);
	return Math.ceil(tick / spacing) * spacing + 0;
}

/** The largest integer whose square is not above `value`. */
export function integerSqrt(value: bigint): bigint {
	if (value < 0n) throw new RangeError('square root of a negative number');
	if (value < 2n) return value;
	const search = (low: bigint, high: bigint): bigint => {
		// Invariant: low squared is at most the value, high squared is above it.
		if (low + 1n >= high) return low;
		const middle = (low + high) >> 1n;
		return middle * middle <= value ? search(middle, high) : search(low, middle);
	};
	const low = 1n << BigInt((value.toString(2).length - 1) >> 1);
	return search(low, low << 1n);
}
