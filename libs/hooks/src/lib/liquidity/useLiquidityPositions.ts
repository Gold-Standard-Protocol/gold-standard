import type { Address } from 'viem';
import { useAccount, useReadContract, useReadContracts } from 'wagmi';
import { LIQUIDITY_POSITION_SCAN_LIMIT, uniswapPositionManagerAbi, type LiquidityConfig } from '@goldstandard/constants';
import type { TickRange } from './band';
import { gsusdSortsFirst } from './liquidityCalls';

/** One Uniswap position of the wallet in the GSUSD pool. */
export interface LiquidityPosition {
	tokenId: bigint;
	range: TickRange;
	liquidity: bigint;
	/** What the position manager already holds for the owner, in the pool's token order. */
	tokensOwed0: bigint;
	tokensOwed1: bigint;
}

export interface LiquidityPositions {
	/** Undefined until the wallet's positions are read: unknown is not none. */
	positions: readonly LiquidityPosition[] | undefined;
	/** True when the wallet holds more Uniswap positions than the page looks through. */
	capped: boolean;
	/** How many positions were looked through. */
	scanned: number;
	isLoading: boolean;
	isError: boolean;
}

/** How often the list is read again while it is on screen. */
const POSITIONS_INTERVAL_MS = 30_000;

/** The row `positions(tokenId)` returns, as far as the list needs it. */
export type PositionRow = readonly [
	nonce: bigint,
	operator: Address,
	token0: Address,
	token1: Address,
	fee: number,
	tickLower: number,
	tickUpper: number,
	liquidity: bigint,
	feeGrowthInside0LastX128: bigint,
	feeGrowthInside1LastX128: bigint,
	tokensOwed0: bigint,
	tokensOwed1: bigint,
];

/**
 * The indices of the wallet's positions to look through: the last `limit` of them, newest
 * first, since a position opened here is the wallet's most recent. Pure and exported for tests.
 */
export function scanIndices(balance: bigint, limit: number = LIQUIDITY_POSITION_SCAN_LIMIT): bigint[] {
	const count = balance < BigInt(limit) ? Number(balance) : limit;
	return Array.from({ length: count }, (_, offset) => balance - 1n - BigInt(offset));
}

const sameAddress = (a: Address, b: Address): boolean => a.toLowerCase() === b.toLowerCase();

/**
 * The positions that are in the GSUSD pool and still hold something: liquidity, or tokens
 * owed. Positions in other pools are dropped, and so is one that was emptied and collected,
 * whose token stays in the wallet with nothing behind it. A position made on Uniswap itself,
 * with any range, is kept. Pure and exported for tests.
 */
export function selectPoolPositions(
	tokenIds: readonly bigint[],
	rows: readonly (PositionRow | undefined)[],
	config: Pick<LiquidityConfig, 'gsusd' | 'pairToken' | 'poolFee'>
): LiquidityPosition[] {
	const gsusdFirst = gsusdSortsFirst(config.gsusd, config.pairToken);
	const token0 = gsusdFirst ? config.gsusd : config.pairToken;
	const token1 = gsusdFirst ? config.pairToken : config.gsusd;
	return tokenIds.flatMap((tokenId, index) => {
		const row = rows[index];
		if (!row) return [];
		const [, , rowToken0, rowToken1, fee, tickLower, tickUpper, liquidity, , , tokensOwed0, tokensOwed1] = row;
		if (!sameAddress(rowToken0, token0) || !sameAddress(rowToken1, token1) || fee !== config.poolFee) return [];
		if (liquidity === 0n && tokensOwed0 === 0n && tokensOwed1 === 0n) return [];
		return [{ tokenId, range: { tickLower, tickUpper }, liquidity, tokensOwed0, tokensOwed1 }];
	});
}

/**
 * The connected wallet's positions in the GSUSD pool, read from the position manager: how
 * many positions the wallet holds, which tokens they are, and what each one is.
 */
export function useLiquidityPositions(config: LiquidityConfig | undefined): LiquidityPositions {
	const { address } = useAccount();
	const active = !!config && !!address;
	const manager = { address: config?.positionManager, abi: uniswapPositionManagerAbi } as const;

	const count = useReadContract({
		...manager,
		functionName: 'balanceOf',
		args: [address as Address],
		query: { enabled: active, refetchInterval: POSITIONS_INTERVAL_MS },
	});
	const balance = count.data;
	const indices = balance !== undefined ? scanIndices(balance) : [];

	const ids = useReadContracts({
		contracts: indices.map((index) => ({ ...manager, functionName: 'tokenOfOwnerByIndex', args: [address as Address, index] }) as const),
		query: { enabled: active && indices.length > 0 },
	});
	const idsRead = ids.data !== undefined && ids.data.every((entry) => entry.status === 'success');
	const tokenIds = idsRead ? (ids.data ?? []).map((entry) => entry.result as bigint) : [];

	const details = useReadContracts({
		contracts: tokenIds.map((tokenId) => ({ ...manager, functionName: 'positions', args: [tokenId] }) as const),
		query: { enabled: active && tokenIds.length > 0 },
	});
	const detailsRead = details.data !== undefined && details.data.every((entry) => entry.status === 'success');

	const empty = balance === 0n;
	const positions =
		config && empty
			? []
			: config && detailsRead && tokenIds.length > 0
				? selectPoolPositions(
						tokenIds,
						(details.data ?? []).map((entry) => entry.result as unknown as PositionRow),
						config
					)
				: undefined;
	const failed =
		count.isError ||
		ids.isError ||
		details.isError ||
		(ids.data !== undefined && !idsRead) ||
		(details.data !== undefined && !detailsRead);

	return {
		positions: active ? positions : undefined,
		capped: balance !== undefined && balance > BigInt(LIQUIDITY_POSITION_SCAN_LIMIT),
		scanned: indices.length,
		isLoading: active && positions === undefined && !failed,
		isError: active && positions === undefined && failed,
	};
}
