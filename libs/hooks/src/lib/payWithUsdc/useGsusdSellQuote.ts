import { useReadContract } from 'wagmi';
import { getUsdcRoute, uniswapQuoterV2ReadAbi, type GoldVaultChainId, type UsdcRoute } from '@goldstandard/constants';
import { isQuoteRevert } from '../dex/useDexQuote';
import { minSaleOut, netOfSaleFee, saleFee } from './planCalls';

/** The pool price moves with every trade against it, so a quote is asked for again this often. */
const QUOTE_INTERVAL_MS = 10_000;

export interface GsusdSellQuote {
	/**
	 * What the seller would receive right now, in the paid token's units: what the pool pays
	 * less the protocol's share. Undefined while loading or on failure.
	 */
	proceeds: bigint | undefined;
	/** The least the seller may receive: the pool's floor less the protocol's share of it. */
	minProceeds: bigint | undefined;
	/** The least the pool must pay, before the protocol's share: what the sale call is built from. */
	minPoolOut: bigint | undefined;
	/** The protocol's share at the quoted price; zero on a route that takes none. */
	protocolFee: bigint | undefined;
	isLoading: boolean;
	/**
	 * True when the quote reverted. For an exact amount in that means the pool cannot take it:
	 * there is no pool at this fee tier, or it holds nothing to pay with. A network failure is
	 * not reported here.
	 */
	notEnoughLiquidity: boolean;
	/** True when the quote failed for any other reason: the node did not answer. */
	isError: boolean;
}

const NO_FEE: Pick<UsdcRoute, 'saleFeeRecipient'> = {};

/** The quote's figures from what the quoter answered. Pure and exported for tests. */
export function readSellQuote(
	poolPays: bigint | undefined,
	route: Pick<UsdcRoute, 'saleFeeRecipient'> = NO_FEE
): Pick<GsusdSellQuote, 'proceeds' | 'minProceeds' | 'minPoolOut' | 'protocolFee'> {
	if (poolPays === undefined) return { proceeds: undefined, minProceeds: undefined, minPoolOut: undefined, protocolFee: undefined };
	const minPoolOut = minSaleOut(poolPays);
	return {
		proceeds: netOfSaleFee(poolPays, route),
		minProceeds: netOfSaleFee(minPoolOut, route),
		minPoolOut,
		protocolFee: saleFee(poolPays, route),
	};
}

/**
 * What selling exactly `gsusdIn` GSUSD to the GSUSD/USDC pool pays, in the paid token
 * (QuoterV2.quoteExactInputSingle). It needs no wallet, so a visitor sees what a loan taken
 * in that token would bring before connecting one.
 */
export function useGsusdSellQuote(chainId: GoldVaultChainId | undefined, gsusdIn: bigint | undefined): GsusdSellQuote {
	const route = getUsdcRoute(chainId);
	const enabled = !!route && gsusdIn !== undefined && gsusdIn > 0n;

	const { data, isLoading, isError, error } = useReadContract({
		address: route?.quoter.address,
		abi: uniswapQuoterV2ReadAbi,
		functionName: 'quoteExactInputSingle',
		args:
			enabled && route && gsusdIn !== undefined
				? [{ tokenIn: route.gsusd, tokenOut: route.payToken, amountIn: gsusdIn, fee: route.poolFee, sqrtPriceLimitX96: 0n }]
				: undefined,
		// A revert is an answer ("the pool cannot take this"), not a fault worth retrying.
		query: { enabled, refetchInterval: QUOTE_INTERVAL_MS, retry: false },
	});

	const reverted = enabled && isError && isQuoteRevert(error);
	return {
		...readSellQuote(enabled ? data?.[0] : undefined, route),
		isLoading: enabled && isLoading,
		notEnoughLiquidity: reverted,
		isError: enabled && isError && !reverted,
	};
}
