import { type Address, isAddress } from 'viem';
import { type ChainId } from '@goldstandard/models';
import { contractAddressFromEnv, UNSET_ADDRESS } from './contractAddressEnv';
import { GUSD_ADDRESSES } from './goldVault';
import { GSUSD_MARKET_TOKEN_VARIABLE } from './market';
import { TARGET_CHAIN_ID } from './targetChain';
import { parseUsdcRoutePoolFee, USDC_ROUTE_POOL_FEE_VARIABLE } from './usdcRoute';

const viteEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};

// Adding liquidity in the app: the Earn page can open, list and remove positions in the
// GSUSD/USDC Uniswap v3 pool without leaving the site. The positions are ordinary Uniswap
// positions, held by the wallet through Uniswap's NonfungiblePositionManager.
//
// Dapp env, per target chain:
//   VITE_LP_POSITION_MANAGER=0x...   NonfungiblePositionManager (mainnet 0xC36442b4a4522E871399CD717aBDD847Ab11FE88)
//   VITE_GSUSD_MARKET_TOKEN=0x...    the token GSUSD is paired with (market.ts; mainnet USDC)
//   VITE_USDC_ROUTE_POOL_FEE=500     fee tier of that pool (usdcRoute.ts); 500 when unset
//
// The widget is on only when the position manager and the paired token are both set. It
// does not need the route's router or quoter: it never swaps. Without it the Earn page
// keeps its link to the pool's page on Uniswap.
export const LP_POSITION_MANAGER_VARIABLE = 'VITE_LP_POSITION_MANAGER';

/** A dollar price of one GSUSD as an exact fraction, so no tick is ever derived from a float. */
export interface PriceFraction {
	readonly numerator: bigint;
	readonly denominator: bigint;
}

/**
 * The one price band the widget opens positions in: one GSUSD worth between 0.995 and 1.005
 * of the paired dollar token. The lower edge is the Stability Reserve's floor, the price at
 * which the reserve buys GSUSD for gold at its minimum 0.5% spread, and the upper edge
 * mirrors it above one dollar. Liquidity outside this band would sit where the peg
 * mechanisms already trade, and would rarely fill. The ticks sent to the pool are these
 * prices rounded outward to the pool's tick spacing, so the band on-chain is never narrower.
 */
export const LIQUIDITY_BAND_LOWER: PriceFraction = { numerator: 995n, denominator: 1000n };
export const LIQUIDITY_BAND_UPPER: PriceFraction = { numerator: 1005n, denominator: 1000n };

/**
 * The lowest price a position of the paired token alone may reach and still count as waiting
 * liquidity in the points program: just under the band above rounded outward, so every such
 * position the page opens counts. The ledger applies the same figure
 * (libs/trpc/src/lib/ledger/limits.ts, WAITING_LOWEST_PRICE); a test holds the two equal.
 */
export const LIQUIDITY_WAITING_LOWEST: PriceFraction = { numerator: 994n, denominator: 1000n };

/**
 * How far the pool PRICE may move between the review and the block before a deposit or a
 * removal is refused, in basis points of price (10 = 0.10%). It is not a tolerance on the
 * token amounts: inside a band this narrow the split between the two tokens turns many times
 * faster than the price, so a tolerance on amounts would refuse almost any move. The least of
 * each token a call accepts is what the same liquidity holds at the price shifted by this
 * much, token0 at the higher price and token1 at the lower, as the Uniswap interface does.
 */
export const LIQUIDITY_PRICE_TOLERANCE_BPS = 10n;

/** The most Uniswap positions of one wallet the page looks through for positions in this pool. */
export const LIQUIDITY_POSITION_SCAN_LIMIT = 50;

export interface LiquidityConfig {
	positionManager: Address;
	gsusd: Address;
	/** The token GSUSD is paired with on the outside market. */
	pairToken: Address;
	/** Fee tier in hundredths of a bip (500 = 0.05%). */
	poolFee: number;
}

export interface LiquidityAddresses {
	positionManager: string | undefined;
	pairToken: string | undefined;
	gsusd: string | undefined;
	poolFee: number;
}

const isSet = (address: string | undefined): address is Address =>
	address !== undefined && isAddress(address) && address.toLowerCase() !== UNSET_ADDRESS;

/**
 * The widget's configuration, or undefined unless the position manager, the paired token and
 * GSUSD are all real addresses and the paired token is not GSUSD itself. Pure and exported
 * for tests.
 */
export function resolveLiquidityConfig({ positionManager, pairToken, gsusd, poolFee }: LiquidityAddresses): LiquidityConfig | undefined {
	if (!isSet(positionManager) || !isSet(pairToken) || !isSet(gsusd)) return undefined;
	if (pairToken.toLowerCase() === gsusd.toLowerCase()) return undefined;
	return { positionManager, gsusd, pairToken, poolFee };
}

const LIQUIDITY_CONFIG: LiquidityConfig | undefined = resolveLiquidityConfig({
	positionManager: contractAddressFromEnv(viteEnv, LP_POSITION_MANAGER_VARIABLE),
	pairToken: contractAddressFromEnv(viteEnv, GSUSD_MARKET_TOKEN_VARIABLE),
	gsusd: GUSD_ADDRESSES[TARGET_CHAIN_ID],
	poolFee: parseUsdcRoutePoolFee(viteEnv[USDC_ROUTE_POOL_FEE_VARIABLE]),
});

/** The widget's configuration for a chain: the build's own on its target chain, nothing anywhere else. */
export const getLiquidityConfig = (chainId: ChainId | undefined): LiquidityConfig | undefined =>
	chainId === TARGET_CHAIN_ID ? LIQUIDITY_CONFIG : undefined;

/** True in a build that carries the liquidity widget: pages link to the form in place of Uniswap. */
export const LIQUIDITY_WIDGET_ENABLED: boolean = LIQUIDITY_CONFIG !== undefined;

/** Where the form lives, for the links that used to leave for Uniswap. */
export const LIQUIDITY_FORM_PATH = '/pool#liquidity';
