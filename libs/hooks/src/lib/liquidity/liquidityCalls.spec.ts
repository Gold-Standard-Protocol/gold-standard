import { decodeFunctionData, erc20Abi, type Address } from 'viem';
import { uniswapPositionManagerAbi } from '@goldstandard/constants';
import { encodePlannedCall, type PlannedCall } from '../payWithUsdc/planCalls';
import { amountsForLiquidity, minimumAmounts, pairedDeposit } from './amounts';
import { addLiquidityCalls, collectFeesCalls, gsusdSortsFirst, MAX_UINT128, removeLiquidityCalls } from './liquidityCalls';
import { getSqrtRatioAtTick } from './tickMath';

const MANAGER: Address = '0xC36442b4a4522E871399CD717aBDD847Ab11FE88';
const USDC: Address = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
/** Sorts before USDC, as mainnet GSUSD does. */
const GSUSD_LOW: Address = '0x24C3597eF975bdB565fd146f61438Ef14e15601D';
/** Sorts after USDC, as GSUSD may on a local chain. */
const GSUSD_HIGH: Address = '0xf0000000000000000000000000000000000000f1';
const ACCOUNT: Address = '0x00000000000000000000000000000000000000B1';
const DEADLINE = 1_800_000_000n;
const E18 = 10n ** 18n;
const USDC_1 = 10n ** 6n;

// The mainnet pool at one dollar, and the deposit 1,000 GSUSD pairs to there.
const RANGE = { tickLower: -276380, tickUpper: -276270 };
const SQRT_PAR = (1n << 96n) / 10n ** 6n;
const SQRT_LOWER = getSqrtRatioAtTick(RANGE.tickLower);
const SQRT_UPPER = getSqrtRatioAtTick(RANGE.tickUpper);
const paired = pairedDeposit({ sqrtPrice: SQRT_PAR, sqrtLower: SQRT_LOWER, sqrtUpper: SQRT_UPPER, side: 0, amount: 1_000n * E18 });
if (!paired) throw new Error('expected a deposit');
const FLOOR = minimumAmounts(SQRT_PAR, SQRT_LOWER, SQRT_UPPER, paired.liquidity, 10n);
// The same pool with the tokens the other way round.
const RANGE_REVERSED = { tickLower: 276270, tickUpper: 276380 };
const SQRT_PAR_REVERSED = (1n << 96n) * 10n ** 6n;
const pairedReversed = pairedDeposit({
	sqrtPrice: SQRT_PAR_REVERSED,
	sqrtLower: getSqrtRatioAtTick(RANGE_REVERSED.tickLower),
	sqrtUpper: getSqrtRatioAtTick(RANGE_REVERSED.tickUpper),
	side: 1,
	amount: 1_000n * E18,
});
if (!pairedReversed) throw new Error('expected a deposit');

const add = {
	positionManager: MANAGER,
	gsusd: GSUSD_LOW,
	pairToken: USDC,
	poolFee: 500,
	range: RANGE,
	sqrtPriceX96: SQRT_PAR,
	liquidity: paired.liquidity,
	gsusdAmount: paired.amount0,
	pairAmount: paired.amount1,
	gsusdAllowance: 0n,
	pairAllowance: 0n,
	account: ACCOUNT,
	deadline: DEADLINE,
};
const steps = (calls: readonly PlannedCall[]) => calls.map((call) => call.step);
const mintParams = (call: PlannedCall) => {
	const decoded = decodeFunctionData({ abi: uniswapPositionManagerAbi, data: encodePlannedCall(call) });
	if (decoded.functionName !== 'mint') throw new Error(`Expected mint, decoded ${decoded.functionName}.`);
	return decoded.args[0];
};

describe('gsusdSortsFirst', () => {
	it('orders by address, whatever the case', () => {
		expect(gsusdSortsFirst(GSUSD_LOW, USDC)).toBe(true);
		expect(gsusdSortsFirst(GSUSD_HIGH, USDC)).toBe(false);
		expect(gsusdSortsFirst(GSUSD_HIGH.toLowerCase() as Address, USDC)).toBe(false);
	});
});

