import { encodeFunctionData, erc20Abi, type Abi, type Address } from 'viem';
import { SALE_FEE_BIPS, goldVaultAbi, uniswapSwapRouter02Abi, type UsdcRoute } from '@goldstandard/constants';

const BPS_DENOMINATOR = 10_000n;

/**
 * How far above its quote a purchase of GSUSD may cost before the router refuses it
 * (50 = 0.50%). The pool pairs two dollar tokens at a 0.05% fee, so a move past this between
 * the quote and the block is the pool being pushed, not ordinary drift.
 */
export const PAY_TOLERANCE_BPS = 50n;

/**
 * The most a purchase may spend: the quoted cost plus the tolerance, rounded UP so the
 * ceiling is never a unit short of the quote it was built from. The router takes only what
 * the pool charges when the swap lands; the rest never leaves the wallet.
 */
export function maxPayIn(quotedIn: bigint, toleranceBps: bigint = PAY_TOLERANCE_BPS): bigint {
	return (quotedIn * (BPS_DENOMINATOR + toleranceBps) + BPS_DENOMINATOR - 1n) / BPS_DENOMINATOR;
}

/** What still has to be bought when the wallet already holds some of the GSUSD an action needs. */
export function gsusdToBuy(needed: bigint, held: bigint): bigint {
	return needed > held ? needed - held : 0n;
}

/** From this premium on (100 = 1.00%), the page says what the purchase costs above one dollar per GSUSD. */
export const PREMIUM_WARN_BPS = 100n;

/**
 * How much more than one unit of the paid token each GSUSD costs, in basis points; zero when
 * it costs a dollar or less. The pool's fee is 5 of these. Anything near the warning line is
 * the purchase moving the pool's price: the market is thin for an amount that size.
 */
export function purchasePremiumBps(cost: bigint, payDecimals: number, gsusdOut: bigint): bigint {
	if (gsusdOut <= 0n) return 0n;
	const cost18 = payDecimals <= 18 ? cost * 10n ** BigInt(18 - payDecimals) : cost / 10n ** BigInt(payDecimals - 18);
	return cost18 > gsusdOut ? ((cost18 - gsusdOut) * BPS_DENOMINATOR) / gsusdOut : 0n;
}

/**
 * The least a sale of GSUSD may bring in: the quoted proceeds less the tolerance, rounded
 * DOWN so the floor is never a unit above what the tolerance allows. The same tolerance as a
 * purchase, for the same reason. The router pays whatever the pool gives when the swap lands
 * and refuses the sale when that is under this.
 */
export function minSaleOut(quotedOut: bigint, toleranceBps: bigint = PAY_TOLERANCE_BPS): bigint {
	return (quotedOut * (BPS_DENOMINATOR - toleranceBps)) / BPS_DENOMINATOR;
}

/**
 * The protocol's share of what a sale brings in, as the router computes it
 * (amount * SALE_FEE_BIPS / 10000, rounded down); nothing on a route with no fee recipient.
 */
export function saleFee(proceeds: bigint, route: Pick<UsdcRoute, 'saleFeeRecipient'>): bigint {
	return route.saleFeeRecipient ? (proceeds * SALE_FEE_BIPS) / BPS_DENOMINATOR : 0n;
}

/** What reaches the seller of what the pool pays: the proceeds less the protocol's share. */
export function netOfSaleFee(proceeds: bigint, route: Pick<UsdcRoute, 'saleFeeRecipient'>): bigint {
	return proceeds - saleFee(proceeds, route);
}

/** From this discount on (100 = 1.00%), the page says what the sale gives up against one dollar per GSUSD. */
export const DISCOUNT_WARN_BPS = 100n;

/**
 * Above this discount (200 = 2.00%) no sale is offered at all. A pool that pays this much
 * under a dollar for the amount is too thin for it, and the borrower does better keeping the
 * GSUSD and selling it in parts.
 */
export const DISCOUNT_REFUSE_BPS = 200n;

const to18 = (amount: bigint, decimals: number): bigint =>
	decimals <= 18 ? amount * 10n ** BigInt(18 - decimals) : amount / 10n ** BigInt(decimals - 18);

/**
 * How much less than one unit of the paid token each GSUSD sold brings in, in basis points,
 * rounded down; zero when it brings a dollar or more. The pool's fee is 5 of these.
 */
