import { encodeFunctionData, erc20Abi, type Abi, type Address } from 'viem';
import { goldVaultAbi, uniswapSwapRouter02Abi, type UsdcRoute } from '@goldstandard/constants';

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
 * What one call of a plan does, for the step list and its wording. The runner takes any
 * name; a purchase of GSUSD is 'approve-pay' then 'buy'.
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
