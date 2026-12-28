import type { Address } from 'viem';
import { describeError } from '../config/redact';
import { isRangeError, MIN_BLOCK_RANGE, narrowerSpan, startingSpan } from '../indexer/vaultOwnerIndexer';
import type { IndexerConfig } from '../indexer/config';
import { decodeHistoryLog } from './entry';
import type { OwnedEvent, RawHistoryLog } from './entry';
import type { HistoryStore, OwnedEntry } from './store';

/**
 * Most eth_getLogs windows one run reads. The job shares its worker with the owner index and
 * runs every minute, so a first sync on a plan with narrow windows is spread over several runs.
 */
export const MAX_WINDOWS_PER_RUN = 300;

/**
 * Blocks behind the cursor every run reads again, about 13 minutes of mainnet. The head and the
 * logs are two calls, which a load-balanced endpoint may answer from different nodes: one that
 * lags answers a range it has not reached with too few logs and no error. Whatever it left out is
 * found by a later run while the range is still inside this window. One 100-block request holds
 * the window and a minute of new blocks, so it costs nothing on a plan that narrow.
 */
export const REREAD_BLOCKS = 64n;

/** The chain reads the index makes, injectable for tests. */
export interface HistoryLogClient {
  getBlockNumber(): Promise<bigint>;
  /** The HISTORY_EVENTS of these contracts over one inclusive range. */
  getHistoryLogs(addresses: Address[], fromBlock: bigint, toBlock: bigint): Promise<readonly RawHistoryLog[]>;
  getBlockTimestamp(block: bigint): Promise<number>;
}

const withTimes = async (client: HistoryLogClient, events: readonly OwnedEvent[]): Promise<OwnedEntry[]> => {
  const blocks = [...new Set(events.map((event) => event.block))];
  const times = new Map<number, number>();
  for (const block of blocks) times.set(block, await client.getBlockTimestamp(BigInt(block)));
  return events.map(({ owner, ...event }) => ({ owner, entry: { ...event, timestamp: times.get(event.block) as number } }));
};

/**
 * Stores every wallet's vault and reserve events as they are mined, so a borrower's history is
 * read from here and not from a public endpoint, most of which refuse event logs that are more
 * than a few thousand blocks old. Resumes from its own cursor, or the deploy block on the first
 * run, stops the configured confirmations short of the head and reads REREAD_BLOCKS behind the
 * cursor again. Entries and cursor are written together after every
 * window, so a failure costs that window and the next run takes it up again. Never throws.
 */
export const indexVaultHistory = async (client: HistoryLogClient, store: HistoryStore, config: IndexerConfig): Promise<void> => {
  try {
    const [cursor, head] = await Promise.all([store.readCursor(), client.getBlockNumber()]);
    const confirmations = BigInt(config.confirmations);
    const target = head - confirmations;
    const behind = confirmations > REREAD_BLOCKS ? confirmations : REREAD_BLOCKS;
    const resumeFrom = cursor === undefined ? config.deployBlock : cursor + 1n - behind;
    const addresses = config.goldReserveAddress === undefined ? [config.goldVaultAddress] : [config.goldVaultAddress, config.goldReserveAddress];
    const sources = { vault: config.goldVaultAddress, reserve: config.goldReserveAddress };

    let next = resumeFrom > config.deployBlock ? resumeFrom : config.deployBlock;
    let covered = cursor;
    let span = startingSpan(config.maxBlockRange);
    for (let windows = 0; next <= target && windows < MAX_WINDOWS_PER_RUN; windows += 1) {
      const end = next + span - 1n < target ? next + span - 1n : target;
      const width = end - next + 1n;
      let logs: readonly RawHistoryLog[];
      try {
        logs = await client.getHistoryLogs(addresses, next, end);
      } catch (error) {
        if (width <= MIN_BLOCK_RANGE || !isRangeError(error)) throw error;
        span = narrowerSpan(width);
        console.warn(`Vault history index: eth_getLogs refused ${width} blocks from block ${next} as too wide; retrying in windows of ${span} blocks.`);
        continue;
      }
      const events = logs.map((log) => decodeHistoryLog(log, sources)).filter((event): event is OwnedEvent => event !== undefined);
      // A window re-read behind the cursor must not move it back.
      covered = covered !== undefined && covered > end ? covered : end;
      await store.commit(covered, await withTimes(client, events));
      next = end + 1n;
    }
  } catch (error) {
    // The description, never the error: viem carries the request URL, and with it the
    // provider key, in the message and as a property of its own.
    console.error('Vault history indexing stopped; the next run resumes from the stored cursor:', describeError(error));
  }
};
