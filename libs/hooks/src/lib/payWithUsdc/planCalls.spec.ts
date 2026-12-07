import { decodeFunctionData, erc20Abi, type Address } from 'viem';
import { goldVaultAbi, resolveUsdcRoute, uniswapSwapRouter02Abi, type UsdcRoute } from '@goldstandard/constants';
import {
	DISCOUNT_REFUSE_BPS,
	DISCOUNT_WARN_BPS,
	PAY_TOLERANCE_BPS,
	depositAndMintCalls,
	encodePlannedCall,
	gsusdToBuy,
	maxPayIn,
	minSaleOut,
	planSignature,
	purchasePremiumBps,
	purchaseCalls,
	saleCalls,
	saleDiscountBps,
	saleShortfall,
	saleStanding,
	type PlannedCall,
	netOfSaleFee,
	saleFee,
} from './planCalls';

const ROUTER: Address = '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45';
const QUOTER: Address = '0x61fFE014bA17989E743c5F6cB21bF9697530B21e';
const USDC: Address = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const GSUSD: Address = '0x24C3597eF975bdB565fd146f61438Ef14e15601D';
const ACCOUNT: Address = '0x00000000000000000000000000000000000000B1';

const route = resolveUsdcRoute({ router: ROUTER, quoter: QUOTER, payToken: USDC, gsusd: GSUSD, poolFee: 500 }) as UsdcRoute;
const GSUSD_1 = 10n ** 18n;
const USDC_1 = 10n ** 6n;
const DEADLINE = 1_800_000_000n;

const purchase = { route, account: ACCOUNT, maxPay: 503n * USDC_1, payAllowance: 0n, deadline: DEADLINE };
const steps = (calls: readonly PlannedCall[]) => calls.map((call) => call.step);

/** The swap carried inside the router's multicall, decoded back to its struct. */
function decodeSwap(call: PlannedCall) {
	const [deadline, inner] = call.args as [bigint, `0x${string}`[]];
	const decoded = decodeFunctionData({ abi: uniswapSwapRouter02Abi, data: inner[0] });
	if (decoded.functionName !== 'exactOutputSingle') throw new Error(`Expected exactOutputSingle, decoded ${decoded.functionName}.`);
	return { deadline, functionName: decoded.functionName, params: decoded.args[0] };
}

/** The same for a sale, which is an exact amount in. */
function decodeSale(call: PlannedCall) {
	const [deadline, inner] = call.args as [bigint, `0x${string}`[]];
	const decoded = decodeFunctionData({ abi: uniswapSwapRouter02Abi, data: inner[0] });
	if (decoded.functionName !== 'exactInputSingle') throw new Error(`Expected exactInputSingle, decoded ${decoded.functionName}.`);
	return { deadline, calls: inner.length, functionName: decoded.functionName, params: decoded.args[0] };
}

describe('maxPayIn', () => {
	it('adds the tolerance and rounds up', () => {
		expect(maxPayIn(1_000_000n)).toBe(1_005_000n);
		expect(maxPayIn(1n)).toBe(2n);
		expect(maxPayIn(199n, 50n)).toBe(200n);
		expect(maxPayIn(0n)).toBe(0n);
	});

	it('is never below the quote it was built from', () => {
		for (const quoted of [1n, 7n, 12_345n, 999_999_999n]) expect(maxPayIn(quoted, 1n)).toBeGreaterThanOrEqual(quoted);
	});
});

describe('gsusdToBuy', () => {
	it('buys only what the wallet is short of', () => {
		expect(gsusdToBuy(1_000n, 400n)).toBe(600n);
		expect(gsusdToBuy(1_000n, 1_000n)).toBe(0n);
		expect(gsusdToBuy(1_000n, 5_000n)).toBe(0n);
	});
});

describe('purchaseCalls', () => {
	it('approves the paid token for the ceiling, then buys the exact amount for the account', () => {
		const calls = purchaseCalls({ ...purchase, buy: 500n * GSUSD_1 });
		expect(steps(calls)).toEqual(['approve-pay', 'buy']);
		expect(calls[0]).toMatchObject({ address: USDC, functionName: 'approve', args: [ROUTER, 503n * USDC_1] });
		expect(calls[1]).toMatchObject({ address: ROUTER, functionName: 'multicall' });
		expect(decodeSwap(calls[1])).toEqual({
			deadline: DEADLINE,
			functionName: 'exactOutputSingle',
			params: {
				tokenIn: USDC,
				tokenOut: GSUSD,
				fee: 500,
				recipient: ACCOUNT,
				amountOut: 500n * GSUSD_1,
				amountInMaximum: 503n * USDC_1,
				sqrtPriceLimitX96: 0n,
			},
		});
	});

	it('skips the approval when the router may already move the ceiling', () => {
		expect(steps(purchaseCalls({ ...purchase, buy: GSUSD_1, payAllowance: 503n * USDC_1 }))).toEqual(['buy']);
		expect(steps(purchaseCalls({ ...purchase, buy: GSUSD_1, payAllowance: 503n * USDC_1 - 1n }))).toEqual(['approve-pay', 'buy']);
	});

	it('adds no call when there is nothing to buy', () => {
		expect(purchaseCalls({ ...purchase, buy: 0n })).toEqual([]);
	});
});

