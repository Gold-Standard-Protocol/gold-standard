import { createPublicClient, fallback, http, numberToHex, type Address, type Hex, type PublicClient } from 'viem';
import { HISTORY_RPC_URLS } from '@goldstandard/constants';
import type { RawLog } from './vaultHistory';
import { LOG_CHUNK, type HistoryClient } from './vaultHistoryScan';

/** One request covers the whole history: 1,000,000 blocks is about 139 days of mainnet. */
export const WIDE_LOG_CHUNK = 1_000_000n;

/** The client calls a history read makes. */
export type ChainReader = Pick<PublicClient, 'getBlockNumber' | 'getBlock' | 'request'>;

export interface HistorySource {
	/** Answers the head and the logs. */
	logs: ChainReader;
	/** Blocks per eth_getLogs request this endpoint accepts. */
	chunk: bigint;
}

const clients = new Map<number, ChainReader>();

/** The client for a chain's history endpoints, created on first use; undefined when it has none. */
function historyClient(chainId: number): ChainReader | undefined {
	const urls = HISTORY_RPC_URLS[chainId];
	if (!urls || urls.length === 0) return undefined;
	const existing = clients.get(chainId);
	if (existing) return existing;
	const created = createPublicClient({ transport: fallback(urls.map((url) => http(url, { retryCount: 1 })), { rank: false, retryCount: 0 }) });
	clients.set(chainId, created);
	return created;
}

/** Where a chain's event history is read from: its history endpoints, or the page's own client. */
export function historySource(chainId: number, page: ChainReader): HistorySource {
	const dedicated = historyClient(chainId);
	return dedicated ? { logs: dedicated, chunk: WIDE_LOG_CHUNK } : { logs: page, chunk: LOG_CHUNK };
}

/**
 * The three reads of a history scan. The head comes from the endpoint that answers the logs,
 * because an endpoint refuses a range that ends above its own head. Block times come from the
 * page's client, which batches them.
 */
export function historyReads(source: HistorySource, page: ChainReader, filter: { address: Address[]; topics: [Hex[], Hex] }): HistoryClient {
	return {
		getBlockNumber: () => source.logs.getBlockNumber({ cacheTime: 0 }),
		getLogs: async (from, to) =>
			(await source.logs.request({
				method: 'eth_getLogs',
				params: [{ ...filter, fromBlock: numberToHex(from), toBlock: numberToHex(to) }],
			})) as RawLog[],
		getBlockTimestamp: async (blockNumber) => Number((await page.getBlock({ blockNumber })).timestamp),
	};
}
