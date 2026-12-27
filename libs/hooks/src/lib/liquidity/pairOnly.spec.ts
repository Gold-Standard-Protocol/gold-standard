import { decodeFunctionData, type Address } from 'viem';
import { uniswapPositionManagerAbi } from '@goldstandard/constants';
import { encodePlannedCall, type PlannedCall } from '../payWithUsdc/planCalls';
import { amountsForLiquidity, liquidityForAmount0, liquidityForAmount1 } from './amounts';
import { dollarPriceAtSqrtPrice, type PoolTokens } from './band';
import { addPairOnlyCalls, isWaitingBelow, pairOnlyTicks } from './pairOnly';
import { getSqrtRatioAtTick } from './tickMath';

const MANAGER: Address = '0xC36442b4a4522E871399CD717aBDD847Ab11FE88';
const USDC: Address = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const GSUSD_LOW: Address = '0x24C3597eF975bdB565fd146f61438Ef14e15601D';
const GSUSD_HIGH: Address = '0xf0000000000000000000000000000000000000f1';
const ACCOUNT: Address = '0x00000000000000000000000000000000000000B1';
const FIRST: PoolTokens = { gsusdIsToken0: true, gsusdDecimals: 18, pairDecimals: 6 };
const SECOND: PoolTokens = { ...FIRST, gsusdIsToken0: false };
const USDC_1 = 10n ** 6n;

const add = {
	positionManager: MANAGER,
	gsusd: GSUSD_LOW,
	pairToken: USDC,
	poolFee: 500,
	range: { tickLower: -276380, tickUpper: -276330 },
	pairAmount: 15_000n * USDC_1,
	pairAllowance: 0n,
	account: ACCOUNT,
	deadline: 1_800_000_000n,
};
const mintParams = (call: PlannedCall) => {
	const decoded = decodeFunctionData({ abi: uniswapPositionManagerAbi, data: encodePlannedCall(call) });
	if (decoded.functionName !== 'mint') throw new Error(`Expected mint, decoded ${decoded.functionName}.`);
	return decoded.args[0];
};

describe('pairOnlyTicks', () => {
	it('is the band below the price of the mainnet pool, $0.9944 to $0.9994', () => {
		const range = pairOnlyTicks(FIRST, -276325, 10);
		expect(range).toEqual({ tickLower: -276380, tickUpper: -276330 });
		if (!range) throw new Error('expected a range');
		expect(dollarPriceAtSqrtPrice(getSqrtRatioAtTick(range.tickLower), FIRST)).toBe(994_419n);
		expect(dollarPriceAtSqrtPrice(getSqrtRatioAtTick(range.tickUpper), FIRST)).toBe(999_403n);
	});

	it('mirrors to the other side of the price when GSUSD is token1', () => {
		expect(pairOnlyTicks(SECOND, 276324, 10)).toEqual({ tickLower: 276330, tickUpper: 276380 });
	});

	it.each([-276331, -276330, -276329, -276325])('holds the paired token alone at tick %i, with room before the price reaches it', (tick) => {
		const range = pairOnlyTicks(FIRST, tick, 10);
		if (!range) throw new Error('expected a range');
		expect(tick - range.tickUpper).toBeGreaterThanOrEqual(2);
		const held = amountsForLiquidity(getSqrtRatioAtTick(tick), getSqrtRatioAtTick(range.tickLower), getSqrtRatioAtTick(range.tickUpper), 10n ** 15n);
		expect(held.amount0).toBe(0n);
		expect(held.amount1).toBeGreaterThan(0n);
	});

	it.each([276324, 276329, 276330, 276331])('does the same at tick %i with GSUSD as token1', (tick) => {
		const range = pairOnlyTicks(SECOND, tick, 10);
		if (!range) throw new Error('expected a range');
		expect(range.tickLower - (tick + 1)).toBeGreaterThanOrEqual(2);
		const held = amountsForLiquidity(getSqrtRatioAtTick(tick), getSqrtRatioAtTick(range.tickLower), getSqrtRatioAtTick(range.tickUpper), 10n ** 15n);
		expect(held.amount1).toBe(0n);
		expect(held.amount0).toBeGreaterThan(0n);
	});

	it('stops at the top of the band when GSUSD is dear', () => {
		expect(pairOnlyTicks(FIRST, -276200, 10)).toEqual({ tickLower: -276380, tickUpper: -276270 });
		expect(pairOnlyTicks(SECOND, 276200, 10)).toEqual({ tickLower: 276270, tickUpper: 276380 });
	});

	it('is nothing once GSUSD trades at or under the bottom of the band', () => {
		expect(pairOnlyTicks(FIRST, -276379, 10)).toBeUndefined();
		expect(pairOnlyTicks(FIRST, -276500, 10)).toBeUndefined();
		expect(pairOnlyTicks(SECOND, 276379, 10)).toBeUndefined();
	});
});

