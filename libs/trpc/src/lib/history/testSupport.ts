import type { Address, Hex } from 'viem';
import type { IndexerConfig } from '../indexer/config';
import { encodeEntry, decodeEntry } from './entry';
import type { RawHistoryLog } from './entry';
import type { HistoryStore } from './store';

export const VAULT: Address = '0x5FbDB2315678afecb367f032d93F642f64180aa3';
export const RESERVE: Address = '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512';
export const GOLD: Address = '0x00000000000000000000000000000000000000f1';
export const ALICE: Address = '0x00000000000000000000000000000000000000a1';
export const BOB: Address = '0x00000000000000000000000000000000000000b2';

export const testHistoryConfig = (overrides: Partial<IndexerConfig> = {}): IndexerConfig => ({
  rpcUrl: 'https://rpc.example.org/secret-key',
  goldVaultAddress: VAULT,
  goldReserveAddress: RESERVE,
  deployBlock: 1_000n,
  chainId: 1,
  confirmations: 6,
  ...overrides,
});

export const historyLog = (
  eventName: string,
  args: Readonly<Record<string, unknown>>,
  at: Partial<RawHistoryLog> & { blockNumber: bigint }
): RawHistoryLog => ({
  address: VAULT,
  eventName,
  args,
  logIndex: 0,
  transactionHash: `0x${at.blockNumber.toString(16).padStart(64, '0')}` as Hex,
  removed: false,
  ...at,
});

/** The store contract over plain maps, holding the same text Redis would. */
export const createMemoryHistoryStore = (): HistoryStore & { sets: Map<string, Set<string>>; cursors: bigint[] } => {
  const sets = new Map<string, Set<string>>();
  const cursors: bigint[] = [];
  return {
    sets,
    cursors,
    readCursor: async () => cursors.at(-1),
    commit: async (cursor, entries) => {
      for (const { owner, entry } of entries) sets.set(owner, new Set([...(sets.get(owner) ?? []), encodeEntry(entry)]));
      cursors.push(cursor);
    },
    read: async (owner) => ({
      cursor: cursors.at(-1),
      entries: [...(sets.get(owner.toLowerCase()) ?? [])].map(decodeEntry).sort((left, right) => right.block - left.block),
    }),
  };
};
