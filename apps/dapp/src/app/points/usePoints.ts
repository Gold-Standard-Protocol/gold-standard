import type { Address } from 'viem';
import { TARGET_CHAIN_ID } from '@goldstandard/constants';
import { trpc } from '../../trpc';

/** The index advances once a minute, so the page asks again at the same pace. */
const POINTS_REFETCH_MS = 60_000;

/** A placeholder for the disabled account query: tRPC needs an input even when nothing is sent. */
const NO_ADDRESS: Address = '0x0000000000000000000000000000000000000000';

/** The schedule and the leaderboard. Needs no wallet. */
export function useLeaderboard() {
	return trpc.pointsRouter.leaderboard.useQuery({ chainId: TARGET_CHAIN_ID }, { refetchInterval: POINTS_REFETCH_MS });
}

/** The points of one wallet, asked only while a wallet is connected. */
export function useAccountPoints(address: Address | undefined) {
	return trpc.pointsRouter.account.useQuery(
		{ chainId: TARGET_CHAIN_ID, address: address ?? NO_ADDRESS },
		{ enabled: Boolean(address), refetchInterval: POINTS_REFETCH_MS }
	);
}

/**
 * The state of the published record the points are computed from: its block, its size and
 * the hash of the downloadable file. Needs no wallet.
 */
export function useRecordStatus() {
	return trpc.ledgerRouter.status.useQuery({ chainId: TARGET_CHAIN_ID }, { refetchInterval: POINTS_REFETCH_MS });
}

/** What a card needs from a query: the answer, or why there is none. */
export interface QueryView<T> {
	data: T | undefined;
	isLoading: boolean;
	isError: boolean;
}