describe('isWaitingBelow', () => {
	it.each([-276325, -276329, -276331, -276200])('is true of every position the page opens, here at tick %i', (tick) => {
		const range = pairOnlyTicks(FIRST, tick, 10);
		if (!range) throw new Error('expected a range');
		expect(isWaitingBelow(FIRST, tick, range)).toBe(true);
	});

	it('mirrors to the other token order', () => {
		expect(isWaitingBelow(SECOND, 276324, { tickLower: 276330, tickUpper: 276380 })).toBe(true);
		expect(isWaitingBelow(SECOND, 276330, { tickLower: 276330, tickUpper: 276380 })).toBe(false);
		expect(isWaitingBelow(SECOND, 276324, { tickLower: 276330, tickUpper: 276390 })).toBe(false);
	});

	it('is false in range, below the range, above the price and under the lowest price that counts', () => {
		expect(isWaitingBelow(FIRST, -276331, { tickLower: -276380, tickUpper: -276330 })).toBe(false);
		expect(isWaitingBelow(FIRST, -276390, { tickLower: -276380, tickUpper: -276330 })).toBe(false);
		expect(isWaitingBelow(FIRST, -276325, { tickLower: -276310, tickUpper: -276270 })).toBe(false);
		expect(isWaitingBelow(FIRST, -276325, { tickLower: -276390, tickUpper: -276330 })).toBe(false);
	});
});

describe('addPairOnlyCalls', () => {
	it('approves the amount exactly, then mints with no GSUSD in it', () => {
		const calls = addPairOnlyCalls(add);
		expect(calls.map((call) => call.step)).toEqual(['approve-pair', 'add-liquidity']);
		expect(calls[0]).toMatchObject({ address: USDC, functionName: 'approve', args: [MANAGER, 15_000n * USDC_1] });
		const params = mintParams(calls[1]);
		expect(params).toMatchObject({
			token0: GSUSD_LOW,
			token1: USDC,
			fee: 500,
			tickLower: -276380,
			tickUpper: -276330,
			amount0Desired: 0n,
			amount1Desired: 15_000n * USDC_1,
			amount0Min: 0n,
			recipient: ACCOUNT,
			deadline: 1_800_000_000n,
		});
		// The floor is the amount less the rounding of the liquidity it buys, never more than it.
		expect(params.amount1Min).toBeLessThanOrEqual(params.amount1Desired);
		expect(params.amount1Desired - params.amount1Min).toBeLessThanOrEqual(1n);
	});

	it('puts the paired token in as token0 when GSUSD sorts after it', () => {
		const params = mintParams(addPairOnlyCalls({ ...add, gsusd: GSUSD_HIGH, range: { tickLower: 276330, tickUpper: 276380 } })[1]);
		expect(params).toMatchObject({ token0: USDC, token1: GSUSD_HIGH, amount0Desired: 15_000n * USDC_1, amount1Desired: 0n, amount1Min: 0n });
		expect(params.amount0Min).toBeLessThanOrEqual(params.amount0Desired);
		expect(params.amount0Desired - params.amount0Min).toBeLessThanOrEqual(1n);
	});

	it('leaves the approval out when enough is already allowed', () => {
		expect(addPairOnlyCalls({ ...add, pairAllowance: 15_000n * USDC_1 }).map((call) => call.step)).toEqual(['add-liquidity']);
	});

	it('plans nothing for no amount, and buys liquidity with the smallest unit', () => {
		expect(addPairOnlyCalls({ ...add, pairAmount: 0n })).toEqual([]);
		const [lower, upper] = [getSqrtRatioAtTick(-276380), getSqrtRatioAtTick(-276330)];
		expect(liquidityForAmount1(lower, upper, 1n)).toBeGreaterThan(0n);
		expect(liquidityForAmount0(getSqrtRatioAtTick(276330), getSqrtRatioAtTick(276380), 1n)).toBeGreaterThan(0n);
	});
});
