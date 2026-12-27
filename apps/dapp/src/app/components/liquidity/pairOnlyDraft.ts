import { dollarPriceAtSqrtPrice, getSqrtRatioAtTick, pairOnlyTicks, type LiquidityPool, type LiquidityWallet, type TickRange } from '@goldstandard/hooks';
import { checkAmount, describeAmountProblem } from '@goldstandard/utils';
import { isDust } from '../../lib/format';
import { formatDollarPrice, WORDING } from './liquidityWording';

export interface PairOnlyDraft {
	/** What one GSUSD costs in the paired token now, with six decimals. */
	priceE6: bigint;
	/** The band below that price, with its two dollar prices as text. Undefined when none is left. */
	band: { range: TickRange; low: string; high: string } | undefined;
	/** The typed amount in the token's units, once usable. */
	amount: bigint | undefined;
	/** Why the amount cannot be acted on. */
	reason: string | undefined;
	/** Why this wallet cannot add at all, whatever is typed. */
	blocker: string | undefined;
	/** The most the wallet can add, once its balance is known. */
	max: bigint | undefined;
	ready: boolean;
}

export interface PairOnlyDraftInput {
	pool: LiquidityPool;
	wallet: LiquidityWallet;
	connected: boolean;
	typed: string;
}

/** Everything the form for the paired token alone shows and gates on. Pure, so every state can be tested without a wallet. */
export function draftPairOnly({ pool, wallet, connected, typed }: PairOnlyDraftInput): PairOnlyDraft {
	const { tokens, pairSymbol } = pool;
	const range = pairOnlyTicks(tokens, pool.tick, pool.tickSpacing);
	const edges = range && [range.tickLower, range.tickUpper].map((tick) => dollarPriceAtSqrtPrice(getSqrtRatioAtTick(tick), tokens)).sort((a, b) => (a < b ? -1 : 1));
	const band = range && edges ? { range, low: formatDollarPrice(edges[0]), high: formatDollarPrice(edges[1]) } : undefined;

	const { pairBalance: balance, pairAllowance } = wallet;
	const blocker =
		!connected || balance === undefined
			? connected && wallet.isError
				? WORDING.balancesUnread
				: undefined
			: balance === 0n || isDust(balance, tokens.pairDecimals)
				? WORDING.pairMissing(pairSymbol)
				: undefined;

	const check = typed === '' ? undefined : checkAmount(typed, tokens.pairDecimals, balance);
	const reason = check?.problem ? describeAmountProblem(check.problem, pairSymbol) : undefined;
	const amount = check?.value;
	return {
		priceE6: dollarPriceAtSqrtPrice(pool.sqrtPriceX96, tokens),
		band,
		amount,
		reason,
		blocker,
		max: balance,
		ready: connected && !!band && amount !== undefined && !reason && !blocker && balance !== undefined && pairAllowance !== undefined,
	};
}
