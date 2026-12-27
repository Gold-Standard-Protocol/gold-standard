import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PointsAccountResponse, PointsLeaderboardResponse } from '@goldstandard/trpc';
import type { BindPhase } from './bindPhase';
import { LeaderboardTable } from './LeaderboardTable';
import { PointsSummaryCard } from './PointsSummaryCard';
import { ReferralCard } from './ReferralCard';
import { ScheduleCard } from './ScheduleCard';
import { answered, END, endedSeason, okAccount, REFERRER, runningSeason, SEASON_PROGRAM, WALLET } from './testSupport';

vi.mock('../components/ConnectButton', () => ({
	ConnectButton: () => <button type="button">Connect Wallet</button>,
}));

afterEach(cleanup);

const DAY = 86_400;
const ORIGIN = 'https://goldstandard.finance';
const SIGN = 'Sign to confirm referral';
const FINAL = 'These are the final points of this wallet.';
const board = (data: PointsLeaderboardResponse) => answered<PointsLeaderboardResponse>(data);
const account = (overrides: Parameters<typeof okAccount>[0] = {}) => answered<PointsAccountResponse>(okAccount(overrides));

describe('the summary once the program has ended', () => {
	it('says the points are final and names the total so', () => {
		render(<PointsSummaryCard address={WALLET} account={account({ final: true, asOfTimestamp: END })} ended />);
		expect(screen.getByTestId('points-ended').textContent).toBe(FINAL);
		expect(screen.getByText('Final points')).toBeTruthy();
		expect(screen.queryByText('Total points')).toBeNull();
		expect(screen.getByTestId('points-total').textContent).toBe('7,887.76');
		expect(screen.getByText('Counted to block 4321, 11 Feb 2027, 12:00 UTC.')).toBeTruthy();
	});

	it('does not call the points final while the last blocks are being confirmed', () => {
		render(<PointsSummaryCard address={WALLET} account={account({ final: false })} ended />);
		expect(screen.getByTestId('points-ended').textContent).toBe(
			'The final points of this wallet are being confirmed. Check back shortly.'
		);
		expect(screen.getByText('Total points')).toBeTruthy();
		expect(screen.queryByText('Final points')).toBeNull();
	});

	it('says a wallet earned nothing in the past tense, with no word on how to earn', () => {
		const zero = { borrow: '0.00', pool: '0.00', liquidity: '0.00', waiting: '0.00', referralBonus: '0.00', referralIncome: '0.00', total: '0.00' };
		const { container } = render(<PointsSummaryCard address={WALLET} account={account({ final: true, points: zero })} ended />);
		expect(screen.getByText('This wallet earned no points while the program ran.')).toBeTruthy();
		expect(container.textContent).not.toContain('Points accrue while');
	});

	it('is exactly as before while the program runs, with or without an end', () => {
		const running = render(<PointsSummaryCard address={WALLET} account={account()} ended={false} />);
		const html = running.container.innerHTML;
		cleanup();
		const plain = render(<PointsSummaryCard address={WALLET} account={account()} />);
		expect(plain.container.innerHTML).toBe(html);
		expect(screen.queryByTestId('points-ended')).toBeNull();
		expect(screen.getByText('Total points')).toBeTruthy();
	});
});

