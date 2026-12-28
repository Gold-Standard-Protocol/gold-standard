import type { Address } from 'viem';
import type { VaultHistoryResponse } from '@goldstandard/trpc';
import type { VaultHistoryItem } from './vaultHistory';
import type { HeldHistory } from './vaultHistoryScan';

/** The contracts and first block this build reads a history from. */
export interface HistoryContracts {
	vault: Address;
	reserve: Address | undefined;
	fromBlock: bigint;
}

type Entry = Extract<VaultHistoryResponse, { status: 'ok' }>['entries'][number];

const toItem = (entry: Entry): VaultHistoryItem => ({
	kind: entry.kind,
	amount: BigInt(entry.amount),
	token: entry.token ?? undefined,
	goldAmount: entry.goldAmount === null ? undefined : BigInt(entry.goldAmount),
	txHash: entry.txHash,
	blockNumber: BigInt(entry.block),
	logIndex: entry.logIndex,
	timestamp: entry.timestamp,
});

const sameAddress = (left: string | null | undefined, right: string | null | undefined): boolean =>
	(left ?? '').toLowerCase() === (right ?? '').toLowerCase();

/**
 * The API's answer as a held history, or undefined when it is not one for this build: the index
 * is off, it follows another vault or reserve, or it starts after this build's first block. An
 * API without the reserve would leave a wallet's swaps out with nothing to say so.
 */
export function toHeldHistory(answer: VaultHistoryResponse, contracts: HistoryContracts): HeldHistory | undefined {
	if (answer.status !== 'ok') return undefined;
	const matches =
		sameAddress(answer.vault, contracts.vault) &&
		sameAddress(answer.reserve, contracts.reserve) &&
		BigInt(answer.fromBlock) <= contracts.fromBlock;
	return matches ? { scannedTo: BigInt(answer.indexedTo), items: answer.entries.map(toItem) } : undefined;
}