describe('addLiquidityCalls', () => {
	it('approves GSUSD, approves the paired token, then mints', () => {
		const calls = addLiquidityCalls(add);
		expect(steps(calls)).toEqual(['approve-gsusd', 'approve-pair', 'add-liquidity']);
		expect(calls[0]).toMatchObject({ address: GSUSD_LOW, abi: erc20Abi, functionName: 'approve', args: [MANAGER, 1_000n * E18] });
		expect(calls[1]).toMatchObject({ address: USDC, functionName: 'approve', args: [MANAGER, paired.amount1] });
		expect(calls[2].address).toBe(MANAGER);
	});

	it('leaves out an approval already in place, each on its own', () => {
		expect(steps(addLiquidityCalls({ ...add, gsusdAllowance: 1_000n * E18 }))).toEqual(['approve-pair', 'add-liquidity']);
		expect(steps(addLiquidityCalls({ ...add, pairAllowance: 5_000n * USDC_1 }))).toEqual(['approve-gsusd', 'add-liquidity']);
		expect(steps(addLiquidityCalls({ ...add, gsusdAllowance: 2n ** 255n, pairAllowance: 2n ** 255n }))).toEqual(['add-liquidity']);
		// One unit short is not in place.
		expect(steps(addLiquidityCalls({ ...add, gsusdAllowance: 1_000n * E18 - 1n, pairAllowance: 2n ** 255n }))).toEqual(['approve-gsusd', 'add-liquidity']);
	});

	it('mints to the account with GSUSD as token0, a floor on each token at the price tolerance and the deadline', () => {
		const params = mintParams(addLiquidityCalls(add)[2]);
		expect(params).toEqual({
			token0: GSUSD_LOW,
			token1: USDC,
			fee: 500,
			tickLower: -276380,
			tickUpper: -276270,
			amount0Desired: 1_000n * E18,
			amount1Desired: paired.amount1,
			amount0Min: FLOOR.amount0,
			amount1Min: FLOOR.amount1,
			recipient: ACCOUNT,
			deadline: DEADLINE,
		});
		// 814.78 GSUSD and 850.77 USDC: what the liquidity holds with the price 0.1% away (see the maths spec).
		expect(params.amount0Min / 10n ** 16n).toBe(81_478n);
		expect(params.amount1Min / 10n ** 4n).toBe(85_077n);
	});

	it('turns the pair over when GSUSD sorts second', () => {
		const calls = addLiquidityCalls({
			...add,
			gsusd: GSUSD_HIGH,
			range: RANGE_REVERSED,
			sqrtPriceX96: SQRT_PAR_REVERSED,
			liquidity: pairedReversed.liquidity,
			gsusdAmount: pairedReversed.amount1,
			pairAmount: pairedReversed.amount0,
		});
		// The approvals keep their order: GSUSD first.
		expect(calls[0]).toMatchObject({ step: 'approve-gsusd', address: GSUSD_HIGH, args: [MANAGER, 1_000n * E18] });
		const params = mintParams(calls[2]);
		expect(params).toMatchObject({
			token0: USDC,
			token1: GSUSD_HIGH,
			tickLower: 276270,
			tickUpper: 276380,
			amount0Desired: pairedReversed.amount0,
			amount1Desired: 1_000n * E18,
		});
		// The same two floors, on the other sides.
		expect(params.amount0Min / 10n ** 4n).toBe(85_077n);
		expect(params.amount1Min / 10n ** 16n).toBe(81_478n);
	});

	it('takes another price tolerance when given one, and none means the amounts themselves less rounding', () => {
		const wide = mintParams(addLiquidityCalls({ ...add, priceToleranceBps: 50n })[2]);
		expect(wide.amount0Min).toBeLessThan(FLOOR.amount0);
		expect(wide.amount1Min).toBeLessThan(FLOOR.amount1);
		const none = mintParams(addLiquidityCalls({ ...add, priceToleranceBps: 0n })[2]);
		expect(none.amount0Min).toBeLessThanOrEqual(none.amount0Desired);
		expect(none.amount0Desired - none.amount0Min).toBeLessThan(10n ** 6n);
		expect(none.amount1Desired - none.amount1Min).toBeLessThanOrEqual(1n);
	});

	it('plans nothing for a deposit of one token only', () => {
		expect(addLiquidityCalls({ ...add, gsusdAmount: 0n })).toEqual([]);
		expect(addLiquidityCalls({ ...add, pairAmount: 0n })).toEqual([]);
	});
});

