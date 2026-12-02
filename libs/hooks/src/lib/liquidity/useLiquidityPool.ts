import { erc20Abi, zeroAddress, type Address } from 'viem';
import { useAccount, useReadContract, useReadContracts } from 'wagmi';
import {
	getLiquidityConfig,
	uniswapPositionManagerAbi,
	uniswapV3FactoryAbi,
	uniswapV3PoolAbi,
	type GoldVaultChainId,
	type LiquidityConfig,
} from '@goldstandard/constants';
import type { PoolTokens } from './band';
import { gsusdSortsFirst } from './liquidityCalls';

/** The pool as the chain describes it. Nothing here is assumed: order, decimals and spacing are all read. */
export interface LiquidityPool {
	address: Address;
	tokens: PoolTokens;
	/** The paired token's own symbol (USDC). */
	pairSymbol: string;
	sqrtPriceX96: bigint;
	/** The pool's current tick. */
	tick: number;
	tickSpacing: number;
}

/**
 *  - `off`: the build has no widget, nothing is read.
 *  - `loading`: the first answer is on its way.
 *  - `error`: a read failed; the pool is unknown.
 *  - `no-pool`: the factory has no pool for this pair at this fee tier.
 *  - `ready`: `pool` is set.
 */
export type LiquidityPoolStatus = 'off' | 'loading' | 'error' | 'no-pool' | 'ready';

/** What the wallet holds and what the position manager may move. Undefined while unread: unknown is not zero. */
export interface LiquidityWallet {
	gsusdBalance: bigint | undefined;
	pairBalance: bigint | undefined;
	gsusdAllowance: bigint | undefined;
	pairAllowance: bigint | undefined;
	/** True when one of the four could not be read. */
	isError: boolean;
}

export interface LiquidityPoolReads {
	config: LiquidityConfig | undefined;
	status: LiquidityPoolStatus;
	pool: LiquidityPool | undefined;
	wallet: LiquidityWallet;
}

/** How often the pool price and the wallet's balances are read again while the form shows them. */
const POOL_READS_INTERVAL_MS = 15_000;
/** A pool that does not exist yet may be created: the factory is asked again this often. */
const POOL_LOOKUP_STALE_MS = 60_000;

interface ReadEntry {
	status: 'success' | 'failure';
	result?: unknown;
}

const value = <T,>(entries: readonly ReadEntry[] | undefined, index: number): T | undefined => {
	const entry = entries?.[index];
	return entry?.status === 'success' ? (entry.result as T) : undefined;
};

const anyFailed = (entries: readonly ReadEntry[] | undefined): boolean => entries?.some((entry) => entry.status === 'failure') ?? false;

export interface PoolShapeInput {
	config: LiquidityConfig;
	poolAddress: Address;
	/** decimals of GSUSD, decimals and symbol of the paired token. */
	gsusdDecimals: number | undefined;
	pairDecimals: number | undefined;
	pairSymbol: string | undefined;
	slot0: readonly [bigint, number, ...unknown[]] | undefined;
	tickSpacing: number | undefined;
}

/** The pool from its raw reads, or undefined while any of them is missing. Pure and exported for tests. */
export function shapeLiquidityPool(input: PoolShapeInput): LiquidityPool | undefined {
	const { config, poolAddress, gsusdDecimals, pairDecimals, pairSymbol, slot0, tickSpacing } = input;
	if (gsusdDecimals === undefined || pairDecimals === undefined || pairSymbol === undefined) return undefined;
	if (slot0 === undefined || tickSpacing === undefined || tickSpacing <= 0) return undefined;
	const [sqrtPriceX96, tick] = slot0;
	// A pool that was created and never initialised has no price.
	if (sqrtPriceX96 <= 0n) return undefined;
	return {
		address: poolAddress,
		tokens: { gsusdIsToken0: gsusdSortsFirst(config.gsusd, config.pairToken), gsusdDecimals, pairDecimals },
		pairSymbol,
		sqrtPriceX96,
		tick,
		tickSpacing,
	};
}

