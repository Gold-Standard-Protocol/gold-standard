import { useCallback, useEffect, useRef, useState } from 'react';
import type { Address, Hex } from 'viem';
import { useConnection, useSignMessage } from 'wagmi';
import { GOLD_VAULT_ADDRESSES, TARGET_CHAIN_ID } from '@goldstandard/constants';
import { buildReferralMessage } from '@goldstandard/models';
import { trpc } from '../../trpc';
import { IDLE, isSettled, phaseFromResult, type BindPhase } from './bindPhase';
import { clearPending, readPendingIssuedAt, storePending } from './refCapture';
import { allowOffChainSigning } from './safeSigning';

/** The shape the API accepts: 65 bytes for an ordinary wallet, up to 1,300 for a Safe. */
const COMPLETE_SIGNATURE = /^0x(?:[0-9a-fA-F]{2}){65,1300}$/;

const isCompleteSignature = (value: unknown): value is Hex => typeof value === 'string' && COMPLETE_SIGNATURE.test(value);

/** True when a wallet error is the visitor refusing the request (EIP-1193 code 4001). */
export function isUserRejection(error: unknown): boolean {
	let current: unknown = error;
	for (let depth = 0; depth < 6 && typeof current === 'object' && current !== null; depth += 1) {
		const { code, name, message, cause } = current as { code?: unknown; name?: unknown; message?: unknown; cause?: unknown };
		if (code === 4001 || name === 'UserRejectedRequestError') return true;
		if (typeof message === 'string' && /user rejected|user denied/i.test(message)) return true;
		current = cause;
	}
	return false;
}

export interface BindReferral {
	phase: BindPhase;
	/** Asks the wallet to sign the referral message and sends the signature to the API. */
	confirm: (referrer: Address) => Promise<void>;
	/** Returns to the prompt, for a referrer the visitor dismissed. */
	reset: () => void;
}

/**
 * The one-time referral confirmation: the wallet signs a message (no transaction), the API
 * verifies it and stores the binding. `onSettled` runs once the wallet has a binding, so the
 * page can forget the stored referrer.
 */
export function useBindReferral(wallet: Address | undefined, onSettled: () => void): BindReferral {
	const [phase, setPhase] = useState<BindPhase>(IDLE);
	const { connector } = useConnection();
	const { mutateAsync: signMessage } = useSignMessage();
	const bind = trpc.pointsRouter.bindReferral.useMutation();
	const utils = trpc.useUtils();
	// Locked synchronously: a second click before the first render must not ask the wallet twice.
	const busy = useRef(false);

	// An outcome belongs to the wallet that asked for it.
	useEffect(() => setPhase(IDLE), [wallet]);

	const request = useCallback(
		async (signer: Address, referrer: Address, vault: Address): Promise<BindPhase> => {
			if (!(await allowOffChainSigning(connector))) return { kind: 'safe-setup' };
			const nowSeconds = Math.floor(Date.now() / 1000);
			// A Safe that was still collecting owners is asked for the same message again.
			const issuedAt = readPendingIssuedAt(signer, referrer, nowSeconds) ?? nowSeconds;
			const message = buildReferralMessage({ wallet: signer, referrer, chainId: TARGET_CHAIN_ID, vault, issuedAt });

			let signature: unknown;
			try {
				signature = await signMessage({ message });
			} catch (error) {
				return { kind: isUserRejection(error) ? 'declined' : 'sign-failed' };
			}
			if (!isCompleteSignature(signature)) {
				storePending({ wallet: signer, referrer, issuedAt });
				return { kind: 'incomplete' };
			}

			setPhase({ kind: 'submitting' });
			try {
				const result = await bind.mutateAsync({ chainId: TARGET_CHAIN_ID, wallet: signer, referrer, issuedAt, signature });
				clearPending();
				return phaseFromResult(result);
			} catch {
				// The message is kept so that a Safe is not asked to collect its owners again.
				storePending({ wallet: signer, referrer, issuedAt });
				return { kind: 'unreachable' };
			}
		},
		[bind, connector, signMessage]
	);

	const confirm = useCallback(
		async (referrer: Address): Promise<void> => {
			if (busy.current || !wallet) return;
			const vault = GOLD_VAULT_ADDRESSES[TARGET_CHAIN_ID];
			if (!vault) {
				setPhase({ kind: 'rejected', reason: 'disabled' });
				return;
			}
			busy.current = true;
			setPhase({ kind: 'wallet' });
			try {
				const outcome = await request(wallet, referrer, vault);
				setPhase(outcome);
				if (isSettled(outcome)) {
					onSettled();
					await utils.pointsRouter.account.invalidate();
				}
			} finally {
				busy.current = false;
			}
		},
		[onSettled, request, utils, wallet]
	);

	const reset = useCallback(() => setPhase(IDLE), []);

	return { phase, confirm, reset };
}
