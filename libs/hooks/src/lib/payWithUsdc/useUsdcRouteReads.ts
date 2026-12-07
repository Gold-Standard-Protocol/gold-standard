import { erc20Abi, type Address } from 'viem';
import { useAccount, useReadContracts } from 'wagmi';
import { getUsdcRoute, type GoldVaultChainId, type UsdcRoute } from '@goldstandard/constants';

export interface UsdcRouteReads {
	/** Undefined in a build without the route: nothing below is read. */
	route: UsdcRoute | undefined;
	/** The paid token's own decimals and symbol, read from the token (USDC: 6, "USDC"). */
	payDecimals: number | undefined;
	paySymbol: string | undefined;
	/** What the connected wallet holds of the paid token. Undefined while unread: unknown is not zero. */
	payBalance: bigint | undefined;
	/** How much of the paid token the router may already move for the wallet. */
	payAllowance: bigint | undefined;
	gsusdBalance: bigint | undefined;
	/** How much GSUSD the router may already move for the wallet: what a sale of GSUSD needs. */
	gsusdAllowance: bigint | undefined;
	isLoading: boolean;
	/** True when a read failed: the figures above that are undefined could not be read. */
	isError: boolean;
}

/** How often the wallet's balances and allowances are read again while a form shows them. */
const ROUTE_READS_INTERVAL_MS = 15_000;

/**
 * Everything a purchase or a sale of GSUSD is sized from, in one multicall: the paid token's
 * decimals and symbol, the wallet's balance of it and of GSUSD, and the two allowances that
 * decide whether the purchase or the sale needs its approval step.
 */
export function useUsdcRouteReads(chainId: GoldVaultChainId | undefined, enabled = true): UsdcRouteReads {
	const route = getUsdcRoute(chainId);
	const { address } = useAccount();
	const active = enabled && !!route && !!address;
	const pay = { address: route?.payToken, abi: erc20Abi } as const;
	const gsusd = { address: route?.gsusd, abi: erc20Abi } as const;

	const { data, isLoading, isError } = useReadContracts({
		contracts: [
			{ ...pay, functionName: 'decimals' },
			{ ...pay, functionName: 'symbol' },
			{ ...pay, functionName: 'balanceOf', args: [address as Address] },
			{ ...pay, functionName: 'allowance', args: [address as Address, route?.router.address as Address] },
			{ ...gsusd, functionName: 'balanceOf', args: [address as Address] },
			{ ...gsusd, functionName: 'allowance', args: [address as Address, route?.router.address as Address] },
		],
		query: { enabled: active, refetchInterval: ROUTE_READS_INTERVAL_MS },
	});

	// A failed read stays undefined. Reading it as zero would plan an approval that is not
	// needed, or say the wallet holds nothing.
	const read = <T,>(index: number): T | undefined => {
		const entry = data?.[index];
		return entry?.status === 'success' ? (entry.result as T) : undefined;
	};

	return {
		route,
		payDecimals: read<number>(0),
		paySymbol: read<string>(1),
		payBalance: read<bigint>(2),
		payAllowance: read<bigint>(3),
		gsusdBalance: read<bigint>(4),
		gsusdAllowance: read<bigint>(5),
		isLoading: active && isLoading,
		isError: isError || (data?.some((entry) => entry.status === 'failure') ?? false),
	};
}
