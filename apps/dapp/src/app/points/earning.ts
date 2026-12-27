import type { PointsAccountResponse, PointsProgram } from '@goldstandard/trpc';
import { parseWei } from './formatPoints';

type Balances = Extract<PointsAccountResponse, { status: 'ok' }>['balances'];

const RATE_DECIMALS = 6;
const RATE_SCALE = 10n ** BigInt(RATE_DECIMALS);
const BPS = 10_000n;
/** Balances carry 18 decimals and the figure is shown with two. */
const WEI_PER_HUNDREDTH = 10n ** 16n;

/** A rate the API sent as a decimal string ("5", "2.5"), scaled to six decimals, or undefined when it is not one. */
export function parseRate(raw: string): bigint | undefined {
	const match = /^(\d{1,12})(?:\.(\d{1,6}))?$/.exec(raw);
	if (!match) return undefined;
	return BigInt(match[1]) * RATE_SCALE + BigInt((match[2] ?? '').padEnd(RATE_DECIMALS, '0'));
}

/** True when the first rate is a number above every other rate given. */
export function isHighestRate(rate: string, others: readonly string[]): boolean {
	const value = parseRate(rate);
	if (value === undefined) return false;
	return others.every((other) => {
		const parsed = parseRate(other);
		return parsed !== undefined && value > parsed;
	});
}

/**
 * The rate of USDC waiting below the price, or undefined while the API does not score it: the
 * liquidity dimension is off, or the API is one from before it was scored.
 */
export const waitingRateOf = (program: PointsProgram): string | undefined =>
	typeof program.waitingPointsPerDollarDay === 'string' ? program.waitingPointsPerDollarDay : undefined;

export interface EarningInput {
	balances: Balances;
	program: PointsProgram;
	/** True for a wallet that has confirmed a referral, whose own points carry the bonus. */
	referred: boolean;
}

/**
 * What a wallet earns per day at the balances the index counted: each balance times the rate
 * of its source, plus the bonus of a referred wallet. Every factor is one the API sent. The answer has two fraction digits, as the API's own points
 * figures do; it is undefined when a balance or a rate cannot be read, so that the card says
 * so instead of printing a figure it cannot stand behind.
 */
export function pointsPerDay({ balances, program, referred }: EarningInput): string | undefined {
	if (!Number.isSafeInteger(program.referredBonusBps) || program.referredBonusBps < 0) return undefined;
	const sources: (readonly [string, string])[] = [
		[balances.debt, program.borrowPointsPerGsusdDay],
		[balances.poolDeposit, program.poolPointsPerGsusdDay],
		// Liquidity is a source only while the API sends its rate.
		...(program.liquidityPointsPerDollarDay === null ? [] : [[balances.liquidity, program.liquidityPointsPerDollarDay] as const]),
	];
	const waiting = waitingRateOf(program);
	if (waiting !== undefined) sources.push([balances.waiting, waiting]);
	let base = 0n;
	for (const [balance, rate] of sources) {
		const wei = parseWei(balance);
		const scaled = parseRate(rate);
		if (wei === undefined || scaled === undefined) return undefined;
		base += wei * scaled;
	}
	const bonus = BPS + (referred ? BigInt(program.referredBonusBps) : 0n);
	const hundredths = (base * bonus) / (RATE_SCALE * BPS * WEI_PER_HUNDREDTH);
	return `${hundredths / 100n}.${(hundredths % 100n).toString().padStart(2, '0')}`;
}
