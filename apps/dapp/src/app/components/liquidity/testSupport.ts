import type { Address } from 'viem';
import type { LiquidityConfig } from '@goldstandard/constants';
import { getSqrtRatioAtTick, type LiquidityPool, type LiquidityPoolReads, type LiquidityWallet } from '@goldstandard/hooks';

/** Fixtures the liquidity specs share: the mainnet pool at one dollar and a funded wallet. */
export const E18 = 10n ** 18n;
export const USDC_1 = 10n ** 6n;
export const ACCOUNT: Address = '0x00000000000000000000000000000000000000aa';

export const CONFIG: LiquidityConfig = {
	positionManager: '0xC36442b4a4522E871399CD717aBDD847Ab11FE88',
	gsusd: '0x24C3597eF975bdB565fd146f61438Ef14e15601D',
	pairToken: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
	poolFee: 500,
};

/** One dollar exactly, GSUSD as token0: the square root of 1e-12, as a Q96 number. */
export const SQRT_PRICE_AT_PAR = (1n << 96n) / 10n ** 6n;

export const POOL: LiquidityPool = {
	address: '0xf153226e4e7C5e2E269Bd2668509cfcC6b003c99',
	tokens: { gsusdIsToken0: true, gsusdDecimals: 18, pairDecimals: 6 },
	pairSymbol: 'USDC',
	sqrtPriceX96: SQRT_PRICE_AT_PAR,
	tick: -276325,
	tickSpacing: 10,
};

/** The same pool with the price pushed above the band: one GSUSD at about $1.0064. */
export const POOL_ABOVE_BAND: LiquidityPool = { ...POOL, sqrtPriceX96: getSqrtRatioAtTick(-276260), tick: -276260 };

export const WALLET: LiquidityWallet = {
	gsusdBalance: 5_000n * E18,
	pairBalance: 10_000n * USDC_1,
	gsusdAllowance: 0n,
	pairAllowance: 0n,
	isError: false,
};

export const NO_WALLET: LiquidityWallet = {
	gsusdBalance: undefined,
	pairBalance: undefined,
	gsusdAllowance: undefined,
	pairAllowance: undefined,
	isError: false,
};

export const readsOf = (overrides: Partial<LiquidityPoolReads> = {}): LiquidityPoolReads => ({
	config: CONFIG,
	status: 'ready',
	pool: POOL,
	wallet: WALLET,
	...overrides,
});
