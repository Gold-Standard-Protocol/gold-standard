import { decodeFunctionData, erc20Abi, type Address } from 'viem';
import { goldVaultAbi, resolveUsdcRoute, uniswapSwapRouter02Abi, type UsdcRoute } from '@goldstandard/constants';
import {
	depositAndMintCalls,
	encodePlannedCall,
	gsusdToBuy,
	maxPayIn,
	planSignature,
	purchasePremiumBps,
	purchaseCalls,
	type PlannedCall,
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
