import { amountToPool, formatDeviationBps, netOfSaleFee, offPegBps, PREMIUM_WARN_BPS, purchaseFee, saleFee, swapImpactBps, swapStanding, type RouteQuote, type RouteSide } from '@goldstandard/hooks';
import type { UsdcRoute } from '@goldstandard/constants';
import { checkAmount, describeAmountProblem } from '@goldstandard/utils';
import { GSUSD_MARKET_COPY } from '../../content/swap';
import { tokenFigure } from '../liquidity/liquidityWording';
import type { PlanSummary } from '../plan/PlanDialog';

const GSUSD_DECIMALS = 18;

/** One token of the swap as the form shows it. */
export interface MarketToken {
	symbol: string;
	decimals: number;
}

export interface MarketTokens {
	paid: MarketToken;
	received: MarketToken;
}

export function marketTokens(side: RouteSide, pair: MarketToken): MarketTokens {
	const gsusd: MarketToken = { symbol: 'GSUSD', decimals: GSUSD_DECIMALS };
	return side === 'buy' ? { paid: pair, received: gsusd } : { paid: gsusd, received: pair };
}

export interface MarketDraftInput {
	side: RouteSide;
	pair: MarketToken;
	/** Whether the protocol takes its share on this route. */
	route: Pick<UsdcRoute, 'saleFeeRecipient'>;
	typed: string;
	/** What the wallet holds of the token it pays with; undefined while unread or with no wallet. */
	balance: bigint | undefined;
	/** What one whole token brings now: the pool's price as it stands. */
	unit: { amountIn: bigint; amountOut: bigint | undefined };
	/** The pool's answer for what of the amount reaches it (amountToPool). */
	quote: { amountOut: bigint | undefined; minOut: bigint | undefined; notEnoughLiquidity: boolean; isError: boolean };
}

export interface MarketDraft {
	/** The typed amount in the paid token's units, once usable. Quoted even when the wallet cannot cover it. */
	amountIn: bigint | undefined;
	/** Why the amount cannot be acted on, said under the field. */
	reason: string | undefined;
	/** Why no swap is offered for a usable amount. */
	problem: string | undefined;
	/** Said beside the figures when the pool is thin for the amount. */
	warning: string | undefined;
	/** What arrives, the least that may, and the price, once quoted and offered. */
	figures: { receives: string; least: string; price: string; fee: string | undefined; minOut: bigint } | undefined;
	ready: boolean;
}

/** The typed amount alone, for the quote to be asked with. */
export const typedAmountIn = (typed: string, decimals: number): bigint | undefined => (typed === '' ? undefined : checkAmount(typed, decimals).value);

/** What each GSUSD costs or brings, in the paired token: "0.9995 USDC per GSUSD". */
function priceFigure(side: RouteSide, amountIn: bigint, amountOut: bigint, pair: MarketToken): string {
	const [gsusd, other] = side === 'buy' ? [amountOut, amountIn] : [amountIn, amountOut];
	const divisor = gsusd * 10n ** BigInt(pair.decimals);
	const tenThousandths = gsusd > 0n ? (other * 10n ** BigInt(GSUSD_DECIMALS + 4) + divisor / 2n) / divisor : 0n;
	return `${(Number(tenThousandths) / 1e4).toFixed(4)} ${pair.symbol} per GSUSD`;
}

/** Rounded DOWN to the cent: a figure called "at least" must never be above the floor itself. */
function leastFigure(amount: bigint, token: MarketToken): string {
	const step = token.decimals > 2 ? 10n ** BigInt(token.decimals - 2) : 1n;
	return tokenFigure(amount < step ? amount : (amount / step) * step, token.decimals, token.symbol);
}

