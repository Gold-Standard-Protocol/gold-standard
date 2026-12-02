import { ceilTickForRatio, ceilToSpacing, floorTickForRatio, floorToSpacing, getSqrtRatioAtTick, integerSqrt, MAX_TICK, MIN_TICK, Q96 } from './tickMath';

describe('getSqrtRatioAtTick', () => {
	// The three values Uniswap's own TickMath test pins.
	it('matches the pool at the ends of the range and at tick zero', () => {
		expect(getSqrtRatioAtTick(MIN_TICK)).toBe(4295128739n);
		expect(getSqrtRatioAtTick(0)).toBe(Q96);
		expect(getSqrtRatioAtTick(MAX_TICK)).toBe(1461446703485210103287273052203988822378723970342n);
	});

	// Derived apart from this code, with 80-digit decimals: sqrt(1.0001^tick) * 2^96, rounded up.
	it('matches an independent decimal calculation at the band ticks of the mainnet pool', () => {
		expect(getSqrtRatioAtTick(-276380)).toBe(79006749444184652403156n);
		expect(getSqrtRatioAtTick(-276270)).toBe(79442461891796301242786n);
	});

	it('refuses a tick outside the range or a fraction of a tick', () => {
		expect(() => getSqrtRatioAtTick(MAX_TICK + 1)).toThrow(RangeError);
		expect(() => getSqrtRatioAtTick(0.5)).toThrow(RangeError);
	});
});

describe('floorTickForRatio and ceilTickForRatio', () => {
	it('give tick zero for a price of exactly one', () => {
		expect(floorTickForRatio({ numerator: 1n, denominator: 1n })).toBe(0);
		expect(ceilTickForRatio({ numerator: 1n, denominator: 1n })).toBe(0);
	});

	// ln(0.995) / ln(1.0001) = -50.13 and ln(1.005) / ln(1.0001) = 49.88.
	it('bracket a price that falls between two ticks', () => {
		expect(floorTickForRatio({ numerator: 995n, denominator: 1000n })).toBe(-51);
		expect(ceilTickForRatio({ numerator: 995n, denominator: 1000n })).toBe(-50);
		expect(floorTickForRatio({ numerator: 1005n, denominator: 1000n })).toBe(49);
		expect(ceilTickForRatio({ numerator: 1005n, denominator: 1000n })).toBe(50);
	});

	it('refuse a price that is not positive', () => {
		expect(() => floorTickForRatio({ numerator: 0n, denominator: 1n })).toThrow(RangeError);
		expect(() => floorTickForRatio({ numerator: 1n, denominator: 0n })).toThrow(RangeError);
	});

	it('stay inside the range a pool can hold', () => {
		expect(floorTickForRatio({ numerator: 10n ** 60n, denominator: 1n })).toBe(MAX_TICK);
		expect(ceilTickForRatio({ numerator: 10n ** 60n, denominator: 1n })).toBe(MAX_TICK);
		expect(() => floorTickForRatio({ numerator: 1n, denominator: 10n ** 60n })).toThrow(RangeError);
	});
});

describe('rounding to the tick spacing', () => {
	it('rounds down and up through zero, and never to a negative zero', () => {
		expect(floorToSpacing(-276375, 10)).toBe(-276380);
		expect(ceilToSpacing(-276274, 10)).toBe(-276270);
		expect(floorToSpacing(276274, 10)).toBe(276270);
		expect(ceilToSpacing(276375, 10)).toBe(276380);
		expect(Object.is(ceilToSpacing(-5, 10), 0)).toBe(true);
		expect(floorToSpacing(40, 10)).toBe(40);
	});

	it('refuses a spacing that is not a positive whole number', () => {
		expect(() => floorToSpacing(1, 0)).toThrow(RangeError);
		expect(() => ceilToSpacing(1, 1.5)).toThrow(RangeError);
	});
});

describe('integerSqrt', () => {
	it('rounds down to a whole number', () => {
		expect([0n, 1n, 2n, 3n, 4n, 15n, 16n, 17n].map(integerSqrt)).toEqual([0n, 1n, 1n, 1n, 2n, 3n, 4n, 4n]);
		expect(integerSqrt(10n ** 60n)).toBe(10n ** 30n);
		expect(integerSqrt(10n ** 60n - 1n)).toBe(10n ** 30n - 1n);
	});

	it('refuses a negative number', () => {
		expect(() => integerSqrt(-1n)).toThrow(RangeError);
	});
});