describe('the referral card once the program has ended', () => {
	const view = (options: { storedReferrer?: typeof REFERRER | typeof WALLET; account?: ReturnType<typeof account>; address?: typeof WALLET; phase?: BindPhase } = {}) => {
		const onConfirm = vi.fn();
		const onDismiss = vi.fn();
		const rendered = render(
			<ReferralCard
				address={'address' in options ? options.address : WALLET}
				account={options.account ?? account({ final: true })}
				storedReferrer={options.storedReferrer}
				phase={options.phase ?? { kind: 'idle' }}
				onConfirm={onConfirm}
				onDismiss={onDismiss}
				origin={ORIGIN}
				ended
			/>
		);
		return { ...rendered, onConfirm, onDismiss };
	};

	it('offers no link and no copy control, and says why', () => {
		view();
		expect(screen.getByText('The program has ended, so referral links are no longer accepted.')).toBeTruthy();
		expect(screen.queryByTestId('referral-link')).toBeNull();
		expect(screen.queryByRole('button', { name: 'Copy link' })).toBeNull();
		expect(document.body.textContent).not.toContain('/points?ref=');
		// What the link did while the program ran is still said.
		expect(screen.getByTestId('referred-wallets').textContent).toBe('2 wallets have confirmed your link.');
	});

	it('says the same without a wallet, instead of asking to connect for a link', () => {
		view({ address: undefined });
		expect(screen.getByText('The program has ended, so referral links are no longer accepted.')).toBeTruthy();
		expect(screen.queryByText('Connect a wallet to get your referral link.')).toBeNull();
	});

	it('replaces the prompt of a stored link with a sentence and a way to dismiss it', () => {
		const { onConfirm, onDismiss } = view({ storedReferrer: REFERRER });
		const sentence = screen.getByText(/The program has ended, so it can no longer be confirmed\.$/);
		expect(sentence.textContent).toBe('You arrived with a referral link from 0x3C44…93BC. The program has ended, so it can no longer be confirmed.');
		// The short address stays on one line: it used to break at its ellipsis at phone width.
		const short = within(sentence).getByText('0x3C44…93BC');
		expect(short.tagName).toBe('SPAN');
		expect(short.className).toContain('whitespace-nowrap');
		expect(screen.queryByRole('button', { name: SIGN })).toBeNull();
		expect(screen.queryByTestId('referral-prompt-referrer')).toBeNull();
		fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
		expect(onDismiss).toHaveBeenCalledTimes(1);
		expect(onConfirm).not.toHaveBeenCalled();
	});

	it('shows no prompt before the account has loaded or without a wallet either', () => {
		view({ storedReferrer: REFERRER, address: undefined });
		expect(screen.queryByRole('button', { name: SIGN })).toBeNull();
		expect(screen.getByText(/The program has ended, so it can no longer be confirmed\.$/)).toBeTruthy();
	});

	it('says a stored link is the wallet own link, not that it can no longer be confirmed', () => {
		const { container, onDismiss } = view({ storedReferrer: WALLET });
		expect(screen.getByText('This link refers to your own wallet.')).toBeTruthy();
		expect(container.textContent).not.toContain('can no longer be confirmed');
		expect(container.textContent).not.toContain('You arrived with a referral link from');
		fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
		expect(onDismiss).toHaveBeenCalledTimes(1);
	});

	it('still states a referral the wallet confirmed while the program ran', () => {
		view({ account: account({ final: true, referral: { referrer: REFERRER, boundAt: END - 40 * DAY, referredWallets: 0 } }) });
		expect(screen.getByText('Referral confirmed. This wallet was referred by 0x3C44…93BC on 2 Jan 2027, 12:00 UTC.')).toBeTruthy();
	});

	it('says a wallet confirmed none in the past tense, with no instruction to open a link', () => {
		const { container } = view();
		expect(screen.getByText('This wallet did not confirm a referral while the program ran.')).toBeTruthy();
		expect(container.textContent).not.toContain('To confirm one');
	});

	it('says so when the API refuses a confirmation that raced the end', () => {
		view({ storedReferrer: REFERRER, phase: { kind: 'rejected', reason: 'ended' } });
		expect(screen.getByRole('alert').textContent).toBe('The program has ended, so referrals are no longer accepted.');
	});
});

