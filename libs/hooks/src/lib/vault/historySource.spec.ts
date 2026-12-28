import { describe, expect, it, vi } from 'vitest';
import { HISTORY_RPC_URLS } from '@goldstandard/constants';
import { historyReads, historySource, WIDE_LOG_CHUNK, type ChainReader } from './historySource';
import { blockRanges, historyTopics } from './vaultHistory';
import { LOG_CHUNK } from './vaultHistoryScan';

const USER = '0x00000000000000000000000000000000000000aa' as const;
const VAULT = '0x00000000000000000000000000000000000000ee' as const;

function reader(head: bigint, timestamp: bigint) {
	const spies = {
		getBlockNumber: vi.fn(async () => head),
		getBlock: vi.fn(async () => ({ timestamp })),
		request: vi.fn(async () => []),
	};
	return { spies, client: spies as unknown as ChainReader };
}

describe('historySource', () => {
	it('reads mainnet history from its own endpoint, not from the one balances use', () => {
		const page = reader(1n, 1n);
		const source = historySource(1, page.client);
		expect(source.logs).not.toBe(page.client);
		expect(source.chunk).toBe(WIDE_LOG_CHUNK);
		expect(historySource(1, page.client).logs).toBe(source.logs);
	});

	it('keeps to the page client on a chain with no history endpoint', () => {
		const page = reader(1n, 1n);
		expect(historySource(11155111, page.client)).toEqual({ logs: page.client, chunk: LOG_CHUNK });
	});

	it('names only https endpoints', () => {
		for (const url of Object.values(HISTORY_RPC_URLS).flatMap((urls) => urls ?? [])) expect(new URL(url).protocol).toBe('https:');
	});

	// The first four weeks of mainnet took five requests, and one refusal lost the whole feed.
	it('covers months of mainnet in one request', () => {
		expect(blockRanges(26_505_970n, 26_734_900n, WIDE_LOG_CHUNK)).toHaveLength(1);
	});
});

describe('historyReads', () => {
	it('takes the head and the logs from the history endpoint and block times from the page', async () => {
		const logs = reader(500n, 1n);
		const page = reader(900n, 77n);
		const topics = historyTopics(USER);
		const reads = historyReads({ logs: logs.client, chunk: 10n }, page.client, { address: [VAULT], topics });

		expect(await reads.getBlockNumber()).toBe(500n);
		await reads.getLogs(16n, 32n);
		expect(logs.spies.request).toHaveBeenCalledWith({
			method: 'eth_getLogs',
			params: [{ address: [VAULT], topics, fromBlock: '0x10', toBlock: '0x20' }],
		});
		expect(await reads.getBlockTimestamp(20n)).toBe(77);
		expect(page.spies.request).not.toHaveBeenCalled();
		expect(logs.spies.getBlock).not.toHaveBeenCalled();
	});
});
