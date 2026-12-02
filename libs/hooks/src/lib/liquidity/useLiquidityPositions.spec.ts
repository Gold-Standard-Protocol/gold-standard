import type { Address } from 'viem';
import { scanIndices, selectPoolPositions, type PositionRow } from './useLiquidityPositions';

const USDC: Address = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const GSUSD: Address = '0x24C3597eF975bdB565fd146f61438Ef14e15601D';
const PAXG: Address = '0x45804880De22913dAFE09f4980848ECE6EcbAf78';
const NOBODY: Address = '0x0000000000000000000000000000000000000000';
const config = { gsusd: GSUSD, pairToken: USDC, poolFee: 500 };

const row = (overrides: Partial<{ token0: Address; token1: Address; fee: number; tickLower: number; tickUpper: number; liquidity: bigint; owed0: bigint; owed1: bigint }> = {}): PositionRow => [
	0n,
	NOBODY,
	overrides.token0 ?? GSUSD,
	overrides.token1 ?? USDC,
	overrides.fee ?? 500,
	overrides.tickLower ?? -276380,
	overrides.tickUpper ?? -276270,
	overrides.liquidity ?? 1_000n,
	0n,
	0n,
	overrides.owed0 ?? 0n,
	overrides.owed1 ?? 0n,
];

describe('scanIndices', () => {
	it('looks through every position of a small wallet, newest first', () => {
		expect(scanIndices(3n)).toEqual([2n, 1n, 0n]);
		expect(scanIndices(0n)).toEqual([]);
	});

	it('stops at the limit, keeping the newest', () => {
		expect(scanIndices(120n, 3)).toEqual([119n, 118n, 117n]);
		expect(scanIndices(120n)).toHaveLength(50);
	});
});

describe('selectPoolPositions', () => {
	it('keeps positions in the GSUSD pool with any range, and names each by its token', () => {
		const positions = selectPoolPositions([7n, 9n], [row(), row({ tickLower: -887270, tickUpper: 887270, liquidity: 5n })], config);
		expect(positions).toEqual([
			{ tokenId: 7n, range: { tickLower: -276380, tickUpper: -276270 }, liquidity: 1_000n, tokensOwed0: 0n, tokensOwed1: 0n },
			{ tokenId: 9n, range: { tickLower: -887270, tickUpper: 887270 }, liquidity: 5n, tokensOwed0: 0n, tokensOwed1: 0n },
		]);
	});

	it('drops positions of another pair or another fee tier', () => {
		const rows = [row({ token1: PAXG }), row({ fee: 3000 }), row({ token0: USDC, token1: GSUSD })];
		expect(selectPoolPositions([1n, 2n, 3n], rows, config)).toEqual([]);
	});

	it('matches addresses whatever their case', () => {
		const lower = { gsusd: GSUSD.toLowerCase() as Address, pairToken: USDC.toLowerCase() as Address, poolFee: 500 };
		expect(selectPoolPositions([1n], [row()], lower)).toHaveLength(1);
	});

	it('follows the token order when GSUSD sorts second', () => {
		const high: Address = '0xf0000000000000000000000000000000000000f1';
		const reversed = { gsusd: high, pairToken: USDC, poolFee: 500 };
		expect(selectPoolPositions([1n], [row({ token0: USDC, token1: high })], reversed)).toHaveLength(1);
		expect(selectPoolPositions([1n], [row({ token0: high, token1: USDC })], reversed)).toEqual([]);
	});

	it('drops an emptied position, and keeps one that is empty but still owed tokens', () => {
		expect(selectPoolPositions([1n], [row({ liquidity: 0n })], config)).toEqual([]);
		expect(selectPoolPositions([1n], [row({ liquidity: 0n, owed1: 4n })], config)).toMatchObject([{ tokenId: 1n, tokensOwed1: 4n }]);
	});

	it('skips a row that was not read', () => {
		expect(selectPoolPositions([1n, 2n], [undefined, row()], config)).toMatchObject([{ tokenId: 2n }]);
	});
});
