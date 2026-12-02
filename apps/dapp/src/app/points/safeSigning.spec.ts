import { describe, expect, it, vi } from 'vitest';
import { allowOffChainSigning } from './safeSigning';

describe('allowOffChainSigning', () => {
	it('asks nothing of a wallet that is not a Safe App', async () => {
		const getProvider = vi.fn();
		expect(await allowOffChainSigning({ id: 'injected', getProvider })).toBe(true);
		expect(await allowOffChainSigning(undefined)).toBe(true);
		expect(getProvider).not.toHaveBeenCalled();
	});

	it('switches a Safe to off-chain message signing before the request', async () => {
		const request = vi.fn().mockResolvedValue({ offChainSigning: true });
		expect(await allowOffChainSigning({ id: 'safe', getProvider: async () => ({ request }) })).toBe(true);
		expect(request).toHaveBeenCalledWith({ method: 'safe_setSettings', params: [{ offChainSigning: true }] });
	});

	it('refuses to go on when the Safe cannot be switched, so no signing transaction is proposed', async () => {
		const failing = { request: vi.fn().mockRejectedValue(new Error('unsupported')) };
		expect(await allowOffChainSigning({ id: 'safe', getProvider: async () => failing })).toBe(false);
		expect(await allowOffChainSigning({ id: 'safe', getProvider: async () => undefined })).toBe(false);
		expect(
			await allowOffChainSigning({
				id: 'safe',
				getProvider: async () => {
					throw new Error('no provider');
				},
			})
		).toBe(false);
	});
});
