import { SALE_FEE_BIPS } from '@goldstandard/constants';
import { saleShortfall, type MintCapacity } from '@goldstandard/hooks';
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

/** A sale of the borrowed GSUSD for the token the GSUSD/USDC pool pays in. */
export interface SaleFigures {
	/** The token received, as the token itself names it, and its decimals. */
	symbol: string;
	decimals: number;
	/** GSUSD sold, 18 decimals: what the mint delivers to the wallet. */
	sold: bigint;
	/** What the pool pays for it now, and the least the sale may bring in, in the token's units. */
	proceeds: bigint;
	minProceeds: bigint;
	/** The protocol's share of the sale at the quoted price, already taken out of `proceeds`; zero when none is taken. */
	protocolFee: bigint;
}

const gsusdFigure = (amount: bigint): string => `${formatTokenAmount(amount, 18, 2)} GSUSD`;

/** "998.75 USDC": what the pool pays now, to the cent. */
export const proceedsFigure = (sale: SaleFigures): string => `${formatTokenAmount(sale.proceeds, sale.decimals, 2)} ${sale.symbol}`;

/** The floor of the sale to the cent, rounded DOWN: a figure called "at least" must never be above the floor itself. */
export function minProceedsFigure(sale: SaleFigures): string {
	const step = sale.decimals > 2 ? 10n ** BigInt(sale.decimals - 2) : 1n;
	return `${formatTokenAmount((sale.minProceeds / step) * step, sale.decimals, 2)} ${sale.symbol}`;
}

/** "0.9992 USDC per GSUSD": what each GSUSD sold brings in. */
export function salePriceFigure(sale: SaleFigures): string {
	const proceeds18 = sale.decimals <= 18 ? sale.proceeds * 10n ** BigInt(18 - sale.decimals) : sale.proceeds / 10n ** BigInt(sale.decimals - 18);
	const price = sale.sold > 0n ? (proceeds18 * 10n ** 18n) / sale.sold : 0n;
	return `${formatTokenAmount(price, 18, 4)} ${sale.symbol} per GSUSD`;
}

/** What the protocol takes of the sale, or nothing to say when it takes none. Ends with a space when it says something. */
export function saleFeeSentence(sale: SaleFigures): string {
	if (sale.protocolFee <= 0n) return '';
	return `The protocol takes ${formatFeeBps(SALE_FEE_BIPS)} of what the sale brings, about ${formatTokenAmount(sale.protocolFee, sale.decimals, 2)} ${sale.symbol}, and what you receive is after it. `;
}

/** What the sale gives up against one dollar for each GSUSD, as dollars. */
const givenUp = (sale: SaleFigures): string => formatUsd(Number(saleShortfall(sale.proceeds, sale.decimals, sale.sold) / 10n ** 14n) / 1e4);

/** What to say beside a sale the pool is thin for: offered, but the reader should see what it costs. */
export function saleWarning(sale: SaleFigures): string {
	return `The pool is thin for an amount this size: selling ${gsusdFigure(sale.sold)} here gives up about ${givenUp(sale)} against one dollar for each GSUSD. Borrowing less gives up less.`;
}

/**
 * The ceiling on a loan taken in the pool's token. It is what the pool holds, rounded down to
 * a whole unit: no sale brings in more, and a sale near it is refused on price first.
 */
export function poolDepthSentence(holds: bigint, decimals: number, symbol: string): string {
	const whole = holds / 10n ** BigInt(decimals);
	return `The pool holds ${whole.toLocaleString('en-US')} ${symbol} right now, so no loan can pay out more than that in ${symbol}.`;
}

const SALE_ADVICE = 'Borrow less, or receive GSUSD and sell it in parts.';

export interface SaleProblemInput {
	sold: bigint;
	symbol: string;
	/** The quoter reverted: the pool cannot take the amount. */
	notEnoughLiquidity: boolean;
	/** The quote failed for another reason: the node did not answer. */
	quoteFailed: boolean;
	/** The token's decimals or the router's allowance could not be read for a connected wallet. */
	readsFailed: boolean;
	/** The quoted sale, when it is past the line above which none is offered. */
	refused: SaleFigures | undefined;
}

