/** Aave quotes its rates as a nominal annual rate with 27 decimals. */
const RAY = 10n ** 27n;
/** Morpho quotes a rate per second with 18 decimals. */
const WAD = 10n ** 18n;
const SECONDS_PER_YEAR = 31_536_000n;

/** Hundredths of a percent, rounded to the nearest: precise enough for a rate shown to two decimals. */
const toPercent = (numerator: bigint, denominator: bigint): number =>
	Number((numerator * 10_000n + denominator / 2n) / denominator) / 100;

/** A nominal annual rate in percent from Aave's 27 decimal figure (4.46 for 4.46%). */
export function annualPercentFromRay(rate: bigint): number {
	return toPercent(rate, RAY);
}

/**
 * A nominal annual rate in percent from a per-second rate with 18 decimals: the rate times
 * the seconds of a year, with no compounding, the same basis as the Gold Standard rate and
 * as Aave's figure, so the three compare like for like.
 */
export function annualPercentFromPerSecondWad(rate: bigint): number {
	return toPercent(rate * SECONDS_PER_YEAR, WAD);
}

/** A year's interest on a loan at a nominal annual rate, in whole dollars. */
export function yearlyInterest(loanDollars: number, annualPercent: number): number {
	return Math.round((loanDollars * annualPercent) / 100);
}
