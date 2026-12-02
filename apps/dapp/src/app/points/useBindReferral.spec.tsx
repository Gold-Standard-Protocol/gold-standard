import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { recoverMessageAddress, type Address } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { buildReferralMessage } from '@goldstandard/models';
import { PENDING_STORAGE_KEY } from './refCapture';
import { isUserRejection, useBindReferral } from './useBindReferral';

const VAULT: Address = '0x5FbDB2315678afecb367f032d93F642f64180aa3';
const REFERRER: Address = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';
// A throwaway key made for this run: the hook must send a signature the API could verify.
const signer = privateKeyToAccount(generatePrivateKey());
const WALLET = signer.address;

const mocks = vi.hoisted(() => ({
	connector: { id: 'injected', getProvider: async (): Promise<unknown> => undefined } as { id: string; getProvider: () => Promise<unknown> },
	sign: vi.fn<(args: { message: string }) => Promise<string>>(),
	bind: vi.fn(),
	invalidate: vi.fn(async () => undefined),
	vaults: {} as Record<number, string | undefined>,
}));

vi.mock('wagmi', () => ({
	useConnection: () => ({ connector: mocks.connector }),
	useSignMessage: () => ({ mutateAsync: mocks.sign }),
}));

vi.mock('../../trpc', () => ({
	trpc: {
		pointsRouter: { bindReferral: { useMutation: () => ({ mutateAsync: mocks.bind }) } },
		useUtils: () => ({ pointsRouter: { account: { invalidate: mocks.invalidate } } }),
	},
}));

vi.mock('@goldstandard/constants', () => ({
	TARGET_CHAIN_ID: 11155111,
	get GOLD_VAULT_ADDRESSES() {
		return mocks.vaults;
	},
}));

function setup(options: { wallet?: Address } = { wallet: WALLET }) {
	const onSettled = vi.fn();
	const view = renderHook(({ address }: { address: Address | undefined }) => useBindReferral(address, onSettled), {
		initialProps: { address: options.wallet },
	});
	return { ...view, onSettled };
}

beforeEach(() => {
	window.localStorage.clear();
	mocks.connector = { id: 'injected', getProvider: async () => undefined };
	mocks.vaults = { 11155111: VAULT };
	mocks.sign.mockReset().mockImplementation(({ message }) => signer.signMessage({ message }));
	mocks.bind.mockReset().mockResolvedValue({ status: 'bound', referrer: REFERRER.toLowerCase(), boundAt: 1_800_000_100 });
	mocks.invalidate.mockClear();
});