describe('the schedule with an end', () => {
	it('states no end a second time and no start once the API says the program ended', () => {
		// The visitor clock is still before the end: the API's word decides, not the clock.
		const { container } = render(<ScheduleCard leaderboard={board(endedSeason())} nowSeconds={END - 60} />);
		expect(screen.getByRole('heading', { name: 'How points accrued' })).toBeTruthy();
		expect(screen.queryByTestId('schedule-starts-on')).toBeNull();
		expect(screen.queryByRole('table')).toBeNull();
		expect(container.textContent).not.toMatch(/program ended/);
	});

	it('states the rates and the referral terms in the past tense once the program has ended', () => {
		const { container } = render(<ScheduleCard leaderboard={board(endedSeason())} nowSeconds={END + DAY} />);
		expect(screen.getByRole('heading', { name: 'How points accrued' })).toBeTruthy();
		expect(screen.queryByRole('heading', { name: 'How points accrue' })).toBeNull();
		expect(screen.getByTestId('schedule-rates').textContent).toBe('Stability pool deposits2points per GSUSD per dayVault debt1point per GSUSD per day');
		expect(screen.queryByTestId('schedule-add-liquidity')).toBeNull();
		expect(screen.getByText('Both were counted by the second.')).toBeTruthy();
		expect(screen.getByText(/^When a referred wallet earned points, the wallet that referred it earned 10% of them on top\./)).toBeTruthy();
		expect(container.textContent).not.toMatch(/\b(earns?|can confirm|at present)\b/);
		expect(container.textContent).not.toMatch(/program ended/);
	});

	it('keeps the present tense while the program runs', () => {
		const { container } = render(<ScheduleCard leaderboard={board(runningSeason())} nowSeconds={SEASON_PROGRAM.startTimestamp + DAY} />);
		expect(screen.getByRole('heading', { name: 'How points accrue' })).toBeTruthy();
		expect(screen.getByTestId('schedule-rates').textContent).toContain('Vault debt1point per GSUSD per day');
		expect(container.textContent).toContain('A wallet can confirm one referral and cannot change it.');
	});

	it('says the same while the scores are recalculated after the end', () => {
		render(<ScheduleCard leaderboard={board({ status: 'unavailable', program: SEASON_PROGRAM, ended: true })} nowSeconds={END + DAY} />);
		expect(screen.getByRole('heading', { name: 'How points accrued' })).toBeTruthy();
		expect(screen.getByText('Both were counted by the second.')).toBeTruthy();
	});
});

describe('the leaderboard once the program has ended', () => {
	it('says the standings are final above the table', () => {
		const { container } = render(<LeaderboardTable leaderboard={board(endedSeason())} address={WALLET} />);
		expect(screen.getByTestId('leaderboard-ended').textContent).toBe('These are the final standings.');
		expect(screen.getByRole('table', { name: 'Wallets ranked by total points' })).toBeTruthy();
		expect(container.textContent).toContain('Counted to block 4321, 11 Feb 2027, 12:00 UTC.');
		// The statement comes before the rows.
		const statement = screen.getByTestId('leaderboard-ended');
		const table = screen.getByRole('table');
		expect(statement.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
	});

	it('does not call the standings final while they are being confirmed', () => {
		render(<LeaderboardTable leaderboard={board(endedSeason({ final: false }))} address={WALLET} />);
		expect(screen.getByTestId('leaderboard-ended').textContent).toBe(
			'The final standings are being confirmed. Check back shortly.'
		);
	});

	it('says no wallet earned points, in the past tense, for an empty final board', () => {
		render(<LeaderboardTable leaderboard={board(endedSeason({ entries: [], participants: 0 }))} address={WALLET} />);
		expect(screen.getByText('No wallet earned points while the program ran.')).toBeTruthy();
		expect(screen.queryByText('No wallet has earned points yet.')).toBeNull();
	});

	it('is exactly as before while the program runs, with or without an end', () => {
		const running = render(<LeaderboardTable leaderboard={board(runningSeason())} address={WALLET} />);
		expect(screen.queryByTestId('leaderboard-ended')).toBeNull();
		const html = running.container.innerHTML;
		cleanup();
		const plain = render(<LeaderboardTable leaderboard={board(runningSeason({ program: { ...SEASON_PROGRAM, endTimestamp: null } }))} address={WALLET} />);
		expect(plain.container.innerHTML).toBe(html);
	});
});