describe('removeLiquidityCalls', () => {
	const remove = { positionManager: MANAGER, tokenId: 77n, liquidity: paired.liquidity, range: RANGE, sqrtPriceX96: SQRT_PAR, account: ACCOUNT, deadline: DEADLINE };

	it('is one multicall: decrease everything with floors at the price tolerance, then collect everything to the account', () => {
		const calls = removeLiquidityCalls(remove);
		expect(steps(calls)).toEqual(['remove-liquidity']);
		expect(calls[0]).toMatchObject({ address: MANAGER, functionName: 'multicall' });
		const [inner] = calls[0].args as [`0x${string}`[]];
		expect(inner).toHaveLength(2);
		expect(decodeFunctionData({ abi: uniswapPositionManagerAbi, data: inner[0] })).toEqual({
			functionName: 'decreaseLiquidity',
			args: [{ tokenId: 77n, liquidity: paired.liquidity, amount0Min: FLOOR.amount0, amount1Min: FLOOR.amount1, deadline: DEADLINE }],
		});
		expect(decodeFunctionData({ abi: uniswapPositionManagerAbi, data: inner[1] })).toEqual({
			functionName: 'collect',
			args: [{ tokenId: 77n, recipient: ACCOUNT, amount0Max: MAX_UINT128, amount1Max: MAX_UINT128 }],
		});
	});

	it('asks for the one token a position out of range holds, and none of the other', () => {
		const above = SQRT_UPPER + SQRT_UPPER / 100n;
		const [inner] = removeLiquidityCalls({ ...remove, sqrtPriceX96: above })[0].args as [`0x${string}`[]];
		const decoded = decodeFunctionData({ abi: uniswapPositionManagerAbi, data: inner[0] });
		if (decoded.functionName !== 'decreaseLiquidity') throw new Error('expected decreaseLiquidity');
		expect(decoded.args[0].amount0Min).toBe(0n);
		expect(decoded.args[0].amount1Min).toBe(amountsForLiquidity(above, SQRT_LOWER, SQRT_UPPER, paired.liquidity).amount1);
	});

	it('never burns the position', () => {
		const [inner] = removeLiquidityCalls(remove)[0].args as [`0x${string}`[]];
		// burn(uint256) is 0x42966c68.
		expect(inner.some((data) => data.startsWith('0x42966c68'))).toBe(false);
	});

	it('plans nothing for a position with no liquidity', () => {
		expect(removeLiquidityCalls({ ...remove, liquidity: 0n })).toEqual([]);
	});
});

describe('collectFeesCalls', () => {
	it('collects everything owed to the account and touches no liquidity', () => {
		const calls = collectFeesCalls({ positionManager: MANAGER, tokenId: 77n, account: ACCOUNT });
		expect(steps(calls)).toEqual(['collect-fees']);
		expect(decodeFunctionData({ abi: uniswapPositionManagerAbi, data: encodePlannedCall(calls[0]) })).toEqual({
			functionName: 'collect',
			args: [{ tokenId: 77n, recipient: ACCOUNT, amount0Max: MAX_UINT128, amount1Max: MAX_UINT128 }],
		});
	});
});
