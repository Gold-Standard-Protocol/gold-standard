import type { Address } from 'viem';
import { shapeLiquidityPool } from './useLiquidityPool';

const MANAGER: Address = '0xC36442b4a4522E871399CD717aBDD847Ab11FE88';
const USDC: Address = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const GSUSD: Address = '0x24C3597eF975bdB565fd146f61438Ef14e15601D';
const POOL: Address = '0xf153226e4e7C5e2E269Bd2668509cfcC6b003c99';
const config = { positionManager: MANAGER, gsusd: GSUSD, pairToken: USDC, poolFee: 500 };
const SQRT_PRICE = 79228162514264337593543n;

const complete = {
	config,
	poolAddress: POOL,
	gsusdDecimals: 18,
	pairDecimals: 6,
	pairSymbol: 'USDC',
	slot0: [SQRT_PRICE, -276325, 0, 1, 1, 0, true] as const,
	tickSpacing: 10,
};

describe('shapeLiquidityPool', () => {
	it('describes the pool from what the chain returned', () => {
		expect(shapeLiquidityPool(complete)).toEqual({
			address: POOL,
			tokens: { gsusdIsToken0: true, gsusdDecimals: 18, pairDecimals: 6 },
			pairSymbol: 'USDC',
			sqrtPriceX96: SQRT_PRICE,
			tick: -276325,
			tickSpacing: 10,
		});
	});

	it('takes the token order from the addresses, not from an assumption', () => {
		const high: Address = '0xf0000000000000000000000000000000000000f1';
		expect(shapeLiquidityPool({ ...complete, config: { ...config, gsusd: high } })?.tokens.gsusdIsToken0).toBe(false);
	});

	it.each(['gsusdDecimals', 'pairDecimals', 'pairSymbol', 'slot0', 'tickSpacing'] as const)('is undefined while %s is unread', (key) => {
		expect(shapeLiquidityPool({ ...complete, [key]: undefined })).toBeUndefined();
	});

	it('is undefined for a pool with no price or no spacing', () => {
		expect(shapeLiquidityPool({ ...complete, slot0: [0n, 0, 0, 0, 0, 0, false] })).toBeUndefined();
		expect(shapeLiquidityPool({ ...complete, tickSpacing: 0 })).toBeUndefined();
	});
});
