import { encodeFunctionData, erc20Abi, type Address } from 'viem';
import { SALE_FEE_BIPS, uniswapSwapRouter02Abi, type UsdcRoute } from '@goldstandard/constants';
import { DISCOUNT_REFUSE_BPS, DISCOUNT_WARN_BPS, saleCalls, type PlannedCall, type SaleStanding } from './planCalls';

/** Which way the swap page trades: the paid token for GSUSD, or GSUSD for the paid token. */
export type RouteSide = 'buy' | 'sell';

const BPS_DENOMINATOR = 10_000n;

const to18 = (amount: bigint, decimals: number): bigint =>
	decimals <= 18 ? amount * 10n ** BigInt(18 - decimals) : amount / 10n ** BigInt(decimals - 18);

/** What the pool pays for one amount. */
export interface RouteQuote {
	amountIn: bigint;
	amountOut: bigint;
}

/** One whole token of the kind paid with: small enough to be filled at the pool's price as it stands. */
export const unitAmountIn = (side: RouteSide, payDecimals: number): bigint => 10n ** BigInt(side === 'buy' ? payDecimals : 18);

/** What the amount would bring at the unit's price, and what it falls short of that, both scaled by the unit. */
function shortfall(swap: RouteQuote, unit: RouteQuote): { full: bigint; short: bigint } {
	const full = unit.amountOut * swap.amountIn;
	const got = swap.amountOut * unit.amountIn;
	return { full, short: full > got ? full - got : 0n };
}

/**
 * What the size of a swap costs it, in basis points: how much less each token paid brings
 * than one token alone would. The pool's fee is in both, so it is not counted. This is about
 * depth only. A pool whose price has moved away from one dollar is a different matter, and
 * trading less does not change it (offPegBps).
 */
export function swapImpactBps(swap: RouteQuote, unit: RouteQuote): bigint {
	const { full, short } = shortfall(swap, unit);
	return full > 0n ? (short * BPS_DENOMINATOR) / full : 0n;
}

/**
 * Whether the pool is deep enough for a swap: a warning when its size costs 1.00% or more,
 * and no swap at all above 2.00%. A quoter answers for an amount the pool cannot fill with
 * what it could fill, so an order past the pool's depth is refused here.
 */
export function swapStanding(swap: RouteQuote, unit: RouteQuote): SaleStanding {
	const { full, short } = shortfall(swap, unit);
	if (short * BPS_DENOMINATOR > DISCOUNT_REFUSE_BPS * full) return 'refused';
	return full > 0n && short * BPS_DENOMINATOR >= DISCOUNT_WARN_BPS * full ? 'thin' : 'fair';
}

/** How far against the user the pool's price stands from one dollar for each GSUSD, in basis points; zero when it is at a dollar or better. */
export function offPegBps(side: RouteSide, unit: RouteQuote, payDecimals: number): bigint {
	const [paid, received] = side === 'buy' ? [to18(unit.amountIn, payDecimals), unit.amountOut] : [unit.amountIn, to18(unit.amountOut, payDecimals)];
	return paid > received && paid > 0n ? ((paid - received) * BPS_DENOMINATOR) / paid : 0n;
}

/**
 * The protocol's share of a purchase made on the swap page: SALE_FEE_BIPS of the paid token,
 * rounded down, taken before the rest is swapped. A sale's share comes out of what the pool
 * pays instead (saleFee), so the protocol is paid in the same token either way. Zero on a
 * route that names no recipient.
 */
export function purchaseFee(amountIn: bigint, route: Pick<UsdcRoute, 'saleFeeRecipient'>): bigint {
	return route.saleFeeRecipient ? (amountIn * SALE_FEE_BIPS) / BPS_DENOMINATOR : 0n;
}

/** What of a typed amount reaches the pool: a purchase less the protocol's share, all of a sale. */
export function amountToPool(side: RouteSide, amountIn: bigint, route: Pick<UsdcRoute, 'saleFeeRecipient'>): bigint {
	return side === 'buy' ? amountIn - purchaseFee(amountIn, route) : amountIn;
}

export interface RouteSwapInput {
	route: UsdcRoute;
	side: RouteSide;
	/** Receives what is bought: the connected account. */
	account: Address;
	/** What is paid, exactly and in all: the paid token when buying, GSUSD when selling. */
	amountIn: bigint;
	/** The least the pool must pay for amountToPool (minSaleOut of its quote), before a sale's share is taken. */
	minOut: bigint;
	/** What the router may already move of the token paid with. */
	allowance: bigint;
	/** After this unix time the router refuses the swap. */
	deadline: bigint;
}

/**
 * The calls of a swap of GSUSD a wallet makes on the swap page: an approval of exactly this
 * amount when the router cannot yet move it, then the swap.
 *
 * On a route with a fee recipient the protocol takes SALE_FEE_BIPS in the paid token, in the
 * same call as the swap. A purchase has the router pull that share from the wallet and pass
 * it on, then swaps the rest; a sale is the loan's own sale (saleCalls). Either all of it
 * happens or none does, and the wallet never pays more than `amountIn`.
 */
export function routeSwapCalls({ route, side, account, amountIn, minOut, allowance, deadline }: RouteSwapInput): PlannedCall[] {
	if (amountIn <= 0n) return [];
	if (side === 'sell') return saleCalls({ route, account, sell: amountIn, minOut, gsusdAllowance: allowance, deadline });
	const fee = purchaseFee(amountIn, route);
	const share =
		fee > 0n && route.saleFeeRecipient
			? [
					encodeFunctionData({ abi: uniswapSwapRouter02Abi, functionName: 'pull', args: [route.payToken, fee] }),
					encodeFunctionData({ abi: uniswapSwapRouter02Abi, functionName: 'sweepToken', args: [route.payToken, fee, route.saleFeeRecipient] }),
				]
			: [];
	const swap = encodeFunctionData({
		abi: uniswapSwapRouter02Abi,
		functionName: 'exactInputSingle',
		args: [
			{
				tokenIn: route.payToken,
				tokenOut: route.gsusd,
				fee: route.poolFee,
				recipient: account,
				amountIn: amountIn - fee,
				amountOutMinimum: minOut,
				sqrtPriceLimitX96: 0n,
			},
		],
	});
	const purchase: PlannedCall = {
		step: 'buy',
		address: route.router.address,
		abi: uniswapSwapRouter02Abi,
		functionName: 'multicall',
		args: [deadline, [...share, swap]],
	};
	if (allowance >= amountIn) return [purchase];
	return [
		{ step: 'approve-pay', address: route.payToken, abi: erc20Abi, functionName: 'approve', args: [route.router.address, amountIn] },
		purchase,
	];
}
