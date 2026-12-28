import type { Redis } from 'ioredis';
import type { Address } from 'viem';
import { KEY_NAMESPACE } from '../config/redisConfig';
import { parseCursor } from '../indexer/vaultOwnerIndexer';
import { decodeEntry, encodeEntry } from './entry';
import type { HistoryEntry } from './entry';

/** Most entries one answer holds, newest first. The dapp shows 50, so it must stay above that. */
export const MAX_READ_ENTRIES = 100;

export interface OwnedEntry {
  owner: Address;
  entry: HistoryEntry;
}

export interface StoredHistory {
  /** The block the index covers up to and including; undefined before the first commit. */
  cursor: bigint | undefined;
  /** Newest first, at most MAX_READ_ENTRIES. */
  entries: HistoryEntry[];
}

export interface HistoryStore {
  readCursor(): Promise<bigint | undefined>;
  /** Adds the entries and moves the cursor in one atomic step. Adding an entry twice keeps one. */
  commit(cursor: bigint, entries: readonly OwnedEntry[]): Promise<void>;
  read(owner: string): Promise<StoredHistory>;
}

export interface HistoryScope {
  chainId: number;
  vault: string;
  reserve: string | undefined;
  deployBlock: bigint;
}

/**
 * Every setting that decides what the index holds is part of its keys, so a change of any of
 * them starts a new index from the deploy block and never reads what an earlier one left. The
 * version stands for the events followed and the stored form: change it with either.
 */
export const historyKeyScope = (scope: HistoryScope): string =>
  [KEY_NAMESPACE, 'vault-history', 'v1', scope.chainId, scope.vault.toLowerCase(), scope.reserve?.toLowerCase() ?? 'none', scope.deployBlock].join(':');

type ExecResult = [error: Error | null, reply: unknown][] | null;

/** The replies of a transaction, or the first error in it: ioredis reports those per command. */
const repliesOf = (results: ExecResult): unknown[] => {
  if (results === null) throw new Error('the vault history transaction was discarded');
  return results.map(([error, reply]) => {
    if (error) throw error;
    return reply;
  });
};

const newestFirst = (left: HistoryEntry, right: HistoryEntry): number => right.block - left.block || right.logIndex - left.logIndex;

/**
 * One sorted set per wallet, scored by block, beside the cursor. Entries are only ever added,
 * never read back and rewritten, so two workers that overlap during a deploy cannot lose each
 * other's. The keys carry no expiry: the cursor says everything below it is stored, which
 * stops being true the moment one wallet's set is gone. Should Redis lose one anyway (eviction, a
 * partial restore), the set of wallets with a history still names it and the read fails.
 */
export const createHistoryStore = (redis: Redis, scope: string): HistoryStore => {
  const cursorKey = `${scope}:cursor`;
  const ownersKey = `${scope}:wallets`;
  const ownerKey = (owner: string): string => `${scope}:wallet:${owner.toLowerCase()}`;
  return {
    readCursor: async () => parseCursor(await redis.get(cursorKey)),

    commit: async (cursor, entries) => {
      const multi = redis.multi();
      for (const { owner, entry } of entries) {
        multi.zadd(ownerKey(owner), entry.block, encodeEntry(entry));
        multi.sadd(ownersKey, owner.toLowerCase());
      }
      multi.set(cursorKey, cursor.toString());
      repliesOf((await multi.exec()) as ExecResult);
    },

    read: async (owner) => {
      const [rawCursor, known, raw] = repliesOf(
        (await redis
          .multi()
          .get(cursorKey)
          .sismember(ownersKey, owner.toLowerCase())
          .zrevrange(ownerKey(owner), 0, MAX_READ_ENTRIES - 1)
          .exec()) as ExecResult
      );
      if (known === 1 && (raw as string[]).length === 0) throw new Error('a stored vault history is missing');
      const cursor = parseCursor(typeof rawCursor === 'string' ? rawCursor : null);
      return { cursor, entries: (raw as string[]).map(decodeEntry).sort(newestFirst) };
    },
  };
};