export function saleDiscountBps(proceeds: bigint, payDecimals: number, gsusdIn: bigint): bigint {
	if (gsusdIn <= 0n) return 0n;
	const proceeds18 = to18(proceeds, payDecimals);
	return proceeds18 < gsusdIn ? ((gsusdIn - proceeds18) * BPS_DENOMINATOR) / gsusdIn : 0n;
}

/**
 * What the sale gives up against one unit of the paid token per GSUSD, in GSUSD's 18
 * decimals; zero when it brings a dollar or more.
 */
export function saleShortfall(proceeds: bigint, payDecimals: number, gsusdIn: bigint): bigint {
	const proceeds18 = to18(proceeds, payDecimals);
	return proceeds18 < gsusdIn ? gsusdIn - proceeds18 : 0n;
}

/**
 * Where a quoted sale stands against the two lines. `fair`: offered as it is. `thin`: offered
 * with a warning, from DISCOUNT_WARN_BPS. `refused`: not offered, above DISCOUNT_REFUSE_BPS.
 *
 * The lines are compared exactly and not through the rounded basis points: a discount of
 * 2.004% is above 2.00% although it rounds down to 200.
 */
export type SaleStanding = 'fair' | 'thin' | 'refused';

export function saleStanding(proceeds: bigint, payDecimals: number, gsusdIn: bigint): SaleStanding {
	if (gsusdIn <= 0n) return 'fair';
	const lost = saleShortfall(proceeds, payDecimals, gsusdIn) * BPS_DENOMINATOR;
	if (lost > DISCOUNT_REFUSE_BPS * gsusdIn) return 'refused';
	return lost >= DISCOUNT_WARN_BPS * gsusdIn ? 'thin' : 'fair';
}

/**
 * What one call of a plan does, for the step list and its wording. The runner takes any
 * name; a purchase of GSUSD is 'approve-pay' then 'buy', a sale 'approve-sell' then 'sell'.
 */
export type PlanStep = string;

/** One contract call of a plan, kept unencoded so a refusal can be decoded against its ABI. */
export interface PlannedCall {
	step: PlanStep;
	address: Address;
	abi: Abi;
	functionName: string;
	args: readonly unknown[];
}

/** The calldata a wallet signs for a planned call. */
export function encodePlannedCall(call: PlannedCall): `0x${string}` {
	return encodeFunctionData({ abi: call.abi, functionName: call.functionName, args: call.args });
}

/**
 * A plan as one string, for query keys and for telling whether two plans are the same calls.
 * Bigints cannot go into a query key as they are.
 */
export function planSignature(calls: readonly PlannedCall[]): string {
	return calls.map((call) => `${call.address}:${encodePlannedCall(call)}`).join('|');
}

export interface PurchaseInput {
	route: UsdcRoute;
	/** Receives the GSUSD: the connected account. */
	account: Address;
	/** GSUSD to buy, exactly. Zero buys nothing and adds no call. */
	buy: bigint;
	/** The most of the paid token the purchase may take (maxPayIn). */
	maxPay: bigint;
	/** The paid token the router may already move for this account. */
	payAllowance: bigint;
	/** After this unix time the router refuses the purchase. */
	deadline: bigint;
}

/**
 * The calls that buy an exact amount of GSUSD: an approval of the paid token when the router
 * cannot yet move enough, then the purchase itself.
 *
 * The purchase is exactOutputSingle, so the amount received is the amount asked
 * for, to the wei, and the price moving only changes what is spent, up to `maxPay`. The
 * approval is for `maxPay` and not unlimited: the router is Uniswap's contract, outside the
 * protocol's own, the same rule the market swap follows.
 */
export function purchaseCalls({ route, account, buy, maxPay, payAllowance, deadline }: PurchaseInput): PlannedCall[] {
	if (buy <= 0n) return [];
	const swap = encodeFunctionData({
		abi: uniswapSwapRouter02Abi,
		functionName: 'exactOutputSingle',
		args: [
			{
				tokenIn: route.payToken,
				tokenOut: route.gsusd,
				fee: route.poolFee,
				recipient: account,
				amountOut: buy,
				amountInMaximum: maxPay,
				sqrtPriceLimitX96: 0n,
			},
		],
	});
	const purchase: PlannedCall = {
		step: 'buy',
		address: route.router.address,
		abi: uniswapSwapRouter02Abi,
		functionName: 'multicall',
		args: [deadline, [swap]],
	};
	if (payAllowance >= maxPay) return [purchase];
	return [
		{ step: 'approve-pay', address: route.payToken, abi: erc20Abi, functionName: 'approve', args: [route.router.address, maxPay] },
		purchase,
	];
}

