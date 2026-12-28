import type { VaultHistoryItem } from './vaultHistory';
import type { createHistoryScanner, HeldHistory, HistoryClient, HistoryScanTarget } from './vaultHistoryScan';

/**
 * The most recent blocks the page's own endpoints are asked for, about three hours of mainnet.
 * One of them refuses a request above 1,000 blocks and the other keeps recent blocks only.
 */
export const TAIL_BLOCKS = 900n;

/** How long the API may take before the history is read from the chain instead. */
export const INDEX_TIMEOUT_MS = 4_000;

export interface HistoryRoutes {
	/** The API's index of this wallet, or undefined when it has none for this build. */
	indexed: () => Promise<HeldHistory | undefined>;
	/** The page's endpoints, for the newest blocks only. */
	tail: HistoryClient;
	/** An endpoint that answers from the deployment block, and the blocks it takes per request. */
	full: { client: HistoryClient; chunk: bigint };
}

/** Rejects when `work` has not settled in time; the work itself is left to finish. */
export async function within<T>(work: Promise<T>, timeoutMs: number): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<never>((_, reject) => {
		timer = setTimeout(() => reject(new Error(`No answer within ${timeoutMs} ms`)), timeoutMs);
	});
	try {
		return await Promise.race([work, late]);
	} finally {
		clearTimeout(timer);
	}
}

/** The first attempt that succeeds; when none does, the last one's error. */
async function firstSuccess<T>(attempts: ReadonlyArray<() => Promise<T>>): Promise<T> {
	let failure: unknown;
	for (const attempt of attempts) {
		try {
			return await attempt();
		} catch (error) {
			failure = error;
		}
	}
	throw failure;
}

/**
 * One wallet's history. A feed already on the page reads only the blocks since its last scan.
 * Otherwise the API's index supplies everything but the newest blocks, which come from the chain
 * so that a confirmed transaction shows at once. When the API cannot answer or lags too far
 * behind, the whole history is read from an endpoint that keeps it.
 */
export function loadHistory(
	scanner: ReturnType<typeof createHistoryScanner>,
	routes: HistoryRoutes,
	target: HistoryScanTarget
): Promise<VaultHistoryItem[]> {
	const tail = () => scanner.scan(routes.tail, { ...target, chunk: TAIL_BLOCKS, maxSpan: TAIL_BLOCKS });
	const fromIndex = async () => {
		const held = await within(routes.indexed(), INDEX_TIMEOUT_MS);
		if (held) scanner.adopt(target, held);
		return tail();
	};
	const full = () => scanner.scan(routes.full.client, { ...target, chunk: routes.full.chunk });
	return firstSuccess(scanner.holds(target.key) ? [tail, fromIndex, full] : [fromIndex, full]);
}
