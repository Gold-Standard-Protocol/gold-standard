/** The part of a wallet connector this module uses. */
export interface SigningConnector {
	id: string;
	getProvider: () => Promise<unknown>;
}

interface RequestingProvider {
	request: (args: { method: string; params?: unknown }) => Promise<unknown>;
}

const canRequest = (provider: unknown): provider is RequestingProvider =>
	typeof provider === 'object' && provider !== null && typeof (provider as { request?: unknown }).request === 'function';

/**
 * A Safe opened as a Safe App answers a message request by proposing an on-chain signing
 * transaction unless it is told to collect the owners' signatures off-chain. The referral
 * prompt says no transaction is sent, so the setting is switched on before the request and
 * the request is not made when that fails. Every other wallet needs nothing.
 */
export async function allowOffChainSigning(connector: SigningConnector | undefined): Promise<boolean> {
	if (connector?.id !== 'safe') return true;
	try {
		const provider = await connector.getProvider();
		if (!canRequest(provider)) return false;
		await provider.request({ method: 'safe_setSettings', params: [{ offChainSigning: true }] });
		return true;
	} catch {
		return false;
	}
}