/**
 * The GSUSD pool and the connected wallet's side of it: the pool's address from the factory
 * the position manager names, its price and tick spacing, both tokens' decimals, and the
 * wallet's balances and allowances to the position manager.
 */
export function useLiquidityPool(chainId: GoldVaultChainId | undefined): LiquidityPoolReads {
	const config = getLiquidityConfig(chainId);
	const { address } = useAccount();
	const on = !!config;
	const gsusd = { address: config?.gsusd, abi: erc20Abi } as const;
	const pair = { address: config?.pairToken, abi: erc20Abi } as const;

	const fixed = useReadContracts({
		contracts: [
			{ address: config?.positionManager, abi: uniswapPositionManagerAbi, functionName: 'factory' },
			{ ...gsusd, functionName: 'decimals' },
			{ ...pair, functionName: 'decimals' },
			{ ...pair, functionName: 'symbol' },
		],
		query: { enabled: on, staleTime: Infinity },
	});
	const factory = value<Address>(fixed.data, 0);

	const lookup = useReadContract({
		address: factory,
		abi: uniswapV3FactoryAbi,
		functionName: 'getPool',
		args: config ? [config.gsusd, config.pairToken, config.poolFee] : undefined,
		query: { enabled: on && !!factory, staleTime: POOL_LOOKUP_STALE_MS },
	});
	const poolAddress = lookup.data !== undefined && lookup.data !== zeroAddress ? lookup.data : undefined;

	const price = useReadContracts({
		contracts: [
			{ address: poolAddress, abi: uniswapV3PoolAbi, functionName: 'slot0' },
			{ address: poolAddress, abi: uniswapV3PoolAbi, functionName: 'tickSpacing' },
		],
		query: { enabled: on && !!poolAddress, refetchInterval: POOL_READS_INTERVAL_MS },
	});

	const held = useReadContracts({
		contracts: [
			{ ...gsusd, functionName: 'balanceOf', args: [address as Address] },
			{ ...pair, functionName: 'balanceOf', args: [address as Address] },
			{ ...gsusd, functionName: 'allowance', args: [address as Address, config?.positionManager as Address] },
			{ ...pair, functionName: 'allowance', args: [address as Address, config?.positionManager as Address] },
		],
		query: { enabled: on && !!address, refetchInterval: POOL_READS_INTERVAL_MS },
	});

	const wallet: LiquidityWallet = {
		gsusdBalance: address ? value<bigint>(held.data, 0) : undefined,
		pairBalance: address ? value<bigint>(held.data, 1) : undefined,
		gsusdAllowance: address ? value<bigint>(held.data, 2) : undefined,
		pairAllowance: address ? value<bigint>(held.data, 3) : undefined,
		isError: !!address && (held.isError || anyFailed(held.data)),
	};

	if (!config) return { config, status: 'off', pool: undefined, wallet };

	const pool = poolAddress
		? shapeLiquidityPool({
				config,
				poolAddress,
				gsusdDecimals: value<number>(fixed.data, 1),
				pairDecimals: value<number>(fixed.data, 2),
				pairSymbol: value<string>(fixed.data, 3),
				slot0: value<readonly [bigint, number, ...unknown[]]>(price.data, 0),
				tickSpacing: value<number>(price.data, 1),
			})
		: undefined;
	if (pool) return { config, status: 'ready', pool, wallet };

	const failed = fixed.isError || anyFailed(fixed.data) || lookup.isError || price.isError || anyFailed(price.data);
	if (failed) return { config, status: 'error', pool: undefined, wallet };
	if (lookup.data === zeroAddress) return { config, status: 'no-pool', pool: undefined, wallet };
	// Every read answered and there is still no pool: it exists but holds no price yet.
	if (poolAddress && price.data !== undefined) return { config, status: 'no-pool', pool: undefined, wallet };
	return { config, status: 'loading', pool: undefined, wallet };
}
