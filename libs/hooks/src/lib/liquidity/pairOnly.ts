import { erc20Abi, type Address } from 'viem';
import { LIQUIDITY_WAITING_LOWEST, uniswapPositionManagerAbi, type PriceFraction } from '@goldstandard/constants';
import type { PlannedCall } from '../payWithUsdc/planCalls';
import { amount0ForLiquidity, amount1ForLiquidity, liquidityForAmount0, liquidityForAmount1 } from './amounts';
import { bandTicks, DEFAULT_BAND, rawRatioForDollarPrice, type PoolTokens, type PriceBand, type TickRange } from './band';
import { gsusdSortsFirst, LIQUIDITY_STEPS } from './liquidityCalls';
import { ceilTickForRatio, ceilToSpacing, floorTickForRatio, floorToSpacing, getSqrtRatioAtTick } from './tickMath';

/**
 * Liquidity of the paired token alone. A Uniswap v3 position whose whole range lies on the
 * far side of the pool price holds one token only, so a wallet with USDC and no GSUSD can
 * stand ready to buy GSUSD under today's price: the side of the pool a borrower who takes
 * USDC draws on.
 */

/**
 * The room left between the pool price and the range, in ticks of 0.01%. A price that
 * reaches the range before the deposit lands makes it ask for GSUSD the wallet is not adding,
 * and the deposit is refused; a range set right against the price would be refused by the
 * smallest trade.
 */
export const PAIR_ONLY_GAP_TICKS = 2;

/**
 * The part of the price band that lies below the dollar price GSUSD trades at now, in the
 * pool's ticks. Undefined when nothing of the band is left below the price.
 */
export function pairOnlyTicks(tokens: PoolTokens, tick: number, tickSpacing: number, band: PriceBand = DEFAULT_BAND): TickRange | undefined {
	const whole = bandTicks(tokens, tickSpacing, band);
	// With GSUSD as token1 the pool's price runs the other way round: cheaper GSUSD is a higher tick.
	const range: TickRange = tokens.gsusdIsToken0
		? { tickLower: whole.tickLower, tickUpper: Math.min(whole.tickUpper, floorToSpacing(tick - PAIR_ONLY_GAP_TICKS, tickSpacing)) }
		: { tickLower: Math.max(whole.tickLower, ceilToSpacing(tick + 1 + PAIR_ONLY_GAP_TICKS, tickSpacing)), tickUpper: whole.tickUpper };
	return range.tickLower < range.tickUpper ? range : undefined;
}

/**
 * True when a position holds the paired token alone below the price GSUSD trades at, and none
 * of its range lies under the lowest price that counts: what the points program scores as
 * waiting liquidity (libs/trpc/src/lib/ledger/liquidity.ts, isWaiting).
 */
export function isWaitingBelow(tokens: PoolTokens, tick: number, range: TickRange, lowest: PriceFraction = LIQUIDITY_WAITING_LOWEST): boolean {
	const ratio = rawRatioForDollarPrice(lowest, tokens);
	return tokens.gsusdIsToken0
		? tick >= range.tickUpper && range.tickLower >= ceilTickForRatio(ratio)
		: tick < range.tickLower && range.tickUpper <= floorTickForRatio(ratio);
}

export interface AddPairOnlyInput {
	positionManager: Address;
	gsusd: Address;
	pairToken: Address;
	/** Fee tier in hundredths of a bip. */
	poolFee: number;
	/** The range below the price (pairOnlyTicks). */
	range: TickRange;
	/** What the deposit puts in of the paired token, at most. */
	pairAmount: bigint;
	/** What the position manager may already move of it for this account. */
	pairAllowance: bigint;
	/** Holds the position: the connected account. */
	account: Address;
	/** After this unix time the position manager refuses the deposit. */
	deadline: bigint;
}

/**
 * The calls that open a position of the paired token alone: an approval of this amount when
 * the position manager cannot yet move it, then the mint with no GSUSD in it.
 *
 * The least it accepts is what the amount's own liquidity takes, to the unit. The share of
 * each token cannot drift while the price stays out of the range, and a price that has moved
 * into it makes the pool refuse the mint, so there is nothing to tolerate. Nothing is planned
 * for an amount too small to buy any liquidity.
 */
export function addPairOnlyCalls(input: AddPairOnlyInput): PlannedCall[] {
	const { positionManager, gsusd, pairToken, range, pairAmount, account } = input;
	if (pairAmount <= 0n) return [];
	const lower = getSqrtRatioAtTick(range.tickLower);
	const upper = getSqrtRatioAtTick(range.tickUpper);
	const gsusdFirst = gsusdSortsFirst(gsusd, pairToken);
	const liquidity = gsusdFirst ? liquidityForAmount1(lower, upper, pairAmount) : liquidityForAmount0(lower, upper, pairAmount);
	if (liquidity <= 0n) return [];
	const least = gsusdFirst ? amount1ForLiquidity(lower, upper, liquidity) : amount0ForLiquidity(lower, upper, liquidity);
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
				tickLower: range.tickLower,
				tickUpper: range.tickUpper,
				amount0Desired: gsusdFirst ? 0n : pairAmount,
				amount1Desired: gsusdFirst ? pairAmount : 0n,
				amount0Min: gsusdFirst ? 0n : least,
				amount1Min: gsusdFirst ? least : 0n,
				recipient: account,
				deadline: input.deadline,
			},
		],
	};
	if (input.pairAllowance >= pairAmount) return [mint];
	return [
		{ step: LIQUIDITY_STEPS.approvePair, address: pairToken, abi: erc20Abi, functionName: 'approve', args: [positionManager, pairAmount] },
		mint,
	];
}