describe('encodePlannedCall and planSignature', () => {
	const calls = purchaseCalls({ ...purchase, buy: GSUSD_1 });

	it('encodes a call as the calldata its ABI gives', () => {
		const decoded = decodeFunctionData({ abi: erc20Abi, data: encodePlannedCall(calls[0]) });
		expect(decoded).toEqual({ functionName: 'approve', args: [ROUTER, 503n * USDC_1] });
	});

	it('is the same for the same calls and differs when an amount does', () => {
		const again = purchaseCalls({ ...purchase, buy: GSUSD_1 });
		const other = purchaseCalls({ ...purchase, buy: 2n * GSUSD_1 });
		expect(planSignature(again)).toBe(planSignature(calls));
		expect(planSignature(other)).not.toBe(planSignature(calls));
	});
});

describe('purchasePremiumBps', () => {
	it('is the cost above one unit of the paid token per GSUSD, in basis points', () => {
		expect(purchasePremiumBps(513_080_000n, 6, 500n * GSUSD_1)).toBe(261n);
		expect(purchasePremiumBps(500_250_000n, 6, 500n * GSUSD_1)).toBe(5n);
	});

	it('is zero at or below a dollar, and for nothing bought', () => {
		expect(purchasePremiumBps(500n * USDC_1, 6, 500n * GSUSD_1)).toBe(0n);
		expect(purchasePremiumBps(490n * USDC_1, 6, 500n * GSUSD_1)).toBe(0n);
		expect(purchasePremiumBps(1n, 6, 0n)).toBe(0n);
	});

	it('scales a paid token of any decimals', () => {
		expect(purchasePremiumBps(102n * GSUSD_1, 18, 100n * GSUSD_1)).toBe(200n);
		expect(purchasePremiumBps(102n * 10n ** 20n, 20, 100n * GSUSD_1)).toBe(200n);
	});
});

describe('minSaleOut', () => {
	it('takes the tolerance off and rounds down', () => {
		expect(PAY_TOLERANCE_BPS).toBe(50n);
		expect(minSaleOut(1_000_000n)).toBe(995_000n);
		expect(minSaleOut(999_500_000n)).toBe(994_502_500n);
		// 199 less 0.50% is 198.005: down to 198, never up to 199.
		expect(minSaleOut(199n)).toBe(198n);
		expect(minSaleOut(1n)).toBe(0n);
		expect(minSaleOut(0n)).toBe(0n);
	});

	it('is never above the quote it was built from', () => {
		for (const quoted of [1n, 7n, 12_345n, 999_999_999n]) expect(minSaleOut(quoted, 1n)).toBeLessThanOrEqual(quoted);
	});
});

describe('saleDiscountBps and saleShortfall', () => {
	it('is what each GSUSD brings in under one unit of the paid token, in basis points', () => {
		expect(saleDiscountBps(487_000_000n, 6, 500n * GSUSD_1)).toBe(260n);
		expect(saleDiscountBps(499_750_000n, 6, 500n * GSUSD_1)).toBe(5n);
		expect(saleShortfall(487_000_000n, 6, 500n * GSUSD_1)).toBe(13n * GSUSD_1);
	});

	it('is zero at or above a dollar, and for nothing sold', () => {
		expect(saleDiscountBps(500n * USDC_1, 6, 500n * GSUSD_1)).toBe(0n);
		expect(saleDiscountBps(510n * USDC_1, 6, 500n * GSUSD_1)).toBe(0n);
		expect(saleShortfall(510n * USDC_1, 6, 500n * GSUSD_1)).toBe(0n);
		expect(saleDiscountBps(1n, 6, 0n)).toBe(0n);
	});

	it('scales a paid token of any decimals', () => {
		expect(saleDiscountBps(98n * GSUSD_1, 18, 100n * GSUSD_1)).toBe(200n);
		expect(saleDiscountBps(98n * 10n ** 20n, 20, 100n * GSUSD_1)).toBe(200n);
	});
});

