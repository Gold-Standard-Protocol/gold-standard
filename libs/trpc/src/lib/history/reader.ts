import type { Address } from 'viem';
import { describeError } from '../config/redact';
import type { IndexerConfig } from '../indexer/config';
import type { HistoryEntry } from './entry';
import type { HistoryStore } from './store';

/**
 * 'ok' names what the entries were read from and the block they are complete up to, so the
 * caller can check both against its own build and read the blocks since from the chain. A first
 * sync that has not caught up is still 'ok', with a low `indexedTo`. 'unavailable' when the
 * index is off, holds nothing yet, follows another chain or cannot be read.
 */
export type VaultHistoryResponse =
  | { status: 'unavailable' }
  | {
      status: 'ok';
      vault: Address;
      /** Null when the index follows no reserve; its swaps are then missing from the entries. */
      reserve: Address | null;
      fromBlock: string;
      indexedTo: string;
      /** Newest first, capped at MAX_READ_ENTRIES. */
      entries: HistoryEntry[];
    };

export interface HistoryRuntime {
  config: IndexerConfig;
  store: HistoryStore;
}

/** Never rejects: a failure is logged and answered as unavailable. */
export const readVaultHistory = async (
  runtime: HistoryRuntime | undefined,
  chainId: number,
  owner: Address
): Promise<VaultHistoryResponse> => {
  if (runtime === undefined || runtime.config.chainId !== chainId) return { status: 'unavailable' };
  try {
    const { cursor, entries } = await runtime.store.read(owner);
    if (cursor === undefined) return { status: 'unavailable' };
    return {
      status: 'ok',
      vault: runtime.config.goldVaultAddress,
      reserve: runtime.config.goldReserveAddress ?? null,
      fromBlock: runtime.config.deployBlock.toString(),
      indexedTo: cursor.toString(),
      entries,
    };
  } catch (error) {
    console.error('Failed to read a vault history:', describeError(error));
    return { status: 'unavailable' };
  }
};
