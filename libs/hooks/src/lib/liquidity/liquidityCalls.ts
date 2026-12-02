import { encodeFunctionData, erc20Abi, type Address } from 'viem';
import { LIQUIDITY_PRICE_TOLERANCE_BPS, uniswapPositionManagerAbi } from '@goldstandard/constants';
import type { PlannedCall } from '../payWithUsdc/planCalls';
import { minimumAmounts } from './amounts';
import type { TickRange } from './band';
import { getSqrtRatioAtTick } from './tickMath';

/** The steps of the liquidity plans, as the step list names them. */
export const LIQUIDITY_STEPS = {
	approveGsusd: 'approve-gsusd',
	approvePair: 'approve-pair',
	add: 'add-liquidity',
	remove: 'remove-liquidity',
	collect: 'collect-fees',
} as const;

/** collect takes "everything owed" as the largest uint128. */
export const MAX_UINT128 = (1n << 128n) - 1n;

/** True when GSUSD is the pool's token0: Uniswap orders a pair by address. */
export const gsusdSortsFirst = (gsusd: Address, pairToken: Address): boolean => gsusd.toLowerCase() < pairToken.toLowerCase();

export interface AddLiquidityInput {
	positionManager: Address;
	gsusd: Address;
	pairToken: Address;
	/** Fee tier in hundredths of a bip. */
	poolFee: number;
	range: TickRange;
	/** The pool's square root price the deposit was worked out at. */
	sqrtPriceX96: bigint;
	/** The liquidity the two amounts buy at that price (pairedDeposit). */
	liquidity: bigint;
	/** What the deposit puts in of each token, at most. */
	gsusdAmount: bigint;
	pairAmount: bigint;
	/** What the position manager may already move of each token for this account. */
	gsusdAllowance: bigint;
	pairAllowance: bigint;
	/** Holds the position: the connected account. */
	account: Address;
	/** After this unix time the position manager refuses the deposit. */
	deadline: bigint;
	/** How far the pool price may move first, in basis points of price. */
	priceToleranceBps?: bigint;
}

/**
 * The calls that open a position: an approval of GSUSD and one of the paired token, each
 * only when the position manager cannot yet move enough, then the mint.
 *
 * Each approval is for the amount of this one deposit and not unlimited: the position
 * manager is Uniswap's contract, outside the protocol's own. The mint states the least of
 * each token it accepts: what the deposit's liquidity holds with the pool price moved by the
 * tolerance against that token (minimumAmounts). A price that has moved further since the
 * review makes the mint revert rather than fill there. Nothing is planned unless both
 * amounts are above zero: a deposit of one token only would be a position out of range.
 */
export function addLiquidityCalls(input: AddLiquidityInput): PlannedCall[] {
	const { positionManager, gsusd, pairToken, gsusdAmount, pairAmount, account } = input;
	if (gsusdAmount <= 0n || pairAmount <= 0n) return [];
	const minimum = minimumAmounts(
		input.sqrtPriceX96,
		getSqrtRatioAtTick(input.range.tickLower),
		getSqrtRatioAtTick(input.range.tickUpper),
		input.liquidity,
		input.priceToleranceBps ?? LIQUIDITY_PRICE_TOLERANCE_BPS
	);
	const gsusdFirst = gsusdSortsFirst(gsusd, pairToken);
	const [amount0, amount1] = gsusdFirst ? [gsusdAmount, pairAmount] : [pairAmount, gsusdAmount];
	const approval = (step: string, token: Address, amount: bigint): PlannedCall => ({
		step,
		address: token,
		abi: erc20Abi,
		functionName: 'approve',
		args: [positionManager, amount],
	});
	const mint: PlannedCall = {
		step: LIQUIDITY_STEPS.add,
		address: positionManager,
		abi: uniswapPositionManagerAbi,
		functionName: 'mint',
		args: [
			{
				token0: gsusdFirst ? gsusd : pairToken,
				token1: gsusdFirst ? pairToken : gsusd,
				fee: input.poolFee,
				tickLower: input.range.tickLower,
				tickUpper: input.range.tickUpper,
				amount0Desired: amount0,
				amount1Desired: amount1,
				// Never more than the amount itself: the floor is of what goes in.
				amount0Min: minimum.amount0 < amount0 ? minimum.amount0 : amount0,
				amount1Min: minimum.amount1 < amount1 ? minimum.amount1 : amount1,
				recipient: account,
				deadline: input.deadline,
			},
		],
	};
	return [
		...(input.gsusdAllowance >= gsusdAmount ? [] : [approval(LIQUIDITY_STEPS.approveGsusd, gsusd, gsusdAmount)]),
		...(input.pairAllowance >= pairAmount ? [] : [approval(LIQUIDITY_STEPS.approvePair, pairToken, pairAmount)]),
		mint,
	];
}

