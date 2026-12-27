import { renderHook } from '@testing-library/react';
import { vi } from 'vitest';
import { useGsusdSellQuote } from './useGsusdSellQuote';
import { useRouteSwapQuote } from './useRouteSwapQuote';

interface Read {
	functionName: string;
	args?: readonly [{ tokenIn: string; tokenOut: string; amountIn: bigint }];
	query: { enabled: boolean };
}
const world = vi.hoisted(() => ({ reads: [] as unknown[] }));
const ROUTE = vi.hoisted(() => ({ quoter: { address: '0x61fFE014bA17989E743c5F6cB21bF9697530B21e' }, payToken: '0xpay', gsusd: '0xgsusd', poolFee: 500 }));

// Only a plain read is given: wagmi's simulation hook never runs for a visitor without a
// wallet, which left the price "being read" for ever. A quote that goes back to it fails here.
vi.mock('wagmi', () => ({
	useReadContract: (read: unknown) => {
		world.reads.push(read);
		return { data: [999_000_000n, 0n, 0, 0n], isLoading: false, isError: false, error: null };
	},
}));
vi.mock('@goldstandard/constants', async (importOriginal) => ({
	...(await importOriginal<typeof import('@goldstandard/constants')>()),
	getUsdcRoute: () => ROUTE,
}));

const last = () => world.reads.at(-1) as Read;

describe('quotes shown before a wallet is connected', () => {
	it('reads what a sale of GSUSD brings', () => {
		const { result } = renderHook(() => useGsusdSellQuote(1, 1_000n));
		expect(result.current.proceeds).toBe(999_000_000n);
		expect(last()).toMatchObject({ functionName: 'quoteExactInputSingle', query: { enabled: true } });
	});

	it('reads a swap in either direction, with the floor 0.50% under it', () => {
		const { result } = renderHook(() => useRouteSwapQuote(1, 'buy', 5n));
		expect(last().args?.[0]).toMatchObject({ tokenIn: '0xpay', tokenOut: '0xgsusd', amountIn: 5n });
		expect(result.current).toMatchObject({ amountOut: 999_000_000n, minOut: 994_005_000n });
		renderHook(() => useRouteSwapQuote(1, 'sell', 5n));
		expect(last().args?.[0]).toMatchObject({ tokenIn: '0xgsusd', tokenOut: '0xpay' });
	});

	it('asks nothing without an amount', () => {
		const { result } = renderHook(() => useRouteSwapQuote(1, 'buy', undefined));
		expect(last().query.enabled).toBe(false);
		expect(result.current.amountOut).toBeUndefined();
	});
});
