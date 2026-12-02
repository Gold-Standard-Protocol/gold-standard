import type { Address } from 'viem';
import { useSimulateContract } from 'wagmi';
import { uniswapPositionManagerAbi } from '@goldstandard/constants';
import { MAX_UINT128 } from './liquidityCalls';

export interface PositionFees {
	/** What collecting now would send, in the pool's token order. Undefined while unread or on failure. */
	amount0: bigint | undefined;
	amount1: bigint | undefined;
	isLoading: boolean;
	isError: boolean;
}

/** Fees grow with every trade the position fills, so they are asked for again this often. */
const FEES_INTERVAL_MS = 30_000;

/**
 * What a position has earned and not yet collected. The position manager only books fees when
 * the position is touched, so the figure it stores is stale; a simulated collect from the
 * owner returns what a real one would send, to the unit. For a position whose liquidity was
 * reduced elsewhere and never collected, that includes the tokens already taken out of the pool.
 */
export function usePositionFees(positionManager: Address | undefined, tokenId: bigint | undefined, owner: Address | undefined): PositionFees {
	const enabled = !!positionManager && tokenId !== undefined && !!owner;
	const { data, isLoading, isError } = useSimulateContract({
		address: positionManager,
		abi: uniswapPositionManagerAbi,
		functionName: 'collect',
		args: enabled ? [{ tokenId, recipient: owner, amount0Max: MAX_UINT128, amount1Max: MAX_UINT128 }] : undefined,
		account: owner,
		query: { enabled, refetchInterval: FEES_INTERVAL_MS, retry: false },
	});
	return {
		amount0: enabled ? data?.result?.[0] : undefined,
		amount1: enabled ? data?.result?.[1] : undefined,
		isLoading: enabled && isLoading,
		isError: enabled && isError,
	};
}