describe('useBindReferral', () => {
	it('signs the shared message and sends a signature that recovers to the wallet', async () => {
		const { result, onSettled } = setup();
		await act(() => result.current.confirm(REFERRER));

		expect(mocks.sign).toHaveBeenCalledTimes(1);
		const sent = mocks.bind.mock.calls[0][0] as { chainId: number; wallet: Address; referrer: Address; issuedAt: number; signature: `0x${string}` };
		expect(sent).toMatchObject({ chainId: 11155111, wallet: WALLET, referrer: REFERRER });
		expect(Math.abs(sent.issuedAt - Math.floor(Date.now() / 1000))).toBeLessThanOrEqual(2);
		const message = buildReferralMessage({ wallet: WALLET, referrer: REFERRER, chainId: 11155111, vault: VAULT, issuedAt: sent.issuedAt });
		expect(mocks.sign.mock.calls[0][0]).toEqual({ message });
		expect(await recoverMessageAddress({ message, signature: sent.signature })).toBe(WALLET);

		expect(result.current.phase).toEqual({ kind: 'bound', referrer: REFERRER.toLowerCase() });
		expect(onSettled).toHaveBeenCalledTimes(1);
		expect(mocks.invalidate).toHaveBeenCalledTimes(1);
	});

	it('shows the wallet wait, then the check, while the request is open', async () => {
		let release: (signature: string) => void = () => undefined;
		mocks.sign.mockImplementation(() => new Promise<string>((resolve) => (release = resolve)));
		let answer: (value: unknown) => void = () => undefined;
		mocks.bind.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
		const { result } = setup();

		let pending: Promise<void> = Promise.resolve();
		act(() => {
			pending = result.current.confirm(REFERRER);
		});
		await waitFor(() => expect(result.current.phase).toEqual({ kind: 'wallet' }));
		// A second click while the wallet is open asks for nothing more.
		await act(() => result.current.confirm(REFERRER));
		expect(mocks.sign).toHaveBeenCalledTimes(1);

		release(await signer.signMessage({ message: 'anything' }));
		await waitFor(() => expect(result.current.phase).toEqual({ kind: 'submitting' }));
		answer({ status: 'bound', referrer: REFERRER, boundAt: 1 });
		await act(() => pending);
		expect(result.current.phase.kind).toBe('bound');
	});

	it('treats an existing binding as settled too', async () => {
		mocks.bind.mockResolvedValue({ status: 'already-bound', referrer: REFERRER, boundAt: 5 });
		const { result, onSettled } = setup();
		await act(() => result.current.confirm(REFERRER));
		expect(result.current.phase).toEqual({ kind: 'already-bound', referrer: REFERRER });
		expect(onSettled).toHaveBeenCalledTimes(1);
	});

	it.each(['self-referral', 'ended', 'expired', 'bad-signature', 'cycle', 'capacity', 'disabled', 'wrong-chain', 'invalid-referrer'] as const)(
		'reports the refusal %s and keeps the referrer',
		async (reason) => {
			mocks.bind.mockResolvedValue({ status: 'rejected', reason });
			const { result, onSettled } = setup();
			await act(() => result.current.confirm(REFERRER));
			expect(result.current.phase).toEqual({ kind: 'rejected', reason });
			expect(onSettled).not.toHaveBeenCalled();
			expect(mocks.invalidate).not.toHaveBeenCalled();
		}
	);

	it('restores the prompt when the visitor declines in the wallet, and sends nothing', async () => {
		mocks.sign.mockRejectedValue(Object.assign(new Error('User rejected the request.'), { code: 4001 }));
		const { result } = setup();
		await act(() => result.current.confirm(REFERRER));
		expect(result.current.phase).toEqual({ kind: 'declined' });
		expect(mocks.bind).not.toHaveBeenCalled();
		// The lock is released: the visitor can ask again.
		mocks.sign.mockImplementation(({ message }) => signer.signMessage({ message }));
		await act(() => result.current.confirm(REFERRER));
		expect(result.current.phase.kind).toBe('bound');
	});

	it('says the wallet could not sign for any other wallet error', async () => {
		mocks.sign.mockRejectedValue(new Error('Ledger device locked'));
		const { result } = setup();
		await act(() => result.current.confirm(REFERRER));
		expect(result.current.phase).toEqual({ kind: 'sign-failed' });
	});

	it('does not send an empty signature, and asks a Safe for the same message next time', async () => {
		mocks.sign.mockResolvedValue('0x');
		const { result } = setup();
		await act(() => result.current.confirm(REFERRER));
		expect(result.current.phase).toEqual({ kind: 'incomplete' });
		expect(mocks.bind).not.toHaveBeenCalled();
		const first = mocks.sign.mock.calls[0][0].message;
		const stored = JSON.parse(window.localStorage.getItem(PENDING_STORAGE_KEY) ?? '{}') as { issuedAt: number };

		// Later, with the owners' signatures collected, the same message is requested.
		window.localStorage.setItem(PENDING_STORAGE_KEY, JSON.stringify({ wallet: WALLET, referrer: REFERRER, issuedAt: stored.issuedAt - 3_600 }));
		mocks.sign.mockImplementation(({ message }) => signer.signMessage({ message }));
		await act(() => result.current.confirm(REFERRER));
		expect(mocks.sign.mock.calls[1][0].message).toBe(first.replace(`Issued at: ${stored.issuedAt}`, `Issued at: ${stored.issuedAt - 3_600}`));
		expect((mocks.bind.mock.calls[0][0] as { issuedAt: number }).issuedAt).toBe(stored.issuedAt - 3_600);
		expect(window.localStorage.getItem(PENDING_STORAGE_KEY)).toBeNull();
	});

	it('says the service cannot be reached when the request fails, and keeps the message for a retry', async () => {
		mocks.bind.mockRejectedValue(new Error('Failed to fetch'));
		const { result, onSettled } = setup();
		await act(() => result.current.confirm(REFERRER));
		expect(result.current.phase).toEqual({ kind: 'unreachable' });
		expect(onSettled).not.toHaveBeenCalled();
		expect(window.localStorage.getItem(PENDING_STORAGE_KEY)).toContain(WALLET);
	});

	it('prepares a Safe for off-chain signing and stops when that fails', async () => {
		const request = vi.fn().mockResolvedValue(undefined);
		mocks.connector = { id: 'safe', getProvider: async () => ({ request }) };
		const { result } = setup();
		await act(() => result.current.confirm(REFERRER));
		expect(request).toHaveBeenCalledWith({ method: 'safe_setSettings', params: [{ offChainSigning: true }] });
		expect(result.current.phase.kind).toBe('bound');

		request.mockRejectedValue(new Error('unsupported'));
		mocks.sign.mockClear();
		await act(() => result.current.confirm(REFERRER));
		expect(result.current.phase).toEqual({ kind: 'safe-setup' });
		expect(mocks.sign).not.toHaveBeenCalled();
	});

	it('asks nothing without a wallet, and refuses when the build names no vault', async () => {
		const disconnected = setup({});
		await act(() => disconnected.result.current.confirm(REFERRER));
		expect(mocks.sign).not.toHaveBeenCalled();
		expect(disconnected.result.current.phase).toEqual({ kind: 'idle' });

		mocks.vaults = {};
		const { result } = setup();
		await act(() => result.current.confirm(REFERRER));
		expect(result.current.phase).toEqual({ kind: 'rejected', reason: 'disabled' });
		expect(mocks.sign).not.toHaveBeenCalled();
	});

	it('forgets an outcome when the wallet changes or the visitor dismisses', async () => {
		mocks.bind.mockResolvedValue({ status: 'rejected', reason: 'expired' });
		const { result, rerender } = setup();
		await act(() => result.current.confirm(REFERRER));
		expect(result.current.phase.kind).toBe('rejected');
		rerender({ address: REFERRER });
		expect(result.current.phase).toEqual({ kind: 'idle' });

		await act(() => result.current.confirm(WALLET));
		expect(result.current.phase.kind).toBe('rejected');
		act(() => result.current.reset());
		expect(result.current.phase).toEqual({ kind: 'idle' });
	});
});

describe('isUserRejection', () => {
	it('recognises a refusal by code, by name, by message and inside a cause', () => {
		expect(isUserRejection({ code: 4001 })).toBe(true);
		expect(isUserRejection({ name: 'UserRejectedRequestError' })).toBe(true);
		expect(isUserRejection(new Error('MetaMask Tx Signature: User denied message signature.'))).toBe(true);
		expect(isUserRejection({ message: 'wrapped', cause: { cause: { code: 4001 } } })).toBe(true);
	});

	it('does not mistake other failures for one', () => {
		expect(isUserRejection(new Error('timeout'))).toBe(false);
		expect(isUserRejection(undefined)).toBe(false);
		expect(isUserRejection('User rejected')).toBe(false);
		expect(isUserRejection({ code: -32603 })).toBe(false);
	});
});
