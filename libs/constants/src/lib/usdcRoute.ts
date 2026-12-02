import { type Address, isAddress } from 'viem';
import { type ChainId } from '@goldstandard/models';
import { uniswapQuoterV2Abi } from './abis/UniswapQuoterV2';
import { uniswapSwapRouter02Abi } from './abis/UniswapSwapRouter02';
import { contractAddressFromEnv, UNSET_ADDRESS } from './contractAddressEnv';
import { GUSD_ADDRESSES } from './goldVault';
import { GSUSD_MARKET_TOKEN_VARIABLE } from './market';
import { TARGET_CHAIN_ID } from './targetChain';

const viteEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};

// Paying with USDC: a borrower short of the GSUSD to close a vault can buy it from the
// GSUSD/USDC Uniswap v3 pool on the repay tab, without leaving the site. The dapp only ever
// BUYS GSUSD on this route; it has no screen that sells it.
//
// Dapp env, per target chain:
//   VITE_GSUSD_MARKET_TOKEN=0x...      the token GSUSD is paired with (market.ts; mainnet USDC)
//   VITE_USDC_ROUTE_ROUTER=0x...       SwapRouter02 (mainnet 0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45)
//   VITE_USDC_ROUTE_QUOTER=0x...       QuoterV2     (mainnet 0x61fFE014bA17989E743c5F6cB21bF9697530B21e)
//   VITE_USDC_ROUTE_POOL_FEE=500       fee tier of that pool in hundredths of a bip; 500 when unset
//
// These are separate from VITE_UNISWAP_ROUTER and VITE_UNISWAP_QUOTER on purpose. Those two
// switch on the swap page's market tab, which quotes GSUSD against gold and needs a
// GSUSD/PAXG pool; this route needs only the GSUSD/USDC pool, so a build can carry one
// without the other. The same Uniswap contracts serve both, so the addresses may be equal.
export const USDC_ROUTE_ROUTER_VARIABLE = 'VITE_USDC_ROUTE_ROUTER';
export const USDC_ROUTE_QUOTER_VARIABLE = 'VITE_USDC_ROUTE_QUOTER';
export const USDC_ROUTE_POOL_FEE_VARIABLE = 'VITE_USDC_ROUTE_POOL_FEE';

/** The 0.05% tier: the GSUSD/USDC pool's own, and the usual one for a pair of dollar tokens. */
export const DEFAULT_USDC_ROUTE_POOL_FEE = 500;

const KNOWN_POOL_FEES: readonly number[] = [100, 500, 3000, 10000];

/**
 * Parses VITE_USDC_ROUTE_POOL_FEE into a fee tier. Anything that is not a standard tier
 * falls back to 0.05% with a warning, as the market tab's own fee does. Pure and exported
 * for tests.
 */
export function parseUsdcRoutePoolFee(raw: string | undefined): number {
	const trimmed = raw?.trim() ?? '';
	if (trimmed === '') return DEFAULT_USDC_ROUTE_POOL_FEE;
	const parsed = Number(trimmed);
	if (KNOWN_POOL_FEES.includes(parsed)) return parsed;
	console.warn(
		`Unrecognised ${USDC_ROUTE_POOL_FEE_VARIABLE} "${raw}"; defaulting to ${DEFAULT_USDC_ROUTE_POOL_FEE} (0.05%).`
	);
	return DEFAULT_USDC_ROUTE_POOL_FEE;
}

export interface UsdcRoute {
	quoter: { readonly address: Address; readonly abi: typeof uniswapQuoterV2Abi };
	router: { readonly address: Address; readonly abi: typeof uniswapSwapRouter02Abi };
	/** The token paid in: the one GSUSD is paired with on the outside market. */
	payToken: Address;
	gsusd: Address;
	/** Fee tier in hundredths of a bip (500 = 0.05%). */
	poolFee: number;
}

export interface UsdcRouteAddresses {
	router: string | undefined;
	quoter: string | undefined;
	payToken: string | undefined;
	gsusd: string | undefined;
	poolFee: number;
}

const isSet = (address: string | undefined): address is Address =>
	address !== undefined && isAddress(address) && address.toLowerCase() !== UNSET_ADDRESS;

/**
 * The route, or undefined unless the router, the quoter, the paid token and GSUSD are all
 * real addresses and the paid token is not GSUSD itself. A build missing any one of them
 * offers no way to pay with USDC, so a page never quotes a route it cannot send. Pure and
 * exported for tests.
 */
export function resolveUsdcRoute({ router, quoter, payToken, gsusd, poolFee }: UsdcRouteAddresses): UsdcRoute | undefined {
	if (!isSet(router) || !isSet(quoter) || !isSet(payToken) || !isSet(gsusd)) return undefined;
	if (payToken.toLowerCase() === gsusd.toLowerCase()) return undefined;
	return {
		quoter: { address: quoter, abi: uniswapQuoterV2Abi },
		router: { address: router, abi: uniswapSwapRouter02Abi },
		payToken,
		gsusd,
		poolFee,
	};
}

const USDC_ROUTE: UsdcRoute | undefined = resolveUsdcRoute({
	router: contractAddressFromEnv(viteEnv, USDC_ROUTE_ROUTER_VARIABLE),
	quoter: contractAddressFromEnv(viteEnv, USDC_ROUTE_QUOTER_VARIABLE),
	payToken: contractAddressFromEnv(viteEnv, GSUSD_MARKET_TOKEN_VARIABLE),
	gsusd: GUSD_ADDRESSES[TARGET_CHAIN_ID],
	poolFee: parseUsdcRoutePoolFee(viteEnv[USDC_ROUTE_POOL_FEE_VARIABLE]),
});

/** The route for a chain: the build's own on its target chain, nothing anywhere else. */
export const getUsdcRoute = (chainId: ChainId | undefined): UsdcRoute | undefined =>
	chainId === TARGET_CHAIN_ID ? USDC_ROUTE : undefined;
