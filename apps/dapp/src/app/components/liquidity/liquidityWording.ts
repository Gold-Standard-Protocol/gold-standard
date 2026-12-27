import {
	LIQUIDITY_BAND_LOWER,
	LIQUIDITY_BAND_UPPER,
	LIQUIDITY_POSITION_SCAN_LIMIT,
	type PriceFraction,
} from '@goldstandard/constants';
import { DOLLAR_PRICE_DECIMALS, LIQUIDITY_STEPS } from '@goldstandard/hooks';
import { canonicalAmount } from '@goldstandard/utils';
import type { PlanSummary } from '../plan/PlanDialog';
import { formatTokenAmountPrecise } from '../../lib/format';

/**
 * Every sentence of the liquidity widget that carries a figure or a token's symbol. The
 * figures all come from the chain; the two band prices come from the one pair of constants
 * the ticks are computed from.
 */

const bandPrice = (price: PriceFraction): string => `$${(Number(price.numerator) / Number(price.denominator)).toFixed(3)}`;

/** "$0.995" and "$1.005": the band as the page states it. */
export const BAND_LOW = bandPrice(LIQUIDITY_BAND_LOWER);
export const BAND_HIGH = bandPrice(LIQUIDITY_BAND_UPPER);

/** A dollar price carried with six decimals, shown with four: "$1.0002". */
export function formatDollarPrice(priceE6: bigint): string {
	return `$${(Number(priceE6) / 10 ** DOLLAR_PRICE_DECIMALS).toFixed(4)}`;
}

/**
 * A token amount as a figure: two decimals, more for an amount below a cent, and the exact
 * decimal for one smaller still. An amount that is not nothing is never shown as zero.
 */
export function amountFigure(value: bigint | undefined, decimals: number): string {
	const rounded = formatTokenAmountPrecise(value, decimals);
	if (value === undefined || value === 0n || Number(rounded.replace(/,/g, '')) !== 0) return rounded;
	return canonicalAmount(value, decimals);
}

/** A token amount with its symbol. */
export function tokenFigure(value: bigint | undefined, decimals: number, symbol: string): string {
	return `${amountFigure(value, decimals)} ${symbol}`;
}

export interface PairFigures {
	gsusd: bigint;
	pair: bigint;
	pairDecimals: number;
	pairSymbol: string;
}

/** Below a hundredth of a cent, or above a thousand dollars, a range edge is an end of the scale. */
const RANGE_FLOOR_E6 = 100n;
const RANGE_CEILING_E6 = 1_000_000_000n;

const GSUSD_DECIMALS = 18;
/** Reviews show the headline at six decimals, rounded down, like every other figure typed in the app. */
const SIX_DECIMAL_STEP = 10n ** 12n;

export const gsusdFigure = (value: bigint): string => tokenFigure(value, GSUSD_DECIMALS, 'GSUSD');
export const pairFigure = (figures: PairFigures, value: bigint = figures.pair): string => tokenFigure(value, figures.pairDecimals, figures.pairSymbol);
export const bothFigures = (figures: PairFigures): string => `${gsusdFigure(figures.gsusd)} and ${pairFigure(figures)}`;

