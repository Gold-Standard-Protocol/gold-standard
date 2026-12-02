import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PointsAccountResponse } from '@goldstandard/trpc';
import type { BindPhase } from './bindPhase';
import { ReferralCard } from './ReferralCard';
import { answered, failed, loading, okAccount, REFERRER, WALLET } from './testSupport';
import type { QueryView } from './usePoints';

const ORIGIN = 'https://goldstandard.finance';
const LINK = `${ORIGIN}/points?ref=${WALLET}`;
const SIGN = 'Sign to confirm referral';

interface Options {
	address?: typeof WALLET | undefined;
	account?: QueryView<PointsAccountResponse>;
	storedReferrer?: typeof REFERRER | typeof WALLET;
	replacedReferrer?: typeof REFERRER | typeof WALLET;
	phase?: BindPhase;
}

function view(options: Options = {}) {
	const onConfirm = vi.fn();
	const onDismiss = vi.fn();
	const props = {
		address: 'address' in options ? options.address : WALLET,
		account: options.account ?? answered<PointsAccountResponse>(okAccount()),
		storedReferrer: options.storedReferrer,
		replacedReferrer: options.replacedReferrer,
		phase: options.phase ?? ({ kind: 'idle' } as BindPhase),
		onConfirm,
		onDismiss,
		origin: ORIGIN,
	};
	const rendered = render(<ReferralCard {...props} />);
	return { ...rendered, onConfirm, onDismiss, props };
}

const writeText = vi.fn<(text: string) => Promise<void>>();

beforeEach(() => {
	writeText.mockReset().mockResolvedValue(undefined);
	Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
});

afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

describe('the referral link', () => {
	it('shows the connected wallet link as selectable text', () => {
		view();
		const link = screen.getByTestId('referral-link');
		expect(link.textContent).toBe(LINK);
		expect(link.className).toContain('select-all');
		expect(screen.getByTestId('referred-wallets').textContent).toBe('2 wallets have confirmed your link.');
	});

	it('copies the link, says so for two seconds and announces it politely', async () => {
		vi.useFakeTimers();
		const { container } = view();
		const live = container.querySelector('[aria-live="polite"].sr-only');
		expect(live?.textContent).toBe('');

		await act(async () => {
			fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
		});
		expect(writeText).toHaveBeenCalledWith(LINK);
		expect(screen.getByRole('button', { name: 'Link copied' })).toBeTruthy();
		expect(live?.textContent).toBe('Link copied');

		act(() => {
			vi.advanceTimersByTime(1_999);
		});
		expect(screen.getByRole('button', { name: 'Link copied' })).toBeTruthy();
		act(() => {
			vi.advanceTimersByTime(1);
		});
		expect(screen.getByRole('button', { name: 'Copy link' })).toBeTruthy();
		expect(live?.textContent).toBe('');
	});

	it('says the copy failed and how to copy by hand when the browser refuses', async () => {
		writeText.mockRejectedValue(new Error('NotAllowedError'));
		view();
		await act(async () => {
			fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
		});
		expect(screen.getByRole('alert').textContent).toBe('Copy failed. Select the link and copy it by hand.');
		expect(screen.getByRole('button', { name: 'Copy link' })).toBeTruthy();
	});

	it('fails the same way where there is no clipboard at all', async () => {
		Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
		view();
		await act(async () => {
			fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
		});
		expect(screen.getByRole('alert').textContent).toBe('Copy failed. Select the link and copy it by hand.');
	});

	it('asks for a wallet instead of a link when none is connected', () => {
		view({ address: undefined, account: loading() });
		expect(screen.getByText('Connect a wallet to get your referral link.')).toBeTruthy();
		expect(screen.queryByTestId('referral-link')).toBeNull();
		expect(screen.queryByRole('button', { name: 'Copy link' })).toBeNull();
		expect(screen.getByText('Connect a wallet to see the referral it has confirmed.')).toBeTruthy();
	});
});

