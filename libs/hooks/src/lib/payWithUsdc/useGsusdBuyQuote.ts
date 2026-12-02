import { useSimulateContract } from 'wagmi';
import { getUsdcRoute, type GoldVaultChainId } from '@goldstandard/constants';
import { isQuoteRevert } from '../dex/useDexQuote';
import { maxPayIn } from './planCalls';

/** The pool price moves with every trade against it, so a quote is asked for again this often. */
const QUOTE_INTERVAL_MS = 10_000;

export interface GsusdBuyQuote {
	/** What the pool would charge right now, in the paid token's units. Undefined while loading or on failure. */
	cost: bigint | undefined;
	/** The most the purchase may spend: `cost` plus the tolerance. The plan is built from this. */
	maxCost: bigint | undefined;
	isLoading: boolean;
	/**
	 * True when the quote reverted. For an exact amount out that means the pool cannot supply
	 * it: there is no pool at this fee tier, or it does not hold that much GSUSD. A network
	 * failure is not reported here.
	 */
	notEnoughLiquidity: boolean;
	/** True when the quote failed for any other reason: the node did not answer. */
	isError: boolean;
}

/**
 * What it costs, in the paid token, to buy exactly `gsusdOut` GSUSD from the GSUSD/USDC pool
 * (QuoterV2.quoteExactOutputSingle). The quoter is non-view on-chain, so the read is a
 * simulation whose result carries the cost.
 */
export function useGsusdBuyQuote(chainId: GoldVaultChainId | undefined, gsusdOut: bigint | undefined): GsusdBuyQuote {
	const route = getUsdcRoute(chainId);
	const enabled = !!route && gsusdOut !== undefined && gsusdOut > 0n;

	const { data, isLoading, isError, error } = useSimulateContract({
		...route?.quoter,
		functionName: 'quoteExactOutputSingle',
		args:
			enabled && route && gsusdOut !== undefined
				? [{ tokenIn: route.payToken, tokenOut: route.gsusd, amount: gsusdOut, fee: route.poolFee, sqrtPriceLimitX96: 0n }]
				: undefined,
		// A revert is an answer ("the pool cannot supply this"), not a fault worth retrying.
		query: { enabled, refetchInterval: QUOTE_INTERVAL_MS, retry: false },
	});

	const cost = enabled ? data?.result?.[0] : undefined;
	const reverted = enabled && isError && isQuoteRevert(error);
	return {
		cost,
		maxCost: cost !== undefined ? maxPayIn(cost) : undefined,
		isLoading: enabled && isLoading,
		notEnoughLiquidity: reverted,
		isError: enabled && isError && !reverted,
	};
}