export interface RemoveLiquidityInput {
	positionManager: Address;
	tokenId: bigint;
	/** All of the position's liquidity. */
	liquidity: bigint;
	/** The position's own range, whatever it is. */
	range: TickRange;
	/** The pool's square root price the removal was worked out at. */
	sqrtPriceX96: bigint;
	/** Receives both tokens and the fees: the connected account. */
	account: Address;
	deadline: bigint;
	/** How far the pool price may move first, in basis points of price. */
	priceToleranceBps?: bigint;
}

/**
 * The one call that empties a position: the position manager's multicall of decreaseLiquidity
 * for all of the liquidity, with the least of each token it accepts (what the liquidity holds
 * with the pool price moved by the tolerance against that token), then collect for
 * everything owed, which sends the two tokens and the fees to the account. The position's
 * token is not burned. Nothing is planned for a position that holds no liquidity.
 */
export function removeLiquidityCalls(input: RemoveLiquidityInput): PlannedCall[] {
	if (input.liquidity <= 0n) return [];
	const minimum = minimumAmounts(
		input.sqrtPriceX96,
		getSqrtRatioAtTick(input.range.tickLower),
		getSqrtRatioAtTick(input.range.tickUpper),
		input.liquidity,
		input.priceToleranceBps ?? LIQUIDITY_PRICE_TOLERANCE_BPS
	);
	const decrease = encodeFunctionData({
		abi: uniswapPositionManagerAbi,
		functionName: 'decreaseLiquidity',
		args: [
			{
				tokenId: input.tokenId,
				liquidity: input.liquidity,
				amount0Min: minimum.amount0,
				amount1Min: minimum.amount1,
				deadline: input.deadline,
			},
		],
	});
	return [
		{
			step: LIQUIDITY_STEPS.remove,
			address: input.positionManager,
			abi: uniswapPositionManagerAbi,
			functionName: 'multicall',
			args: [[decrease, encodeCollect(input.tokenId, input.account)]],
		},
	];
}

const collectArgs = (tokenId: bigint, account: Address) =>
	[{ tokenId, recipient: account, amount0Max: MAX_UINT128, amount1Max: MAX_UINT128 }] as const;

const encodeCollect = (tokenId: bigint, account: Address): `0x${string}` =>
	encodeFunctionData({ abi: uniswapPositionManagerAbi, functionName: 'collect', args: collectArgs(tokenId, account) });

export interface CollectFeesInput {
	positionManager: Address;
	tokenId: bigint;
	account: Address;
}

/** The one call that sends a position's uncollected fees to the account. The liquidity stays where it is. */
export function collectFeesCalls({ positionManager, tokenId, account }: CollectFeesInput): PlannedCall[] {
	return [
		{
			step: LIQUIDITY_STEPS.collect,
			address: positionManager,
			abi: uniswapPositionManagerAbi,
			functionName: 'collect',
			args: collectArgs(tokenId, account),
		},
	];
}
