import { LIQUIDITY_PRICE_TOLERANCE_BPS } from '@goldstandard/constants';
import {
	bandTicks,
	dollarPriceAtSqrtPrice,
	getSqrtRatioAtTick,
	maxDepositAmount,
	minimumAmounts,
	pairedDeposit,
	type LiquidityPool,
	type LiquidityWallet,
	type TickRange,
} from '@goldstandard/hooks';
import { checkAmount, describeAmountProblem } from '@goldstandard/utils';
import { isDust, toInputAmount } from '../../lib/format';
import { tokenFigure, WORDING } from './liquidityWording';

/** Which of the two fields the user typed in; the other one is computed from it. */
export type DraftSide = 'gsusd' | 'pair';

export interface DraftAmounts {
	gsusd: bigint;
	pair: bigint;
}

export interface LiquidityDraft {
	range: TickRange;
	/** What one GSUSD costs in the paired token now, with six decimals. */
	priceE6: bigint;
	/** False when the pool price is at or outside an edge of the band: nothing can be added. */
	inBand: boolean;
	/** The text of the computed field, or an empty string while there is nothing to compute from. */
	otherText: string;
	/** What the deposit puts in, at most, once it can be computed; set even when the wallet cannot cover it. */
	deposit: DraftAmounts | undefined;
	/** The least of each token the deposit accepts: what its liquidity holds with the price moved by the tolerance. */
	minimum: DraftAmounts | undefined;
	/** The liquidity the deposit buys at the pool's price. */
	liquidity: bigint | undefined;
	/** Why the amounts cannot be acted on, and which field it is said under. */
	reason: { field: DraftSide; text: string } | undefined;
	/** Why this wallet cannot add at all, whatever is typed. */
	blocker: string | undefined;
	/** The most each field can take, where both balances are known. */
	max: { gsusd: bigint | undefined; pair: bigint | undefined };
	/** True when the deposit is computed, both balances cover it and both allowances are known. */
	ready: boolean;
}

export interface DraftInput {
	pool: LiquidityPool;
	wallet: LiquidityWallet;
	connected: boolean;
	side: DraftSide;
	typed: string;
}

const GSUSD_DECIMALS_SHOWN = 6;

/**
 * Everything the form shows and gates on, from the pool, the wallet and one typed amount.
 * Pure, so every state of the form can be tested without a wallet.
 */
export function draftLiquidity({ pool, wallet, connected, side, typed }: DraftInput): LiquidityDraft {
	const { tokens } = pool;
	const range = bandTicks(tokens, pool.tickSpacing);
	const sqrtLower = getSqrtRatioAtTick(range.tickLower);
	const sqrtUpper = getSqrtRatioAtTick(range.tickUpper);
	const bounds = { sqrtPrice: pool.sqrtPriceX96, sqrtLower, sqrtUpper };
	const inBand = pool.sqrtPriceX96 > sqrtLower && pool.sqrtPriceX96 < sqrtUpper;
	const priceE6 = dollarPriceAtSqrtPrice(pool.sqrtPriceX96, tokens);
	const gsusdIndex: 0 | 1 = tokens.gsusdIsToken0 ? 0 : 1;
	const pairIndex: 0 | 1 = tokens.gsusdIsToken0 ? 1 : 0;
	const { gsusdBalance, pairBalance } = wallet;
	const balancesKnown = gsusdBalance !== undefined && pairBalance !== undefined;

	// A remainder too small to add counts as holding none: a deposit could not use it.
	const none = (balance: bigint, decimals: number) => balance === 0n || isDust(balance, decimals);
	const missing = balancesKnown
		? [...(none(gsusdBalance, tokens.gsusdDecimals) ? ['GSUSD'] : []), ...(none(pairBalance, tokens.pairDecimals) ? [pool.pairSymbol] : [])]
		: [];
	const blocker = !connected
		? undefined
		: wallet.isError || !balancesKnown
			? wallet.isError
				? WORDING.balancesUnread
				: undefined
			: missing.length > 0
				? WORDING.missingToken(missing, pool.pairSymbol)
				: undefined;

	const max =
		inBand && balancesKnown
			? {
					gsusd: maxDepositAmount({ ...bounds, side: gsusdIndex, balance: gsusdBalance, otherBalance: pairBalance }),
					pair: maxDepositAmount({ ...bounds, side: pairIndex, balance: pairBalance, otherBalance: gsusdBalance }),
				}
			: { gsusd: undefined, pair: undefined };

	const base = { range, priceE6, inBand, blocker, max };
	const nothing = { ...base, otherText: '', deposit: undefined, minimum: undefined, liquidity: undefined, reason: undefined, ready: false };
	if (!inBand || typed === '') return nothing;

	const typedDecimals = side === 'gsusd' ? tokens.gsusdDecimals : tokens.pairDecimals;
	const typedSymbol = side === 'gsusd' ? 'GSUSD' : pool.pairSymbol;
	const check = checkAmount(typed, typedDecimals);
	if (check.value === undefined) {
		return { ...nothing, reason: check.problem ? { field: side, text: describeAmountProblem(check.problem, typedSymbol) } : undefined };
	}
	const paired = pairedDeposit({ ...bounds, side: side === 'gsusd' ? gsusdIndex : pairIndex, amount: check.value });
	if (!paired) return { ...nothing, reason: { field: side, text: WORDING.tooSmall } };

	const deposit: DraftAmounts = tokens.gsusdIsToken0 ? { gsusd: paired.amount0, pair: paired.amount1 } : { gsusd: paired.amount1, pair: paired.amount0 };
	const floor = minimumAmounts(pool.sqrtPriceX96, sqrtLower, sqrtUpper, paired.liquidity, LIQUIDITY_PRICE_TOLERANCE_BPS);
	const minimum: DraftAmounts = tokens.gsusdIsToken0 ? { gsusd: floor.amount0, pair: floor.amount1 } : { gsusd: floor.amount1, pair: floor.amount0 };
	const other: DraftSide = side === 'gsusd' ? 'pair' : 'gsusd';
	const otherText =
		other === 'gsusd' ? toInputAmount(deposit.gsusd, tokens.gsusdDecimals, GSUSD_DECIMALS_SHOWN) : toInputAmount(deposit.pair, tokens.pairDecimals, tokens.pairDecimals);

	const overTyped = balancesKnown && (side === 'gsusd' ? deposit.gsusd > gsusdBalance : deposit.pair > pairBalance);
	const overOther = balancesKnown && (other === 'gsusd' ? deposit.gsusd > gsusdBalance : deposit.pair > pairBalance);
	const reason = overTyped
		? { field: side, text: describeAmountProblem('over-balance', typedSymbol) }
		: overOther
			? {
					field: other,
					text:
						other === 'gsusd'
							? WORDING.otherShort(tokenFigure(deposit.gsusd, tokens.gsusdDecimals, 'GSUSD'), tokenFigure(gsusdBalance, tokens.gsusdDecimals, 'GSUSD'))
							: WORDING.otherShort(tokenFigure(deposit.pair, tokens.pairDecimals, pool.pairSymbol), tokenFigure(pairBalance, tokens.pairDecimals, pool.pairSymbol)),
				}
			: undefined;

	const allowancesKnown = wallet.gsusdAllowance !== undefined && wallet.pairAllowance !== undefined;
	return {
		...base,
		otherText,
		deposit,
		minimum,
		liquidity: paired.liquidity,
		reason,
		ready: connected && balancesKnown && allowancesKnown && !reason && !blocker,
	};
}
