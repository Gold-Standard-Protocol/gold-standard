import { describe, expect, it } from 'vitest';
import { annualPercentFromPerSecondRate } from './useStabilityFeeRate';

const PRECISION = 10n ** 18n;
const SECONDS_PER_YEAR = 31_536_000n;
/** StabilityModule._annualToPerSecond, the conversion the contract applies when governance sets a rate. */
const perSecond = (annualBps: bigint): bigint => PRECISION + (annualBps * PRECISION) / (10_000n * SECONDS_PER_YEAR);

describe('annualPercentFromPerSecondRate', () => {
	it.each([
		[0n, 0],
		[5n, 0.05],
		[200n, 2],
		[250n, 2.5],
		[5000n, 50],
	])('gives back the rate governance set: %s bps reads as %s%%', (bps, percent) => {
		expect(annualPercentFromPerSecondRate(perSecond(bps))).toBe(percent);
	});

	it('answers nothing for a rate the contract never stores', () => {
		expect(annualPercentFromPerSecondRate(0n)).toBeUndefined();
		expect(annualPercentFromPerSecondRate(PRECISION - 1n)).toBeUndefined();
	});
});