/** Everything the form shows and gates on, from the typed amount, the wallet and the quote. Pure, so every state can be tested. */
export function draftMarketSwap({ side, pair, route, typed, balance, quote, unit }: MarketDraftInput): MarketDraft {
	const { paid, received } = marketTokens(side, pair);
	const amountIn = typedAmountIn(typed, paid.decimals);
	const check = typed === '' ? undefined : checkAmount(typed, paid.decimals, balance);
	const reason = check?.problem ? describeAmountProblem(check.problem, paid.symbol) : undefined;
	const nothing: MarketDraft = { amountIn, reason, problem: undefined, warning: undefined, figures: undefined, ready: false };
	if (amountIn === undefined) return nothing;

	const paying = tokenFigure(amountIn, paid.decimals, paid.symbol);
	if (quote.notEnoughLiquidity) return { ...nothing, problem: GSUSD_MARKET_COPY.cannotFill(paying) };
	if (quote.isError) return { ...nothing, problem: GSUSD_MARKET_COPY.quoteFailed };
	if (quote.amountOut === undefined || quote.minOut === undefined || unit.amountOut === undefined) return nothing;

	// Depth is judged on what the pool itself does; what the user pays and receives has the share taken out.
	const swap: RouteQuote = { amountIn: amountToPool(side, amountIn, route), amountOut: quote.amountOut };
	const price: RouteQuote = { amountIn: unit.amountIn, amountOut: unit.amountOut };
	const cost = formatDeviationBps(swapImpactBps(swap, price));
	const standing = swapStanding(swap, price);
	if (standing === 'refused') return { ...nothing, problem: GSUSD_MARKET_COPY.tooThin(paying, cost) };
	const arrives = side === 'sell' ? netOfSaleFee(quote.amountOut, route) : quote.amountOut;
	const fee = side === 'sell' ? saleFee(quote.amountOut, route) : purchaseFee(amountIn, route);
	// Two different warnings: the size of this swap, and where the pool's price stands whatever the size.
	const warnings = [
		...(offPegBps(side, price, pair.decimals) >= PREMIUM_WARN_BPS ? [GSUSD_MARKET_COPY.offPeg(priceFigure(side, price.amountIn, price.amountOut, pair))] : []),
		...(standing === 'thin' ? [GSUSD_MARKET_COPY.thin(cost)] : []),
	];
	return {
		amountIn,
		reason,
		problem: undefined,
		warning: warnings.length > 0 ? warnings.join(' ') : undefined,
		figures: {
			receives: tokenFigure(arrives, received.decimals, received.symbol),
			least: leastFigure(side === 'sell' ? netOfSaleFee(quote.minOut, route) : quote.minOut, received),
			price: priceFigure(side, amountIn, arrives, pair),
			fee: route.saleFeeRecipient ? tokenFigure(fee, pair.decimals, pair.symbol) : undefined,
			minOut: quote.minOut,
		},
		ready: !reason && balance !== undefined,
	};
}

/** The review of a swap: what leaves the wallet, what arrives and the least that may. */
export function marketSummary(side: RouteSide, pair: MarketToken, typed: string, draft: MarketDraft): PlanSummary {
	const { paid, received } = marketTokens(side, pair);
	const paying = tokenFigure(draft.amountIn ?? 0n, paid.decimals, paid.symbol);
	return {
		noun: side === 'buy' ? 'purchase' : 'sale',
		verb: 'Paying',
		doneVerb: 'Paid',
		warning: draft.warning,
		amount: draft.amountIn === undefined ? '0' : typed,
		unit: paid.symbol,
		lines: [
			{ label: 'You receive about', value: draft.figures?.receives ?? '' },
			{ label: 'At least', value: draft.figures?.least ?? '' },
			...(draft.figures?.fee ? [{ label: 'Protocol fee, included', value: draft.figures.fee }] : []),
		],
		note: 'The swap is refused if it would bring you less than the amount beside "At least", and then nothing is taken.',
		stepLabels: {
			'approve-pay': `Allow Uniswap to take ${paying}`,
			'approve-sell': `Allow Uniswap to take ${paying}`,
			buy: `Swap ${paying} for ${received.symbol} on Uniswap`,
			sell: `Swap ${paying} for ${received.symbol} on Uniswap`,
		},
		done: `The ${received.symbol} is in your wallet.`,
	};
}
