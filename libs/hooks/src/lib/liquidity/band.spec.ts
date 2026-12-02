import { bandTicks, dollarPriceAtSqrtPrice, isInRange, rawRatioForDollarPrice, type PoolTokens } from './band';
import { getSqrtRatioAtTick, Q96 } from './tickMath';

/** The mainnet pool: GSUSD (18 decimals) is token0, USDC (6 decimals) is token1. */
const GSUSD_FIRST: PoolTokens = { gsusdIsToken0: true, gsusdDecimals: 18, pairDecimals: 6 };
/** The same pair on a chain where the paired token's address sorts first. */
const GSUSD_SECOND: PoolTokens = { gsusdIsToken0: false, gsusdDecimals: 18, pairDecimals: 6 };

describe('bandTicks', () => {
	// Derived apart from this code: ln(0.995e-12) / ln(1.0001) = -276374.15 and
	// ln(1.005e-12) / ln(1.0001) = -276274.15, rounded outward to a spacing of 10.
	it('gives the mainnet band, GSUSD as token0', () => {
		expect(bandTicks(GSUSD_FIRST, 10)).toEqual({ tickLower: -276380, tickUpper: -276270 });
	});

	// With the order reversed the raw price is 1e12 / P, so the ticks mirror: 276274.15 and 276374.15.
	it('mirrors the band when GSUSD is token1', () => {
		expect(bandTicks(GSUSD_SECOND, 10)).toEqual({ tickLower: 276270, tickUpper: 276380 });
	});

	it('widens, never narrows, at a coarser spacing', () => {
		expect(bandTicks(GSUSD_SECOND, 60)).toEqual({ tickLower: 276240, tickUpper: 276420 });
		expect(bandTicks(GSUSD_FIRST, 1)).toEqual({ tickLower: -276375, tickUpper: -276274 });
	});

	// Two 18-decimal tokens: ln(0.995) / ln(1.0001) = -50.13 and ln(1.005) / ln(1.0001) = 49.88.
	it('follows the decimals read from the chain', () => {
		expect(bandTicks({ gsusdIsToken0: true, gsusdDecimals: 18, pairDecimals: 18 }, 10)).toEqual({ tickLower: -60, tickUpper: 50 });
		expect(bandTicks({ gsusdIsToken0: false, gsusdDecimals: 18, pairDecimals: 18 }, 10)).toEqual({ tickLower: -50, tickUpper: 60 });
	});

	it('contains the whole dollar band in both orders', () => {
		for (const tokens of [GSUSD_FIRST, GSUSD_SECOND]) {
			const { tickLower, tickUpper } = bandTicks(tokens, 10);
			const prices = [dollarPriceAtSqrtPrice(getSqrtRatioAtTick(tickLower), tokens), dollarPriceAtSqrtPrice(getSqrtRatioAtTick(tickUpper), tokens)];
			expect(Math.min(...prices.map(Number))).toBeLessThanOrEqual(995_000);
			expect(Math.max(...prices.map(Number))).toBeGreaterThanOrEqual(1_005_000);
		}
	});
});

describe('rawRatioForDollarPrice', () => {
	it('scales by the two tokens and turns over with the order', () => {
		const price = { numerator: 995n, denominator: 1000n };
		expect(rawRatioForDollarPrice(price, GSUSD_FIRST)).toEqual({ numerator: 995n * 10n ** 6n, denominator: 1000n * 10n ** 18n });
		expect(rawRatioForDollarPrice(price, GSUSD_SECOND)).toEqual({ numerator: 1000n * 10n ** 18n, denominator: 995n * 10n ** 6n });
	});
});

describe('dollarPriceAtSqrtPrice', () => {
	it('reads one dollar at parity in both orders', () => {
		expect(dollarPriceAtSqrtPrice(Q96 / 10n ** 6n, GSUSD_FIRST)).toBe(1_000_000n);
		expect(dollarPriceAtSqrtPrice(Q96 * 10n ** 6n, GSUSD_SECOND)).toBe(1_000_000n);
	});

	// 1.0001^-276380 * 1e12 = 0.994418558 and 1.0001^-276270 * 1e12 = 1.005416993, from 80-digit decimals.
	it('reads the edges of the mainnet band', () => {
		expect(dollarPriceAtSqrtPrice(getSqrtRatioAtTick(-276380), GSUSD_FIRST)).toBe(994_419n);
		expect(dollarPriceAtSqrtPrice(getSqrtRatioAtTick(-276270), GSUSD_FIRST)).toBe(1_005_417n);
	});

	it('runs the other way when GSUSD is token1: a higher tick is a cheaper GSUSD', () => {
		expect(dollarPriceAtSqrtPrice(getSqrtRatioAtTick(276380), GSUSD_SECOND)).toBe(994_419n);
		expect(dollarPriceAtSqrtPrice(getSqrtRatioAtTick(276270), GSUSD_SECOND)).toBe(1_005_417n);
	});

	it('refuses a price that is not positive', () => {
		expect(() => dollarPriceAtSqrtPrice(0n, GSUSD_FIRST)).toThrow(RangeError);
	});
});

describe('isInRange', () => {
	it('includes the lower tick and excludes the upper, as the pool does', () => {
		const range = { tickLower: -276380, tickUpper: -276270 };
		expect(isInRange(-276380, range)).toBe(true);
		expect(isInRange(-276324, range)).toBe(true);
		expect(isInRange(-276270, range)).toBe(false);
		expect(isInRange(-276381, range)).toBe(false);
	});
});