describe('saleStanding', () => {
	const sold = 1_000n * GSUSD_1;

	it('warns from a 1.00% discount and not a unit before it', () => {
		expect(DISCOUNT_WARN_BPS).toBe(100n);
		expect(saleStanding(999_500_000n, 6, sold)).toBe('fair');
		expect(saleStanding(990_000_001n, 6, sold)).toBe('fair');
		expect(saleStanding(990_000_000n, 6, sold)).toBe('thin');
		expect(saleStanding(985_000_000n, 6, sold)).toBe('thin');
	});

	it('refuses above a 2.00% discount: exactly 2.00% is still offered, one unit under it is not', () => {
		expect(DISCOUNT_REFUSE_BPS).toBe(200n);
		expect(saleStanding(980_000_000n, 6, sold)).toBe('thin');
		// 2.0000001% rounds down to 200 basis points and is refused all the same.
		expect(saleDiscountBps(979_999_999n, 6, sold)).toBe(200n);
		expect(saleStanding(979_999_999n, 6, sold)).toBe('refused');
		expect(saleStanding(500_000_000n, 6, sold)).toBe('refused');
	});

	it('is fair at or above a dollar, and for nothing sold', () => {
		expect(saleStanding(1_001_000_000n, 6, sold)).toBe('fair');
		expect(saleStanding(0n, 6, 0n)).toBe('fair');
	});
});

describe('saleCalls', () => {
	const sale = { route, account: ACCOUNT, sell: 999_500_000_000_000_000_000n, minOut: 994n * USDC_1, gsusdAllowance: 0n, deadline: DEADLINE };

	it('approves GSUSD for the amount sold exactly, then sells that amount for the account', () => {
		const calls = saleCalls(sale);
		expect(steps(calls)).toEqual(['approve-sell', 'sell']);
		expect(calls[0]).toMatchObject({ address: GSUSD, functionName: 'approve', args: [ROUTER, sale.sell] });
		expect(calls[0].abi).toBe(erc20Abi);
		expect(calls[1]).toMatchObject({ address: ROUTER, functionName: 'multicall' });
		expect(decodeSale(calls[1])).toEqual({
			deadline: DEADLINE,
			calls: 1,
			functionName: 'exactInputSingle',
			params: {
				tokenIn: GSUSD,
				tokenOut: USDC,
				fee: 500,
				recipient: ACCOUNT,
				amountIn: sale.sell,
				amountOutMinimum: 994n * USDC_1,
				sqrtPriceLimitX96: 0n,
			},
		});
	});

	it('on a route with a fee recipient has the pool pay the router, which hands 0.05% to the recipient and the rest to the account', () => {
		const FEE_RECIPIENT: Address = '0x00000000000000000000000000000000000000fe';
		const withFee = resolveUsdcRoute({ router: ROUTER, quoter: QUOTER, payToken: USDC, gsusd: GSUSD, poolFee: 500, saleFeeRecipient: FEE_RECIPIENT }) as UsdcRoute;
		const [, call] = saleCalls({ ...sale, route: withFee });
		const [deadline, inner] = call.args as [bigint, `0x${string}`[]];
		expect(deadline).toBe(DEADLINE);
		expect(inner).toHaveLength(2);
		const swap = decodeFunctionData({ abi: uniswapSwapRouter02Abi, data: inner[0] });
		const sweep = decodeFunctionData({ abi: uniswapSwapRouter02Abi, data: inner[1] });
		expect(swap.functionName).toBe('exactInputSingle');
		expect(swap.args?.[0]).toMatchObject({ recipient: ROUTER, amountIn: sale.sell, amountOutMinimum: 994n * USDC_1 });
		expect(sweep.functionName).toBe('sweepTokenWithFee');
		// The floor is checked on what the pool paid, before the share is taken; 5 is 0.05%.
		expect(sweep.args).toEqual([USDC, 994n * USDC_1, ACCOUNT, 5n, FEE_RECIPIENT]);
	});

	it('computes the protocol share as the router does, and none without a recipient', () => {
		const withFee = { saleFeeRecipient: '0x00000000000000000000000000000000000000fe' } as const;
		expect(saleFee(999_500_000n, withFee)).toBe(499_750n);
		expect(saleFee(1_999n, withFee)).toBe(0n);
		expect(netOfSaleFee(999_500_000n, withFee)).toBe(999_000_250n);
		expect(saleFee(999_500_000n, {})).toBe(0n);
		expect(netOfSaleFee(999_500_000n, {})).toBe(999_500_000n);
	});

	it('skips the approval when the router may already move the amount, and approves the whole of it when one wei short', () => {
		expect(steps(saleCalls({ ...sale, gsusdAllowance: sale.sell }))).toEqual(['sell']);
		const short = saleCalls({ ...sale, gsusdAllowance: sale.sell - 1n });
		expect(steps(short)).toEqual(['approve-sell', 'sell']);
		expect(short[0].args).toEqual([ROUTER, sale.sell]);
	});

	it('adds no call when there is nothing to sell', () => {
		expect(saleCalls({ ...sale, sell: 0n })).toEqual([]);
	});

	it('follows a deposit and a mint as the last steps of one plan', () => {
		const loan = depositAndMintCalls({
			vault: '0x00000000000000000000000000000000000000C1',
			collateralToken: '0x45804880De22913dAFE09f4980848ECE6EcbAf78',
			deposit: GSUSD_1,
			mint: 1_000n * GSUSD_1,
			allowance: 0n,
		});
		expect(steps([...loan, ...saleCalls(sale)])).toEqual(['approve-collateral', 'deposit', 'mint', 'approve-sell', 'sell']);
	});
});