/** Why no sale is offered and what to do instead, or undefined when one can be. */
export function saleProblem({ sold, symbol, notEnoughLiquidity, quoteFailed, readsFailed, refused }: SaleProblemInput): string | undefined {
	if (notEnoughLiquidity) return `The GSUSD market cannot take ${gsusdFigure(sold)} right now. ${SALE_ADVICE}`;
	if (quoteFailed) return 'The pool price could not be read, so the sale cannot be offered. Check your connection; it is asked for again every few seconds.';
	if (readsFailed) return `Your wallet could not be read for the sale to ${symbol}. Check your connection; it is read again shortly.`;
	if (refused) {
		return `The pool is too thin to sell ${gsusdFigure(sold)}: the sale would give up about ${givenUp(refused)}, more than 2% of it. ${SALE_ADVICE}`;
	}
	return undefined;
}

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
	/** Set when the GSUSD the mint delivers is sold in the same plan. */
	sale?: SaleFigures;
	/** Shown on the review when the pool is thin for the sale. */
	saleWarning?: string;
}

/**
 * What the review, the step list and the outcome say about a deposit and a mint sent as one
 * plan, with or without the sale of the GSUSD that follows them. The sentences for a run that
 * stops part way are the ones that matter most: the gold is in the vault after the deposit and
 * the loan is open after the mint, and the reader must not be left guessing about either.
 */
export function depositAndBorrowSummary(figures: DepositAndBorrowFigures): PlanSummary {
	const deposited = `${formatEnteredAmount(figures.deposit)} ${figures.symbol}`;
	const borrowed = `${formatTokenAmount(figures.borrow, 18, 0)} GSUSD`;
	const fee = figures.mintFee.fee > 0n ? figures.mintFee : undefined;
	const { sale } = figures;
	const sold = sale ? gsusdFigure(sale.sold) : '';
	const feeNote = fee ? `Your vault owes the full ${borrowed}. The ${formatFeeBps(fee.bps)} mint fee is taken from what it sends you.` : undefined;
	const saleNote = sale
		? `The ${sold} it sends you is sold for ${sale.symbol} on Uniswap. ${saleFeeSentence(sale)}The sale is refused if it would bring you less than ${minProceedsFigure(sale)}.`
		: undefined;
	return {
		noun: 'deposit and borrow',
		verb: 'Borrowing',
		doneVerb: 'Borrowed',
		warning: sale ? figures.saleWarning : undefined,
		amount: canonicalAmount(figures.borrow / 10n ** 18n, 0),
		unit: 'GSUSD',
		lines: [
			{ label: 'Collateral', value: deposited },
			...(sale
				? [
						{ label: 'To your wallet', value: `about ${proceedsFigure(sale)}` },
						{ label: 'At least', value: minProceedsFigure(sale) },
					]
				: [{ label: 'To your wallet', value: `${formatTokenAmount(figures.mintFee.received, 18, 6)} GSUSD` }]),
			{ label: 'Collateral ratio', value: ratioFigure(figures.ratioPercent) },
			{ label: 'Liquidation price', value: `${formatUsd(figures.liquidationPrice)} per ounce` },
		],
		note: feeNote && saleNote ? `${feeNote} ${saleNote}` : feeNote ?? saleNote,
		stepLabels: {
			'approve-collateral': `Allow the vault to take ${deposited}`,
			deposit: `Deposit ${deposited} as collateral`,
			mint: `Borrow ${borrowed} against it`,
			...(sale && {
				'approve-sell': `Allow Uniswap to take ${sold}`,
				sell: `Sell ${sold} for ${sale.symbol} on Uniswap`,
			}),
		},
		done: sale
			? `Deposited ${deposited}, borrowed ${borrowed} and sold ${sold} for ${sale.symbol}. The ${sale.symbol} is in your wallet.`
			: `Deposited ${deposited} and borrowed ${borrowed}.`,
		stoppedAfter: {
			'approve-collateral': `The vault may now take ${deposited}. Nothing was deposited and nothing was borrowed.`,
			deposit: `Your ${deposited} was deposited as collateral and nothing was borrowed. Try the step again, or close this and borrow later on the Mint tab.`,
			...(sale && {
				mint: `Your loan is open: your vault owes ${borrowed} and the ${sold} is in your wallet. Nothing was sold. Try the step again, or close this and keep the GSUSD.`,
				'approve-sell': `Your loan is open: your vault owes ${borrowed} and the ${sold} is in your wallet. Uniswap may now take it, but nothing was sold. Try the step again, or close this and keep the GSUSD.`,
			}),
		},
	};
}