export const WORDING = {
	bandSentence: `Both tokens go in around the price, in one band: one GSUSD between ${BAND_LOW} and ${BAND_HIGH}.`,
	risk: (pairSymbol: string) =>
		`If the pool price leaves the band, a position ends up entirely in GSUSD or entirely in ${pairSymbol}, and it stops earning until the price returns.`,
	gsusdLabel: 'GSUSD to add',
	pairLabel: (pairSymbol: string) => `${pairSymbol} to add`,
	priceLabel: 'Pool price now',
	priceValue: (priceE6: bigint, pairSymbol: string) => `${formatDollarPrice(priceE6)} ${pairSymbol} per GSUSD`,
	bandLabel: 'Price band',
	bandValue: `${BAND_LOW} to ${BAND_HIGH}`,
	depositLabel: 'You deposit',
	action: 'Add liquidity',
	reading: 'Reading the pool price.',
	readFailed: 'The pool could not be read. Check your connection; it is read again every few seconds.',
	noPool: 'There is no GSUSD pool at this fee tier on this network yet.',
	outOfBand: (priceE6: bigint) =>
		`The pool price is ${formatDollarPrice(priceE6)}, outside the band from ${BAND_LOW} to ${BAND_HIGH}. A position added now would hold one token only and earn nothing, so adding liquidity is off until the price returns.`,
	balancesUnread: 'Your balances could not be read. Check your connection and try again.',
	missingToken: (missing: readonly string[], pairSymbol: string) =>
		`This takes both tokens. Your wallet holds no ${missing.join(' and no ')}.${
			missing.length === 1 && missing[0] === 'GSUSD' ? ` Choose ${pairSymbol} only to add without it.` : ''
		}`,
	otherShort: (needed: string, held: string) => `This needs ${needed} and your wallet holds ${held}.`,
	tooSmall: 'This amount is too small to add.',
	whatToAdd: 'What to add',
	both: (pairSymbol: string) => `GSUSD and ${pairSymbol}`,
	pairOnly: (pairSymbol: string) => `${pairSymbol} only`,
	/** What USDC alone earns: points as it waits, where the build has the points page, and fees only once it trades. */
	pairOnlyEarns: (points: boolean) =>
		points ? 'It earns points while it waits, and trading fees once GSUSD trades inside that band.' : 'It earns nothing until GSUSD trades inside that band.',
	pairOnlySentence: (pairSymbol: string, low: string, high: string) =>
		`${pairSymbol} alone goes in below the price now, from ${low} to ${high}, and buys GSUSD from people who sell there.`,
	pairOnlyRisk: (pairSymbol: string, low: string) => `If GSUSD falls below ${low}, all of your ${pairSymbol} has become GSUSD and it stops earning until the price returns.`,
	pairOnlyClosed: (priceE6: bigint, pairSymbol: string) =>
		`The pool price is ${formatDollarPrice(priceE6)}, at or under the bottom of the band this page adds liquidity in, so there is no room below it for ${pairSymbol} alone.`,
	pairMissing: (pairSymbol: string) => `Your wallet holds no ${pairSymbol}.`,
	connectFirst: 'Connect a wallet to see your positions in this pool.',
	positionsReading: 'Reading your positions.',
	positionsFailed: 'Your positions could not be read. Check your connection; they are read again every few seconds.',
	noPositions: 'You have no liquidity in this pool.',
	capped: `Only the last ${LIQUIDITY_POSITION_SCAN_LIMIT} Uniswap positions in this wallet were checked. An older position in this pool is not listed here; it is on Uniswap.`,
	inRangeLabel: 'In range',
	outOfRangeLabel: 'Out of range',
	inRange: (points: boolean) => (points ? 'Earning fees and counted for points.' : 'Earning fees.'),
	waitingLabel: 'Waiting',
	waiting: (points: boolean) =>
		points
			? 'Counted for points while it waits below the price. It earns fees once GSUSD trades inside this range.'
			: 'Waiting below the price. It earns fees once GSUSD trades inside this range.',
	outOfRange: (points: boolean) =>
		points
			? 'Not earning fees and not counted for points until the pool price returns to this range.'
			: 'Not earning fees until the pool price returns to this range.',
	rangeLabel: 'Range',
	/** A range made on Uniswap may run to an end of the price scale; such an end is said in words, not as a number. */
	rangeValue: (lowE6: bigint, highE6: bigint) => {
		const openBelow = lowE6 < RANGE_FLOOR_E6;
		const openAbove = highE6 > RANGE_CEILING_E6;
		if (openBelow && openAbove) return 'Every price';
		if (openBelow) return `Up to ${formatDollarPrice(highE6)}`;
		if (openAbove) return `From ${formatDollarPrice(lowE6)} up`;
		return `${formatDollarPrice(lowE6)} to ${formatDollarPrice(highE6)}`;
	},
	holdsLabel: 'Holds now',
	feesLabel: 'Uncollected fees',
	feesReading: 'Reading',
	feesFailed: 'Read failed, retrying',
	remove: 'Remove liquidity',
	collect: 'Collect fees',
	positionName: (tokenId: bigint) => `Position ${tokenId.toString()}`,
} as const;

/**
 * The headline of a review: the GSUSD side, or the paired token when there is no GSUSD in it.
 * A deposit restates what was typed, to six decimals and rounded down like every other typed
 * figure. A removal or a collection states what the chain holds, as the list beside it does.
 */
