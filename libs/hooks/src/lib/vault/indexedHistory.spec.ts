import { describe, expect, it } from 'vitest';
import type { VaultHistoryResponse } from '@goldstandard/trpc';
import { toHeldHistory } from './indexedHistory';

const VAULT = '0x00000000000000000000000000000000000000Ee' as const;
const RESERVE = '0x00000000000000000000000000000000000000Dd' as const;
const GOLD = '0x00000000000000000000000000000000000000f1' as const;
const build = { vault: VAULT, reserve: RESERVE, fromBlock: 1_000n };
const txHash = `0x${'a'.repeat(64)}` as const;

const answer = (overrides: Partial<Extract<VaultHistoryResponse, { status: 'ok' }>> = {}): VaultHistoryResponse => ({
	status: 'ok',
	vault: VAULT.toLowerCase() as `0x${string}`,
	reserve: RESERVE,
	fromBlock: '1000',
	indexedTo: '1994',
	entries: [
		{ kind: 'swap', amount: '10', token: GOLD, goldAmount: '3', txHash, block: 1_300, logIndex: 2, timestamp: 200 },
		{ kind: 'mint', amount: '9', token: null, goldAmount: null, txHash, block: 1_200, logIndex: 1, timestamp: 100 },
	],
	...overrides,
});

describe('toHeldHistory', () => {
	it('turns the answer into the items a scan would have found', () => {
		expect(toHeldHistory(answer(), build)).toEqual({
			scannedTo: 1_994n,
			items: [
				{ kind: 'swap', amount: 10n, token: GOLD, goldAmount: 3n, txHash, blockNumber: 1_300n, logIndex: 2, timestamp: 200 },
				{ kind: 'mint', amount: 9n, token: undefined, goldAmount: undefined, txHash, blockNumber: 1_200n, logIndex: 1, timestamp: 100 },
			],
		});
	});

	it.each<[string, VaultHistoryResponse]>([
		['no index', { status: 'unavailable' }],
		['another vault', answer({ vault: GOLD })],
		['another reserve', answer({ reserve: GOLD })],
		['no reserve, whose swaps would be missing', answer({ reserve: null })],
		['a start after the deployment', answer({ fromBlock: '1001' })],
	])('refuses an answer with %s', (_name, response) => {
		expect(toHeldHistory(response, build)).toBeUndefined();
	});

	it('accepts an index without a reserve from a build without one', () => {
		expect(toHeldHistory(answer({ reserve: null, entries: [] }), { ...build, reserve: undefined })).toEqual({ scannedTo: 1_994n, items: [] });
	});
});
