/**
 * Whether a wallet's answer to wallet_getCapabilities says it can carry out several calls as
 * one all-or-nothing transaction on this chain (EIP-5792).
 *
 * Two spellings are in use. The final standard reports `atomic.status`: "supported" for a
 * wallet that batches today (a smart account), "ready" for one that will once the user
 * accepts its upgrade prompt (MetaMask on an ordinary account). The draft reported
 * `atomicBatch.supported`, which is what Safe{Wallet} still answers. Anything else, a
 * wallet that does not know the method included, is no support: the plan then goes one
 * transaction at a time. Pure and exported for tests.
 */
export function supportsAtomicBatch(capabilities: unknown): boolean {
	if (typeof capabilities !== 'object' || capabilities === null) return false;
	const { atomic, atomicBatch } = capabilities as { atomic?: unknown; atomicBatch?: unknown };
	if (typeof atomic === 'object' && atomic !== null) {
		const status = (atomic as { status?: unknown }).status;
		if (status === 'supported' || status === 'ready') return true;
	}
	if (typeof atomicBatch === 'object' && atomicBatch !== null) {
		return (atomicBatch as { supported?: unknown }).supported === true;
	}
	return false;
}