describe('the signing prompt', () => {
	it('appears for a stored referrer, a connected wallet and an account with no binding', () => {
		const { container, onConfirm, onDismiss } = view({ storedReferrer: REFERRER });
		// The binding is permanent, so the prompt names the referrer in full, not shortened.
		expect(container.textContent).toContain('You arrived with a referral link from this wallet:');
		expect(screen.getByTestId('referral-prompt-referrer').textContent).toBe(REFERRER);
		expect(screen.getByTestId('referral-prompt-referrer').className).toContain('break-all');
		expect(container.textContent).toContain(
			'A wallet can confirm one referral and cannot change it, so check the address before you sign. Signing costs no gas and sends no transaction.'
		);
		expect(container.textContent).not.toContain('replaced an earlier referral link');
		fireEvent.click(screen.getByRole('button', { name: SIGN }));
		expect(onConfirm).toHaveBeenCalledWith(REFERRER);
		fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
		expect(onDismiss).toHaveBeenCalledTimes(1);
	});

	it('says so when the link took the place of an earlier one', () => {
		view({ storedReferrer: REFERRER, replacedReferrer: WALLET });
		expect(screen.getByText('This link replaced an earlier referral link from 0x7099…79C8. Only the newest link you open is kept.')).toBeTruthy();
		expect(screen.getByTestId('referral-prompt-referrer').textContent).toBe(REFERRER);
	});

	it('does not appear without a stored referrer, and says how a referral is confirmed', () => {
		view();
		expect(screen.queryByRole('button', { name: SIGN })).toBeNull();
		expect(screen.getByText(/This wallet has not confirmed a referral\./)).toBeTruthy();
	});

	it('waits for a wallet when none is connected', () => {
		const { container } = view({ address: undefined, account: loading(), storedReferrer: REFERRER });
		expect(container.textContent).toContain('You arrived with a referral link from 0x3C44…93BC. Connect a wallet to confirm it.');
		expect(screen.queryByRole('button', { name: SIGN })).toBeNull();
	});

	it.each<[string, QueryView<PointsAccountResponse>]>([
		['loading', loading()],
		['recalculating', answered<PointsAccountResponse>({ status: 'unavailable' })],
		['unreachable', failed()],
	])('waits for the account while it is %s', (_name, account) => {
		const { container } = view({ account, storedReferrer: REFERRER });
		expect(container.textContent).toContain('It can be confirmed once your points have loaded.');
		expect(screen.queryByRole('button', { name: SIGN })).toBeNull();
	});

	it('refuses the wallet own link in words, whatever the case, and offers to dismiss it', () => {
		const { onDismiss } = view({ storedReferrer: WALLET, address: WALLET.toLowerCase() as typeof WALLET });
		expect(screen.getByText('This link refers to your own wallet.')).toBeTruthy();
		expect(screen.queryByRole('button', { name: SIGN })).toBeNull();
		fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
		expect(onDismiss).toHaveBeenCalledTimes(1);
	});

	it('shows the wallet wait and locks both buttons while the wallet holds the request', () => {
		view({ storedReferrer: REFERRER, phase: { kind: 'wallet' } });
		expect(screen.getByRole('status').textContent).toBe('Waiting for your wallet. Reject in your wallet to cancel.');
		expect((screen.getByRole('button', { name: new RegExp(SIGN) }) as HTMLButtonElement).disabled).toBe(true);
		expect((screen.getByRole('button', { name: 'Dismiss' }) as HTMLButtonElement).disabled).toBe(true);
	});

	it('stays, with the reason as an alert, after a refusal or a declined request', () => {
		const declined = view({ storedReferrer: REFERRER, phase: { kind: 'declined' } });
		expect(screen.getByRole('alert').textContent).toBe('You declined the request in your wallet. Nothing was signed.');
		expect((screen.getByRole('button', { name: SIGN }) as HTMLButtonElement).disabled).toBe(false);
		declined.unmount();

		view({ storedReferrer: REFERRER, phase: { kind: 'rejected', reason: 'expired' } });
		expect(screen.getByRole('alert').textContent).toBe('The signature has expired. Sign again.');
		expect(screen.getByRole('button', { name: SIGN })).toBeTruthy();
	});
});