export interface SaleInput {
	route: UsdcRoute;
	/** Receives the paid token: the connected account. */
	account: Address;
	/** GSUSD to sell, exactly. Zero sells nothing and adds no call. */
	sell: bigint;
	/**
	 * The least of the paid token the pool must pay (minSaleOut of the pool's quote), before the
	 * protocol's share is taken. The seller's own floor is netOfSaleFee of this.
	 */
	minOut: bigint;
	/** The GSUSD the router may already move for this account. */
	gsusdAllowance: bigint;
	/** After this unix time the router refuses the sale. */
	deadline: bigint;
}

/**
 * The calls that sell an exact amount of GSUSD for the paid token: an approval of GSUSD when
 * the router cannot yet move enough, then the sale itself.
 *
 * The sale is exactInputSingle, so the amount sold is the amount asked for, to the wei, and
 * the price moving only changes what is received, down to `minOut`. The approval is for
 * `sell` and not unlimited, the same rule the purchase follows.
 *
 * On a route with a fee recipient the pool pays the router, and the router's own
 * sweepTokenWithFee hands SALE_FEE_BIPS of it to the recipient and the rest to the seller, in
 * the same call: the paid token never rests anywhere between the pool and the two of them, and
 * the call reverts whole if the pool paid less than `minOut`.
 */
export function saleCalls({ route, account, sell, minOut, gsusdAllowance, deadline }: SaleInput): PlannedCall[] {
	if (sell <= 0n) return [];
	const feeRecipient = route.saleFeeRecipient;
	const swap = encodeFunctionData({
		abi: uniswapSwapRouter02Abi,
		functionName: 'exactInputSingle',
		args: [
			{
				tokenIn: route.gsusd,
				tokenOut: route.payToken,
				fee: route.poolFee,
				recipient: feeRecipient ? route.router.address : account,
				amountIn: sell,
				amountOutMinimum: minOut,
				sqrtPriceLimitX96: 0n,
			},
		],
	});
	const steps = feeRecipient
		? [
				swap,
				encodeFunctionData({
					abi: uniswapSwapRouter02Abi,
					functionName: 'sweepTokenWithFee',
					args: [route.payToken, minOut, account, SALE_FEE_BIPS, feeRecipient],
				}),
			]
		: [swap];
	const sale: PlannedCall = {
		step: 'sell',
		address: route.router.address,
		abi: uniswapSwapRouter02Abi,
		functionName: 'multicall',
		args: [deadline, steps],
	};
	if (gsusdAllowance >= sell) return [sale];
	return [{ step: 'approve-sell', address: route.gsusd, abi: erc20Abi, functionName: 'approve', args: [route.router.address, sell] }, sale];
}

export interface DepositAndMintInput {
	/** GoldVault: it takes the collateral and mints the GSUSD. */
	vault: Address;
	collateralToken: Address;
	/** Collateral to deposit, in the token's own units (PAXG 18 decimals, XAUT 6). */
	deposit: bigint;
	/** GSUSD to mint against it, 18 decimals. */
	mint: bigint;
	/** The collateral the vault may already move for this account. */
	allowance: bigint;
}

/**
 * The calls that open or enlarge a loan in one piece of work: an approval of the collateral
 * when the vault cannot yet move enough of it, the deposit, then the mint against it.
 *
 * The approval is for the deposit exactly, never unlimited, as the separate deposit form
 * asks for. Both amounts are needed: a deposit alone or a mint alone is the separate
 * form's work, and this plans nothing for either.
 */
export function depositAndMintCalls({ vault, collateralToken, deposit, mint, allowance }: DepositAndMintInput): PlannedCall[] {
	if (deposit <= 0n || mint <= 0n) return [];
	const calls: PlannedCall[] = [
		{ step: 'deposit', address: vault, abi: goldVaultAbi, functionName: 'deposit', args: [collateralToken, deposit] },
		{ step: 'mint', address: vault, abi: goldVaultAbi, functionName: 'mint', args: [mint] },
	];
	if (allowance >= deposit) return calls;
	return [{ step: 'approve-collateral', address: collateralToken, abi: erc20Abi, functionName: 'approve', args: [vault, deposit] }, ...calls];
}