describe('depositAndMintCalls', () => {
	const VAULT: Address = '0x00000000000000000000000000000000000000C1';
	const PAXG: Address = '0x45804880De22913dAFE09f4980848ECE6EcbAf78';
	const XAUT: Address = '0x68749665FF8D2d112Fa859AA293F07A622782F38';
	const PAXG_1 = 10n ** 18n;
	const XAUT_1 = 10n ** 6n;
	const open = { vault: VAULT, collateralToken: PAXG, deposit: PAXG_1, mint: 1_000n * GSUSD_1, allowance: 0n };
	const decode = (call: PlannedCall) => decodeFunctionData({ abi: call.abi, data: encodePlannedCall(call) });

	it('approves the exact deposit, deposits, then mints when the vault may not yet move the collateral', () => {
		const calls = depositAndMintCalls(open);
		expect(steps(calls)).toEqual(['approve-collateral', 'deposit', 'mint']);
		expect(calls.map((call) => call.address)).toEqual([PAXG, VAULT, VAULT]);
		expect(decode(calls[0])).toEqual({ functionName: 'approve', args: [VAULT, PAXG_1] });
		expect(decode(calls[1])).toEqual({ functionName: 'deposit', args: [PAXG, PAXG_1] });
		expect(decode(calls[2])).toEqual({ functionName: 'mint', args: [1_000n * GSUSD_1] });
		expect(calls[1].abi).toBe(goldVaultAbi);
	});

	it('approves again when the allowance in place is short, for the whole deposit and no more', () => {
		const calls = depositAndMintCalls({ ...open, allowance: PAXG_1 - 1n });
		expect(steps(calls)).toEqual(['approve-collateral', 'deposit', 'mint']);
		expect(decode(calls[0]).args).toEqual([VAULT, PAXG_1]);
	});

	it('leaves the approval out when the allowance already covers the deposit', () => {
		expect(steps(depositAndMintCalls({ ...open, allowance: PAXG_1 }))).toEqual(['deposit', 'mint']);
		expect(steps(depositAndMintCalls({ ...open, allowance: 2n ** 256n - 1n }))).toEqual(['deposit', 'mint']);
	});

	it('moves a 6-decimal collateral in its own units, and GSUSD always in 18', () => {
		const deposit = 1_500_000n; // 1.5 XAUT
		const short = depositAndMintCalls({ ...open, collateralToken: XAUT, deposit, allowance: XAUT_1 });
		expect(steps(short)).toEqual(['approve-collateral', 'deposit', 'mint']);
		expect(short[0].address).toBe(XAUT);
		expect(decode(short[0])).toEqual({ functionName: 'approve', args: [VAULT, deposit] });
		expect(decode(short[1])).toEqual({ functionName: 'deposit', args: [XAUT, deposit] });
		expect(decode(short[2])).toEqual({ functionName: 'mint', args: [1_000n * GSUSD_1] });
		expect(steps(depositAndMintCalls({ ...open, collateralToken: XAUT, deposit, allowance: deposit }))).toEqual(['deposit', 'mint']);
	});

	it('plans nothing without both a deposit and an amount to mint', () => {
		expect(depositAndMintCalls({ ...open, deposit: 0n })).toEqual([]);
		expect(depositAndMintCalls({ ...open, mint: 0n })).toEqual([]);
	});
});