describe('the confirmed referral', () => {
	const bound = okAccount({ referral: { referrer: REFERRER.toLowerCase(), boundAt: 1_794_571_200, referredWallets: 0 } });

	it('states the accepted outcome once, moves focus to it and drops the prompt', () => {
		// The page forgets the stored referrer when the API accepts the signature.
		const { rerender, props } = view({ storedReferrer: REFERRER });
		screen.getByRole('button', { name: SIGN }).focus();
		rerender(<ReferralCard {...props} storedReferrer={undefined} phase={{ kind: 'bound', referrer: REFERRER }} />);
		const status = screen.getByRole('status');
		expect(status.textContent).toBe('Referral confirmed. This wallet was referred by 0x3C44…93BC.');
		expect(document.activeElement).toBe(status);
		expect(screen.queryByRole('button', { name: SIGN })).toBeNull();

		// The account then reports the binding; the outcome is still said once.
		rerender(<ReferralCard {...props} account={answered<PointsAccountResponse>(bound)} storedReferrer={undefined} phase={{ kind: 'bound', referrer: REFERRER }} />);
		expect(document.body.textContent?.match(/Referral confirmed/g)).toHaveLength(1);
	});

	it('shows the binding with its date on a later visit, and no prompt', () => {
		view({ account: answered<PointsAccountResponse>(bound) });
		expect(screen.getByText('Referral confirmed. This wallet was referred by 0x3c44…93bc on 13 Nov 2026, 12:00 UTC.')).toBeTruthy();
		expect(screen.queryByRole('button', { name: SIGN })).toBeNull();
		expect(screen.getByTestId('referred-wallets').textContent).toBe('0 wallets have confirmed your link.');
	});

	it('says a referral cannot be changed when the visitor arrives with another link', () => {
		const { onDismiss } = view({ account: answered<PointsAccountResponse>(bound), storedReferrer: WALLET, address: '0x90F79bf6EB2c4f870365E785982E1f101E93b906' as typeof WALLET });
		expect(screen.getByText('This wallet has already confirmed a referral from 0x3c44…93bc. A referral cannot be changed.')).toBeTruthy();
		expect(screen.queryByRole('button', { name: SIGN })).toBeNull();
		fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
		expect(onDismiss).toHaveBeenCalledTimes(1);
	});

	it('reports a binding the API already held in the element that takes focus, in checksummed form', () => {
		const { rerender, props } = view({ storedReferrer: REFERRER });
		screen.getByRole('button', { name: SIGN }).focus();
		// The API answers a bind with the referrer in lowercase.
		rerender(<ReferralCard {...props} storedReferrer={undefined} phase={{ kind: 'already-bound', referrer: REFERRER.toLowerCase() }} />);
		const status = screen.getByRole('status');
		expect(status.textContent).toBe('This wallet has already confirmed a referral from 0x3C44…93BC. A referral cannot be changed.');
		// Focus used to land on this element while it was empty and the sentence sat elsewhere.
		expect(document.activeElement).toBe(status);
		expect(screen.queryByRole('alert')).toBeNull();
	});
});

describe('structure', () => {
	it('uses a second level heading for the card and third level headings inside it', () => {
		view({ storedReferrer: REFERRER });
		expect(screen.getByRole('heading', { level: 2, name: 'Referral' })).toBeTruthy();
		expect(screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual(['Your referral link', 'Your referrer']);
		// Every control is a real button with a name.
		for (const button of screen.getAllByRole('button')) expect(button.textContent?.trim()).not.toBe('');
	});

	it('says why the referral cannot be read while the account is not available', () => {
		const unavailable = view({ account: answered<PointsAccountResponse>({ status: 'unavailable' }) });
		expect(screen.getByText('Points are being recalculated from on-chain activity. Check back shortly.')).toBeTruthy();
		unavailable.unmount();
		const off = view({ account: answered<PointsAccountResponse>({ status: 'disabled' }) });
		expect(screen.getByText('The points program is not running at present.')).toBeTruthy();
		off.unmount();
		view({ account: failed() });
		expect(screen.getByText('The points service cannot be reached. Retrying.')).toBeTruthy();
	});
});
