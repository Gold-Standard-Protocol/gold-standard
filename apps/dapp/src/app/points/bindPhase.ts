import { getAddress, isAddress } from 'viem';
import type { PointsBindResult } from '@goldstandard/trpc';
import { POINTS_COPY, type BindRejectReason } from '../content/points';
import { shortAddress } from '../lib/format';

/** Where a referral confirmation stands, from the click to the answer of the API. */
export type BindPhase =
	| { kind: 'idle' }
	/** The wallet holds the signature request. */
	| { kind: 'wallet' }
	/** The signature is with the API. */
	| { kind: 'submitting' }
	| { kind: 'bound'; referrer: string }
	| { kind: 'already-bound'; referrer: string }
	| { kind: 'rejected'; reason: BindRejectReason }
	/** The visitor refused the request in the wallet. */
	| { kind: 'declined' }
	| { kind: 'sign-failed' }
	/** The wallet answered without a complete signature (a Safe that still needs owners). */
	| { kind: 'incomplete' }
	| { kind: 'safe-setup' }
	| { kind: 'unreachable' };

export const IDLE: BindPhase = { kind: 'idle' };

/** The answer of the API as a phase. */
export function phaseFromResult(result: PointsBindResult): BindPhase {
	if (result.status === 'rejected') return { kind: 'rejected', reason: result.reason };
	return { kind: result.status, referrer: result.referrer };
}

/** True once the wallet has a binding, whether this request made it or an earlier one did. */
export const isSettled = (phase: BindPhase): phase is Extract<BindPhase, { kind: 'bound' | 'already-bound' }> =>
	phase.kind === 'bound' || phase.kind === 'already-bound';

export const isBusy = (phase: BindPhase): boolean => phase.kind === 'wallet' || phase.kind === 'submitting';

export interface BindMessage {
	text: string;
	/** A success is announced politely; a refusal or a failure is an alert. */
	tone: 'success' | 'progress' | 'problem';
}

/** The address as every other place on the page shows it: checksummed, then shortened. The API answers a bind in lowercase. */
const shortChecksummed = (address: string): string => shortAddress(isAddress(address, { strict: false }) ? getAddress(address) : address);

/** The sentence a phase shows, or undefined while there is nothing to say. */
export function describePhase(phase: BindPhase): BindMessage | undefined {
	const copy = POINTS_COPY.referral;
	switch (phase.kind) {
		case 'idle':
			return undefined;
		case 'wallet':
			return { text: copy.walletWait, tone: 'progress' };
		case 'submitting':
			return { text: copy.submitting, tone: 'progress' };
		case 'bound':
			return { text: copy.bound(shortChecksummed(phase.referrer)), tone: 'success' };
		case 'already-bound':
			return { text: copy.alreadyBound(shortChecksummed(phase.referrer)), tone: 'problem' };
		case 'rejected':
			return { text: copy.reasons[phase.reason], tone: 'problem' };
		case 'declined':
			return { text: copy.declined, tone: 'problem' };
		case 'sign-failed':
			return { text: copy.signFailed, tone: 'problem' };
		case 'incomplete':
			return { text: copy.incomplete, tone: 'problem' };
		case 'safe-setup':
			return { text: copy.safeSetup, tone: 'problem' };
		case 'unreachable':
			return { text: copy.bindUnreachable, tone: 'problem' };
	}
}
