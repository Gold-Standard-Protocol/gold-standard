import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodeAbiParameters, encodeEventTopics, numberToHex, type Address } from 'viem';
import { goldVaultAbi } from '@goldstandard/constants';
import { INDEX_TIMEOUT_MS, loadHistory, TAIL_BLOCKS, type HistoryRoutes } from './loadHistory';
import type { RawLog, VaultHistoryItem } from './vaultHistory';
import { createHistoryScanner, RESCAN_DEPTH, type HeldHistory, type HistoryClient } from './vaultHistoryScan';

const ME: Address = '0x00000000000000000000000000000000000000aa';
const DEPLOY = 1_000n;
const HEAD = 300_000n;
const target = { key: 'mainnet:me', chainId: 1, user: ME, fromBlock: DEPLOY };

function mint(block: bigint, amount: bigint): RawLog {
	const [first, ...rest] = encodeEventTopics({ abi: goldVaultAbi, eventName: 'DebtMinted', args: { user: ME } }) as [`0x${string}`, ...`0x${string}`[]];
	return {
		address: '0x00000000000000000000000000000000000000ee',
		topics: [first, ...rest],
		data: encodeAbiParameters([{ type: 'uint256' }], [amount]),
		blockNumber: numberToHex(block),
		blockHash: `0x${'1'.repeat(64)}`,
		transactionHash: `0x${block.toString(16).padStart(64, '0')}`,
		transactionIndex: '0x0',
		logIndex: '0x0',
		removed: false,
	};
}

const item = (block: bigint, amount: bigint): VaultHistoryItem => ({
	kind: 'mint',
	amount,
	token: undefined,
	goldAmount: undefined,
	txHash: `0x${block.toString(16).padStart(64, '0')}`,
	blockNumber: block,
	logIndex: 0,
	timestamp: Number(block) * 12,
});

/** A chain read by two endpoints that count what they are asked for. */
function setup(indexed: HistoryRoutes['indexed'], logs: RawLog[] = [mint(1_100n, 1n), mint(HEAD - 2n, 2n)]) {
	const chain = { head: HEAD, logs };
	const endpoint = () => {
		const ranges: [bigint, bigint][] = [];
		const client: HistoryClient = {
			getBlockNumber: async () => chain.head,
			getLogs: async (from, to) => {
				ranges.push([from, to]);
				return chain.logs.filter((entry) => BigInt(entry.blockNumber ?? '0x0') >= from && BigInt(entry.blockNumber ?? '0x0') <= to);
			},
			getBlockTimestamp: async (block) => Number(block) * 12,
		};
		return { ranges, client };
	};
	const tail = endpoint();
	const full = endpoint();
	const scanner = createHistoryScanner();
	const routes: HistoryRoutes = { indexed: vi.fn(indexed), tail: tail.client, full: { client: full.client, chunk: 1_000_000n } };
	return { chain, tail, full, routes, load: async () => (await loadHistory(scanner, routes, target)).map(({ amount }) => amount) };
}

const held = (scannedTo: bigint): HeldHistory => ({ scannedTo, items: [item(1_100n, 1n)] });

afterEach(() => {
	vi.useRealTimers();
});

describe('loadHistory', () => {
	it('takes the past from the API and the newest blocks from the page endpoints', async () => {
		const { tail, full, load } = setup(async () => held(HEAD - 10n));
		// The mint two blocks below the head is not in the index yet.
		expect(await load()).toEqual([2n, 1n]);
		expect(tail.ranges).toEqual([[HEAD - 10n - RESCAN_DEPTH + 1n, HEAD]]);
		expect(full.ranges).toEqual([]);
	});

	it('asks the API once, then follows the chain', async () => {
		const { chain, routes, tail, load } = setup(async () => held(HEAD - 10n));
		await load();
		chain.head += 5n;
		chain.logs = [...chain.logs, mint(HEAD + 4n, 3n)];
		expect(await load()).toEqual([3n, 2n, 1n]);
		expect(routes.indexed).toHaveBeenCalledTimes(1);
		expect(tail.ranges).toHaveLength(2);
	});

	it('asks the API again after a sleep longer than the page endpoints can cover', async () => {
		let scannedTo = HEAD - 10n;
		const { chain, routes, full, load } = setup(async () => held(scannedTo));
		await load();
		chain.head += TAIL_BLOCKS * 3n;
		scannedTo = chain.head - 10n;
		await load();
		expect(routes.indexed).toHaveBeenCalledTimes(2);
		expect(full.ranges).toEqual([]);
	});

	it.each<[string, HistoryRoutes['indexed']]>([
		['fails', async () => Promise.reject(new Error('Failed to fetch'))],
		['has no index', async () => undefined],
		['is too far behind the chain', async () => held(HEAD - TAIL_BLOCKS)],
	])('reads the whole history from the chain when the API %s', async (_name, indexed) => {
		const { tail, full, load } = setup(indexed);
		expect(await load()).toEqual([2n, 1n]);
		expect(full.ranges.at(-1)?.[1]).toBe(HEAD);
		expect(tail.ranges).toEqual([]);
	});

	it('does not wait long for an API that never answers', async () => {
		vi.useFakeTimers();
		const { full, load } = setup(() => new Promise(() => undefined));
		const loading = load();
		await vi.advanceTimersByTimeAsync(INDEX_TIMEOUT_MS);
		expect(await loading).toEqual([2n, 1n]);
		expect(full.ranges).toEqual([[DEPLOY, HEAD]]);
	});

	it('reads the whole history when the page endpoints fail after the API answered', async () => {
		const { routes, full, load } = setup(async () => held(HEAD - 10n));
		routes.tail.getLogs = async () => Promise.reject(new Error('rate limit exceeded'));
		expect(await load()).toEqual([2n, 1n]);
		expect(full.ranges).toHaveLength(1);
	});

	it('reports the last failure when nothing answers', async () => {
		const { routes, load } = setup(async () => undefined);
		routes.full.client.getLogs = async () => Promise.reject(new Error('pruned history unavailable'));
		await expect(load()).rejects.toThrow('pruned history unavailable');
	});
});
