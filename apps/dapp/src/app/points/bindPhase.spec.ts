import { describe, expect, it } from 'vitest';
import { describePhase, IDLE, isBusy, isSettled, phaseFromResult, type BindPhase } from './bindPhase';

const REFERRER = '0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc';

describe('phaseFromResult', () => {
	it('maps each answer of the API', () => {
		expect(phaseFromResult({ status: 'bound', referrer: REFERRER, boundAt: 1 })).toEqual({ kind: 'bound', referrer: REFERRER });
		expect(phaseFromResult({ status: 'already-bound', referrer: REFERRER, boundAt: 1 })).toEqual({ kind: 'already-bound', referrer: REFERRER });
		expect(phaseFromResult({ status: 'rejected', reason: 'expired' })).toEqual({ kind: 'rejected', reason: 'expired' });
	});
});

describe('describePhase', () => {
	it('says nothing while idle', () => {
		expect(describePhase(IDLE)).toBeUndefined();
	});

	it.each<[BindPhase, string, string]>([
		[{ kind: 'wallet' }, 'Waiting for your wallet. Reject in your wallet to cancel.', 'progress'],
		[{ kind: 'submitting' }, 'Checking the signature.', 'progress'],
		[{ kind: 'bound', referrer: REFERRER }, 'Referral confirmed. This wallet was referred by 0x3C44…93BC.', 'success'],
		[{ kind: 'already-bound', referrer: REFERRER }, 'This wallet has already confirmed a referral from 0x3C44…93BC. A referral cannot be changed.', 'problem'],
		[{ kind: 'rejected', reason: 'self-referral' }, 'This link refers to your own wallet.', 'problem'],
		[{ kind: 'rejected', reason: 'expired' }, 'The signature has expired. Sign again.', 'problem'],
		[{ kind: 'rejected', reason: 'ended' }, 'The program has ended, so referrals are no longer accepted.', 'problem'],
		[{ kind: 'rejected', reason: 'bad-signature' }, 'The signature could not be verified for this wallet.', 'problem'],
		[{ kind: 'rejected', reason: 'invalid-referrer' }, 'This referral cannot be accepted.', 'problem'],
		[{ kind: 'rejected', reason: 'cycle' }, 'This referral cannot be accepted.', 'problem'],
		[{ kind: 'rejected', reason: 'wrong-chain' }, 'This referral cannot be accepted.', 'problem'],
		[{ kind: 'rejected', reason: 'disabled' }, 'Referrals are not being accepted at present.', 'problem'],
		[{ kind: 'rejected', reason: 'capacity' }, 'Referrals are not being accepted at present.', 'problem'],
		[{ kind: 'declined' }, 'You declined the request in your wallet. Nothing was signed.', 'problem'],
		[{ kind: 'sign-failed' }, 'The wallet could not sign the message. Try again.', 'problem'],
		[{ kind: 'unreachable' }, 'The points service cannot be reached, so the referral was not confirmed. Try again.', 'problem'],
	])('describes %j', (phase, text, tone) => {
		expect(describePhase(phase)).toEqual({ text, tone });
	});

	it('explains a wallet that returned no complete signature and a Safe that could not be prepared', () => {
		expect(describePhase({ kind: 'incomplete' })?.text).toContain('has not returned a complete signature yet');
		expect(describePhase({ kind: 'safe-setup' })?.text).toContain('nothing was requested');
	});
});

describe('phase predicates', () => {
	it('knows when the wallet or the API is being waited on', () => {
		expect(isBusy({ kind: 'wallet' })).toBe(true);
		expect(isBusy({ kind: 'submitting' })).toBe(true);
		expect(isBusy(IDLE)).toBe(false);
		expect(isBusy({ kind: 'declined' })).toBe(false);
	});

	it('knows when the wallet has a binding', () => {
		expect(isSettled({ kind: 'bound', referrer: REFERRER })).toBe(true);
		expect(isSettled({ kind: 'already-bound', referrer: REFERRER })).toBe(true);
		expect(isSettled({ kind: 'rejected', reason: 'expired' })).toBe(false);
	});
});
