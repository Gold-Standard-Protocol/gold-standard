import { describe, expect, it } from 'vitest';
import { annualPercentFromPerSecondWad, annualPercentFromRay, yearlyInterest } from './rateMath';

describe('annualPercentFromRay', () => {
	it('reads the figure Aave stores as a percentage', () => {
		// currentVariableBorrowRate of USDC on Aave v3, Ethereum, read on 2026-12-07.
		expect(annualPercentFromRay(44_560_133_160_316_300_000_000_000n)).toBe(4.46);
		expect(annualPercentFromRay(0n)).toBe(0);
	});
});

describe('annualPercentFromPerSecondWad', () => {
	it('multiplies a per-second rate by the seconds of a year, without compounding', () => {
		// 2% a year, stored per second.
		expect(annualPercentFromPerSecondWad((2n * 10n ** 16n) / 31_536_000n)).toBe(2);
		expect(annualPercentFromPerSecondWad(1_402_329_816n)).toBe(4.42);
		expect(annualPercentFromPerSecondWad(0n)).toBe(0);
	});
});

describe('yearlyInterest', () => {
	it('gives the interest of one year in whole dollars', () => {
		expect(yearlyInterest(10_000, 2)).toBe(200);
		expect(yearlyInterest(10_000, 4.46)).toBe(446);
	});
});
