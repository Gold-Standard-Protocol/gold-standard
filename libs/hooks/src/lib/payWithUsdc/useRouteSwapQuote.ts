import { useReadContract } from 'wagmi';
import { getUsdcRoute, uniswapQuoterV2ReadAbi, type GoldVaultChainId } from '@goldstandard/constants';
import { isQuoteRevert } from '../dex/useDexQuote';
import { minSaleOut } from './planCalls';
import type { RouteSide } from './routeSwap';

/** The pool price moves with every trade against it, so a quote is asked for again this often. */
const QUOTE_INTERVAL_MS = 10_000;

export interface RouteSwapQuote {
	/** What the pool would pay right now for the amount. Undefined while loading or on failure. */
	amountOut: bigint | undefined;
	/** The least the swap may bring in: `amountOut` less the tolerance. The plan is built from this. */
	minOut: bigint | undefined;
	isLoading: boolean;
	/** True when the quote reverted: there is no pool at this fee tier, or it holds nothing to pay with. */
	notEnoughLiquidity: boolean;
	/** True when the quote failed for any other reason: the node did not answer. */
	isError: boolean;
}

/**
 * What the GSUSD/USDC pool pays for exactly `amountIn`, in either direction
 * (QuoterV2.quoteExactInputSingle). It needs no wallet, so a visitor sees the price too.
 */
export function useRouteSwapQuote(chainId: GoldVaultChainId | undefined, side: RouteSide, amountIn: bigint | undefined): RouteSwapQuote {
	const route = getUsdcRoute(chainId);
	const enabled = !!route && amountIn !== undefined && amountIn > 0n;
	const [tokenIn, tokenOut] = side === 'buy' ? [route?.payToken, route?.gsusd] : [route?.gsusd, route?.payToken];

	const { data, isLoading, isError, error } = useReadContract({
		address: route?.quoter.address,
		abi: uniswapQuoterV2ReadAbi,
		functionName: 'quoteExactInputSingle',
		args:
			enabled && route && tokenIn && tokenOut && amountIn !== undefined
				? [{ tokenIn, tokenOut, amountIn, fee: route.poolFee, sqrtPriceLimitX96: 0n }]
				: undefined,
		// A revert is an answer ("the pool cannot take this"), not a fault worth retrying.
		query: { enabled, refetchInterval: QUOTE_INTERVAL_MS, retry: false },
	});

	const amountOut = enabled ? data?.[0] : undefined;
	const reverted = enabled && isError && isQuoteRevert(error);
	return {
		amountOut,
		minOut: amountOut !== undefined ? minSaleOut(amountOut) : undefined,
		isLoading: enabled && isLoading,
		notEnoughLiquidity: reverted,
		isError: enabled && isError && !reverted,
	};
}
