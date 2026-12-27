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

interface ReadEntry {
	status: 'success' | 'failure';
	result?: unknown;
}

// A failed read stays undefined. Reading it as zero would plan an approval that is not
// needed, or say the wallet holds nothing.
const read = <T,>(entries: readonly ReadEntry[] | undefined, index: number): T | undefined => {
	const entry = entries?.[index];
	return entry?.status === 'success' ? (entry.result as T) : undefined;
};

const anyFailed = (entries: readonly ReadEntry[] | undefined): boolean => entries?.some((entry) => entry.status === 'failure') ?? false;

/**
 * Everything a purchase or a sale of GSUSD is sized from: the paid token's decimals and
 * symbol, read with or without a wallet, then the wallet's balance of it and of GSUSD, and
 * the two allowances that decide whether the purchase or the sale needs its approval step.
 */
export function useUsdcRouteReads(chainId: GoldVaultChainId | undefined, enabled = true): UsdcRouteReads {
	const route = getUsdcRoute(chainId);
	const { address } = useAccount();
	const known = enabled && !!route;
	const active = known && !!address;
	const pay = { address: route?.payToken, abi: erc20Abi } as const;
	const gsusd = { address: route?.gsusd, abi: erc20Abi } as const;

	// The token's own facts need no wallet: a visitor who has not connected still sees a quote.
	const facts = useReadContracts({
		contracts: [
			{ ...pay, functionName: 'decimals' },
			{ ...pay, functionName: 'symbol' },
		],
		query: { enabled: known, staleTime: Infinity },
	});
	const held = useReadContracts({
		contracts: [
			{ ...pay, functionName: 'balanceOf', args: [address as Address] },
			{ ...pay, functionName: 'allowance', args: [address as Address, route?.router.address as Address] },
			{ ...gsusd, functionName: 'balanceOf', args: [address as Address] },
			{ ...gsusd, functionName: 'allowance', args: [address as Address, route?.router.address as Address] },
		],
		query: { enabled: active, refetchInterval: ROUTE_READS_INTERVAL_MS },
	});

	return {
		route,
		payDecimals: read<number>(facts.data, 0),
		paySymbol: read<string>(facts.data, 1),
		payBalance: address ? read<bigint>(held.data, 0) : undefined,
		payAllowance: address ? read<bigint>(held.data, 1) : undefined,
		gsusdBalance: address ? read<bigint>(held.data, 2) : undefined,
		gsusdAllowance: address ? read<bigint>(held.data, 3) : undefined,
		isLoading: (known && facts.isLoading) || (active && held.isLoading),
		isError: facts.isError || anyFailed(facts.data) || (active && (held.isError || anyFailed(held.data))),
	};
}
