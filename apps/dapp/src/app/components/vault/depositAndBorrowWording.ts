import type { MintCapacity } from '@goldstandard/hooks';
import { canonicalAmount, formatFeeBps, type MintFeeSplit } from '@goldstandard/utils';
import type { PlanSummary } from '../plan/PlanDialog';
import { formatEnteredAmount, formatTokenAmount, formatUsd } from '../../lib/format';
import { limitExplanation } from './mintLimit';

/**
 * Why the typed GSUSD is more than the deposit can borrow now. `max` is in whole GSUSD and
 * already leaves the margin Max leaves under the ratio.
 */
export function borrowLimitReason(max: bigint, limitedBy: MintCapacity['limitedBy'], minDebtLabel: string): string {
	if (max === 0n && limitedBy === 'minimum debt') {
		return `This deposit is too small to borrow the ${minDebtLabel} minimum. Deposit more, or deposit without borrowing.`;
	}
	const limit = limitedBy ? ` The limit is ${limitExplanation(limitedBy, minDebtLabel)}.` : '';
	if (max === 0n) return `Nothing can be borrowed against this deposit right now.${limit}`;
	return `The most you can borrow against this deposit now is ${max.toLocaleString('en-US')} GSUSD.${limit}`;
}

/** "400.0%", or "above 1,000%" once the gauge caps, as the position preview reads. */
const ratioFigure = (ratioPercent: number): string => (ratioPercent >= 1000 ? 'above 1,000%' : `${ratioPercent.toFixed(1)}%`);

export interface DepositAndBorrowFigures {
	/** The deposit as exact decimal text, in the collateral's own decimals. */
	deposit: string;
	symbol: string;
	/** GSUSD the vault will owe for this, 18 decimals. */
	borrow: bigint;
	/** The origination fee and what reaches the wallet. */
	mintFee: MintFeeSplit;
	/** The position after both steps. */
	ratioPercent: number;
	liquidationPrice: number;
}

/**
 * What the review, the step list and the outcome say about a deposit and a mint sent as one
 * plan. The sentence for a run that stops after the deposit is the one that matters most: the
 * gold is in the vault by then, and the reader must not be left guessing whether it is.
 */
export function depositAndBorrowSummary(figures: DepositAndBorrowFigures): PlanSummary {
	const deposited = `${formatEnteredAmount(figures.deposit)} ${figures.symbol}`;
	const borrowed = `${formatTokenAmount(figures.borrow, 18, 0)} GSUSD`;
	const fee = figures.mintFee.fee > 0n ? figures.mintFee : undefined;
	return {
		noun: 'deposit and borrow',
		verb: 'Borrowing',
		doneVerb: 'Borrowed',
		amount: canonicalAmount(figures.borrow / 10n ** 18n, 0),
		unit: 'GSUSD',
		lines: [
			{ label: 'Collateral', value: deposited },
			{ label: 'To your wallet', value: `${formatTokenAmount(figures.mintFee.received, 18, 6)} GSUSD` },
			{ label: 'Collateral ratio', value: ratioFigure(figures.ratioPercent) },
			{ label: 'Liquidation price', value: `${formatUsd(figures.liquidationPrice)} per ounce` },
		],
		note: fee
			? `Your vault owes the full ${borrowed}. The ${formatFeeBps(fee.bps)} mint fee is taken from what it sends you.`
			: undefined,
		stepLabels: {
			'approve-collateral': `Allow the vault to take ${deposited}`,
			deposit: `Deposit ${deposited} as collateral`,
			mint: `Borrow ${borrowed} against it`,
		},
		done: `Deposited ${deposited} and borrowed ${borrowed}.`,
		stoppedAfter: {
			'approve-collateral': `The vault may now take ${deposited}. Nothing was deposited and nothing was borrowed.`,
			deposit: `Your ${deposited} was deposited as collateral and nothing was borrowed. Try the step again, or close this and borrow later on the Mint tab.`,
		},
	};
}
