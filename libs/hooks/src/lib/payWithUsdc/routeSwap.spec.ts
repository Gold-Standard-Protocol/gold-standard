import { decodeFunctionData, erc20Abi, type Address } from 'viem';
import { resolveUsdcRoute, uniswapSwapRouter02Abi, type UsdcRoute } from '@goldstandard/constants';
import type { PlannedCall } from './planCalls';
import { amountToPool, offPegBps, purchaseFee, routeSwapCalls, swapImpactBps, swapStanding, unitAmountIn } from './routeSwap';

const ROUTER: Address = '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45';
const USDC: Address = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const GSUSD: Address = '0x24C3597eF975bdB565fd146f61438Ef14e15601D';
const TIMELOCK: Address = '0xBEaEd7bacD53EB4c37bbbD0fBD7276a825D04D4c';
const ACCOUNT: Address = '0x00000000000000000000000000000000000000B1';
const DEADLINE = 1_800_000_000n;
const E18 = 10n ** 18n;
const USDC_1 = 10n ** 6n;

// The route of the released build, whose loans pay the protocol a share of the sale.
const route = resolveUsdcRoute({
	router: ROUTER,
	quoter: '0x61fFE014bA17989E743c5F6cB21bF9697530B21e',
	payToken: USDC,
	gsusd: GSUSD,
	poolFee: 500,
	saleFeeRecipient: TIMELOCK,
}) as UsdcRoute;
const base = { route, account: ACCOUNT, deadline: DEADLINE, allowance: 0n };

/** The calls inside the router's multicall, by name and arguments. */
function inner(call: PlannedCall) {
	const [deadline, calls] = call.args as [bigint, `0x${string}`[]];
	expect(deadline).toBe(DEADLINE);
	return calls.map((data) => decodeFunctionData({ abi: uniswapSwapRouter02Abi, data }));
}
const NO_FEE_ROUTE: UsdcRoute = { ...route, saleFeeRecipient: undefined };

describe('routeSwapCalls', () => {
	it('buys with exactly what was typed: the share to the protocol, the rest to the pool, both in one call', () => {
		const calls = routeSwapCalls({ ...base, side: 'buy', amountIn: 500n * USDC_1, minOut: 497n * E18 });
		expect(calls.map((call) => call.step)).toEqual(['approve-pay', 'buy']);
		expect(calls[0]).toMatchObject({ address: USDC, abi: erc20Abi, args: [ROUTER, 500n * USDC_1] });
		expect(calls[1].address).toBe(ROUTER);
		const [pull, sweep, swap, ...rest] = inner(calls[1]);
		expect(rest).toEqual([]);
		// 0.05% of 500 is 0.25: pulled, passed on whole, and left out of what is swapped.
		expect(pull).toEqual({ functionName: 'pull', args: [USDC, 250_000n] });
		expect(sweep).toEqual({ functionName: 'sweepToken', args: [USDC, 250_000n, TIMELOCK] });
		expect(swap).toMatchObject({
			functionName: 'exactInputSingle',
			args: [{ tokenIn: USDC, tokenOut: GSUSD, fee: 500, recipient: ACCOUNT, amountIn: 499_750_000n, amountOutMinimum: 497n * E18 }],
		});
	});

	it('sells with the share taken from what the pool pays, as a loan taken in USDC does', () => {
		const calls = routeSwapCalls({ ...base, side: 'sell', amountIn: 500n * E18, minOut: 497n * USDC_1 });
		expect(calls.map((call) => call.step)).toEqual(['approve-sell', 'sell']);
		expect(calls[0]).toMatchObject({ address: GSUSD, args: [ROUTER, 500n * E18] });
		const [swap, sweep] = inner(calls[1]);
		expect(swap).toMatchObject({ functionName: 'exactInputSingle', args: [{ tokenIn: GSUSD, tokenOut: USDC, recipient: ROUTER, amountIn: 500n * E18, amountOutMinimum: 497n * USDC_1 }] });
		expect(sweep).toEqual({ functionName: 'sweepTokenWithFee', args: [USDC, 497n * USDC_1, ACCOUNT, 5n, TIMELOCK] });
	});

	it('takes nothing on a route with no recipient: one swap, straight to the wallet', () => {
		const bought = inner(routeSwapCalls({ ...base, route: NO_FEE_ROUTE, side: 'buy', amountIn: 500n * USDC_1, minOut: 1n })[1]);
		expect(bought).toHaveLength(1);
		expect(bought[0]).toMatchObject({ args: [{ amountIn: 500n * USDC_1, recipient: ACCOUNT }] });
		const sold = inner(routeSwapCalls({ ...base, route: NO_FEE_ROUTE, side: 'sell', amountIn: 500n * E18, minOut: 1n })[1]);
		expect(sold).toHaveLength(1);
		expect(sold[0]).toMatchObject({ args: [{ recipient: ACCOUNT }] });
	});

	it('leaves the share out when it rounds to nothing, since an empty sweep would still be a call', () => {
		expect(purchaseFee(1_999n, route)).toBe(0n);
		expect(purchaseFee(2_000n, route)).toBe(1n);
		expect(inner(routeSwapCalls({ ...base, side: 'buy', amountIn: 1_999n, minOut: 1n })[1])).toHaveLength(1);
		expect(amountToPool('buy', 500n * USDC_1, route)).toBe(499_750_000n);
		expect(amountToPool('sell', 500n * E18, route)).toBe(500n * E18);
	});

	it.each(['buy', 'sell'] as const)('leaves the approval out of a %s the router may already make, and plans nothing for nothing', (side) => {
		expect(routeSwapCalls({ ...base, side, amountIn: 5n, minOut: 1n, allowance: 5n }).map((call) => call.step)).toEqual([side]);
		expect(routeSwapCalls({ ...base, side, amountIn: 0n, minOut: 0n })).toEqual([]);
	});
});