function headline(figures: PairFigures, typed: boolean): { amount: string; unit: string; other: string | undefined } {
	const plain = (value: bigint, decimals: number): string => amountFigure(value, decimals).replace(/,/g, '');
	if (figures.gsusd > 0n || figures.pair === 0n) {
		return {
			amount: typed ? canonicalAmount((figures.gsusd / SIX_DECIMAL_STEP) * SIX_DECIMAL_STEP, GSUSD_DECIMALS) : plain(figures.gsusd, GSUSD_DECIMALS),
			unit: 'GSUSD',
			other: figures.pair > 0n ? pairFigure(figures) : undefined,
		};
	}
	return { amount: plain(figures.pair, figures.pairDecimals), unit: figures.pairSymbol, other: undefined };
}

const together = (other: string | undefined) => (other ? [{ label: 'Together with', value: other }] : []);

/** The review of a deposit: both amounts and the band. The minimums go into the call and are not shown: within the band they only say how far the price may move. */
export function addSummary(deposit: PairFigures): PlanSummary {
	const head = headline(deposit, true);
	return {
		noun: 'liquidity',
		verb: 'Adding',
		doneVerb: 'Added',
		amount: head.amount,
		unit: head.unit,
		lines: [
			...together(head.other),
			{ label: 'Earns fees between', value: `${BAND_LOW} and ${BAND_HIGH}` },
		],
		note: 'If the pool price moves before this confirms, slightly less of one token goes in and the rest stays in your wallet. A larger move stops the deposit and nothing is added.',
		stepLabels: {
			[LIQUIDITY_STEPS.approveGsusd]: `Allow Uniswap to take ${gsusdFigure(deposit.gsusd)}`,
			[LIQUIDITY_STEPS.approvePair]: `Allow Uniswap to take ${pairFigure(deposit)}`,
			[LIQUIDITY_STEPS.add]: `Add ${bothFigures(deposit)} to the pool`,
		},
		done: 'The liquidity is in the pool and the position is in your wallet.',
	};
}

/** The review of a deposit of the paired token alone. */
export function addPairOnlySummary(deposit: PairFigures, low: string, high: string, points: boolean): PlanSummary {
	const head = headline({ ...deposit, gsusd: 0n }, true);
	return {
		noun: 'liquidity',
		verb: 'Adding',
		doneVerb: 'Added',
		amount: head.amount,
		unit: head.unit,
		lines: [{ label: 'Earns fees between', value: `${low} and ${high}` }],
		note: `${WORDING.pairOnlyEarns(points)} If the price drops into the band before this confirms, the deposit is refused and nothing is added.`,
		stepLabels: {
			[LIQUIDITY_STEPS.approvePair]: `Allow Uniswap to take ${pairFigure(deposit)}`,
			[LIQUIDITY_STEPS.add]: `Add ${pairFigure(deposit)} to the pool`,
		},
		done: 'The liquidity is in the pool and the position is in your wallet.',
	};
}

/** The review of a removal: what the position holds, its fees, and the least of each token it accepts. */
export function removeSummary(held: PairFigures, minimum: PairFigures, fees: PairFigures | undefined): PlanSummary {
	const head = headline(held, false);
	return {
		noun: 'removal',
		verb: 'Removing',
		doneVerb: 'Removed',
		amount: head.amount,
		unit: head.unit,
		lines: [
			...together(head.other),
			...(fees ? [{ label: 'Plus uncollected fees', value: bothFigures(fees) }] : []),
			{ label: 'At least', value: bothFigures(minimum) },
		],
		note: 'All of the position is removed, and its empty Uniswap token stays in your wallet. If the pool price moves first, you receive more of one token and less of the other. A move that would pay less than the amounts beside "At least" stops the removal.',
		stepLabels: {
			[LIQUIDITY_STEPS.remove]: 'Remove the liquidity and send both tokens and the fees to your wallet',
		},
		done: 'The tokens and the fees are in your wallet.',
	};
}

/** The review of a collection: the fees the position has earned, and nothing else moves. */
export function collectSummary(fees: PairFigures): PlanSummary {
	const head = headline(fees, false);
	return {
		noun: 'collection',
		verb: 'Collecting',
		doneVerb: 'Collected',
		amount: head.amount,
		unit: head.unit,
		lines: together(head.other),
		note: 'The liquidity stays in the pool.',
		stepLabels: { [LIQUIDITY_STEPS.collect]: 'Collect the fees to your wallet' },
		done: 'The fees are in your wallet.',
	};
}