describe('the two ways a price can be bad', () => {
	const at = (price: bigint): { amountIn: bigint; amountOut: bigint } => ({ amountIn: E18, amountOut: price });
	const sale = (amountIn: bigint, amountOut: bigint) => ({ amountIn, amountOut });

	it.each([
		['a sale at the pool price', sale(1_000n * E18, 999_500_000n), at(999_500n), 0n, 'fair'],
		['one whose size costs 1.00%', sale(1_000n * E18, 990n * USDC_1), at(1_000_000n), 100n, 'thin'],
		['one whose size costs 2.00%', sale(1_000n * E18, 980n * USDC_1), at(1_000_000n), 200n, 'thin'],
		['one past 2.00%', sale(1_000n * E18, 980n * USDC_1 - 1n), at(1_000_000n), 200n, 'refused'],
		['one past what the pool holds', sale(10_000n * E18, 5_416n * USDC_1), at(999_450n), 4_581n, 'refused'],
	] as const)('measures %s', (_case, swap, unit, bps, standing) => {
		expect(swapImpactBps(swap, unit)).toBe(bps);
		expect(swapStanding(swap, unit)).toBe(standing);
	});

	// Refusing by distance from a dollar would shut a holder out just when GSUSD has slipped,
	// and tell them to try a smaller amount, which would be refused as well.
	it('does not call a pool thin because its price has left one dollar', () => {
		const unit = at(950_000n);
		expect(swapStanding(sale(100n * E18, 95n * USDC_1), unit)).toBe('fair');
		expect(offPegBps('sell', unit, 6)).toBe(500n);
	});

	it('measures the distance from a dollar against the user only, in either direction', () => {
		expect(offPegBps('sell', at(1_030_000n), 6)).toBe(0n);
		expect(offPegBps('buy', { amountIn: USDC_1, amountOut: (E18 * 97n) / 100n }, 6)).toBe(300n);
		expect(offPegBps('buy', { amountIn: USDC_1, amountOut: (E18 * 103n) / 100n }, 6)).toBe(0n);
	});

	it('takes one whole token of the kind paid with as the unit', () => {
		expect(unitAmountIn('buy', 6)).toBe(USDC_1);
		expect(unitAmountIn('sell', 6)).toBe(E18);
	});
});
