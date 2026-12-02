import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LedgerStatusResponse, PointsAccountResponse, PointsLeaderboardResponse } from '@goldstandard/trpc';
import PointsPage from './PointsPage';
import { REF_STORAGE_KEY } from './refCapture';
import { answered, endedSeason, LIQUIDITY_PROGRAM, loading, okAccount, okLeaderboard, okRecordStatus, PROGRAM, REFERRER, runningSeason, SEASON_PROGRAM, START, WALLET } from './testSupport';
import type { QueryView } from './usePoints';

const state = vi.hoisted(() => ({
	address: undefined as string | undefined,
	leaderboard: undefined as unknown,
	account: undefined as unknown,
	record: undefined as unknown,
	accountAsked: [] as (string | undefined)[],
	confirm: vi.fn(async () => undefined),
	reset: vi.fn(),
	onSettled: undefined as (() => void) | undefined,
}));

vi.mock('wagmi', () => ({
	useConnection: () => ({ isConnected: state.address !== undefined, address: state.address }),
}));

vi.mock('./usePoints', () => ({
	useLeaderboard: () => state.leaderboard,
	useAccountPoints: (address: string | undefined) => {
		state.accountAsked.push(address);
		return state.account;
	},
	useRecordStatus: () => state.record,
}));

vi.mock('./useBindReferral', () => ({
	useBindReferral: (_wallet: string | undefined, onSettled: () => void) => {
		state.onSettled = onSettled;
		return { phase: { kind: 'idle' }, confirm: state.confirm, reset: state.reset };
	},
}));

vi.mock('../components/Reveal', () => ({
	Reveal: ({ children }: { children: ReactNode }) => children,
}));

vi.mock('../components/ConnectButton', () => ({
	ConnectButton: () => <button type="button">Connect Wallet</button>,
}));

function Where() {
	const location = useLocation();
	return <output data-testid="where">{location.pathname + location.search}</output>;
}

const open = (entry: string) =>
	render(
		<MemoryRouter initialEntries={[entry]}>
			<PointsPage />
			<Where />
		</MemoryRouter>
	);

const SIGN = 'Sign to confirm referral';

beforeEach(() => {
	window.localStorage.clear();
	state.address = WALLET;
	state.leaderboard = answered<PointsLeaderboardResponse>(okLeaderboard()) satisfies QueryView<PointsLeaderboardResponse>;
	state.account = answered<PointsAccountResponse>(okAccount());
	state.record = answered<LedgerStatusResponse>(okRecordStatus());
	state.accountAsked = [];
	state.confirm.mockClear();
	state.reset.mockClear();
});

afterEach(cleanup);

describe('PointsPage', () => {
	it('opens with the title, the lead and the notice, then the five cards in order', () => {
		open('/points');
		expect(screen.getByRole('heading', { level: 1, name: 'Points' })).toBeTruthy();
		expect(screen.getByText(/They have no monetary value and are not redeemable\.$/)).toBeTruthy();
		expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual([
			'What points are',
			'Your points',
			'How points accrue',
			'Leaderboard',
			'Referral',
			'Check the record',
		]);
		expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
	});

	it('states what points are in plain text that is always on the page, behind no control', () => {
		const states: [unknown, unknown][] = [
			[answered<PointsLeaderboardResponse>(okLeaderboard()), answered<PointsAccountResponse>(okAccount())],
			[loading(), loading()],
			[answered<PointsLeaderboardResponse>({ status: 'disabled' }), answered<PointsAccountResponse>({ status: 'disabled' })],
			[answered<PointsLeaderboardResponse>({ status: 'unavailable', program: PROGRAM, ended: false }), answered<PointsAccountResponse>({ status: 'unavailable' })],
		];
		for (const [leaderboard, account] of states) {
			state.leaderboard = leaderboard;
			state.account = account;
			open('/points');
			const notice = screen.getByTestId('points-notice');
			expect(notice.textContent).toContain(
				'Points are a record of participation. They have no monetary value and cannot be redeemed. No token exists and none is promised.'
			);
			expect(notice.closest('details, [role="tooltip"], [role="dialog"], [hidden]')).toBeNull();
			expect(notice.querySelector('button, [aria-expanded], details')).toBeNull();
			cleanup();
		}
	});

	it('leads with what the wallet earns per day, from its balances and the rates the API sent', () => {
		state.leaderboard = answered<PointsLeaderboardResponse>(okLeaderboard({ program: LIQUIDITY_PROGRAM }));
		state.account = answered<PointsAccountResponse>(
			okAccount({ balances: { debt: '1000000000000000000000', poolDeposit: '500000000000000000000', liquidity: '2000000000000000000000' } })
		);
		open('/points');
		// 1000 x 1 + 500 x 2 + 2000 x 5.
		expect(screen.getByTestId('points-earning').textContent).toBe('12,000.00points per day');
		expect(screen.getByText('From the balances counted below. Points from wallets you referred come on top.')).toBeTruthy();
	});

	it('shows no daily figure before the start, and none it has not read while the rates are loading', () => {
		const later = Math.floor(Date.now() / 1000) + 7 * 86_400;
		state.leaderboard = answered<PointsLeaderboardResponse>(okLeaderboard({ program: { ...PROGRAM, startTimestamp: later } }));
		open('/points');
		expect(screen.queryByTestId('points-earning')).toBeNull();
		cleanup();
		state.leaderboard = loading<PointsLeaderboardResponse>();
		open('/points');
		expect(screen.queryByTestId('points-earning')).toBeNull();
		expect(screen.getAllByRole('status', { name: 'Loading the rates' }).length).toBeGreaterThan(0);
	});

	it('puts the referral card straight after the wallet card for a visitor who arrived with a link, and keeps it there', async () => {
		open(`/points?ref=${REFERRER}`);
		const order = () => screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
		expect(order()).toEqual(['What points are', 'Your points', 'Referral', 'How points accrue', 'Leaderboard', 'Check the record']);
		fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
		await waitFor(() => expect(screen.queryByRole('button', { name: SIGN })).toBeNull());
		expect(order()).toEqual(['What points are', 'Your points', 'Referral', 'How points accrue', 'Leaderboard', 'Check the record']);
	});

	it('ends with the published record and its download', () => {
		open('/points');
		expect(screen.getByRole('link', { name: 'Download the whole record (CSV)' }).getAttribute('href')).toBe('/usage-ledger.csv');
		expect(screen.getByTestId('record-clause')).toBeTruthy();
	});

	it('says nothing about liquidity anywhere on the page while the API sends no liquidity rate', () => {
		const { container } = open('/points');
		expect(container.textContent).not.toMatch(/liquidity|uniswap/i);
	});

	it('names liquidity in the lead, the breakdown and the schedule once the API sends its rate', () => {
		state.leaderboard = answered<PointsLeaderboardResponse>(okLeaderboard({ program: LIQUIDITY_PROGRAM }));
		const { container } = open('/points');
		expect(screen.getByText(/^Points record how much liquidity you provide to the GSUSD pool on Uniswap, how much GSUSD you keep in the stability pool and how much you borrow/)).toBeTruthy();
		expect(screen.getByText('Liquidity')).toBeTruthy();
		expect(container.textContent).toContain('Liquidity counted, in range');
		expect(screen.getByTestId('schedule-liquidity-rate')).toBeTruthy();
	});

	it('keeps liquidity off the page while the scores are loading, before the API has said whether it is a source', () => {
		state.leaderboard = loading<PointsLeaderboardResponse>();
		const { container } = open('/points');
		expect(container.textContent).not.toMatch(/liquidity|uniswap/i);
	});

	it('remembers a valid ?ref=, removes it from the address bar and shows the prompt', async () => {
		open(`/points?ref=${REFERRER.toLowerCase()}`);
		await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/points'));
		expect(window.localStorage.getItem(REF_STORAGE_KEY)).toContain(REFERRER);
		fireEvent.click(screen.getByRole('button', { name: SIGN }));
		expect(state.confirm).toHaveBeenCalledWith(REFERRER);
	});

	it('keeps the other parameters of the link', async () => {
		open(`/points?utm=x&ref=${REFERRER}`);
		await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/points?utm=x'));
	});

	it('ignores an invalid ?ref=, stores nothing and still cleans the address bar', async () => {
		open('/points?ref=0x1234');
		await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/points'));
		expect(window.localStorage.getItem(REF_STORAGE_KEY)).toBeNull();
		expect(screen.queryByRole('button', { name: SIGN })).toBeNull();
	});

	it('reads the remembered referrer on a later visit', () => {
		window.localStorage.setItem(REF_STORAGE_KEY, JSON.stringify({ referrer: REFERRER, storedAt: Date.now() }));
		open('/points');
		expect(screen.getByRole('button', { name: SIGN })).toBeTruthy();
	});

	it('lets a newer link replace the remembered one and says so in the prompt, with the new referrer in full', async () => {
		const EARLIER = '0x90F79bf6EB2c4f870365E785982E1f101E93b906';
		window.localStorage.setItem(REF_STORAGE_KEY, JSON.stringify({ referrer: EARLIER, storedAt: Date.now() }));
		open(`/points?ref=${REFERRER}`);
		await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/points'));
		expect(screen.getByTestId('referral-prompt-referrer').textContent).toBe(REFERRER);
		expect(screen.getByText('This link replaced an earlier referral link from 0x90F7…b906. Only the newest link you open is kept.')).toBeTruthy();
		expect(JSON.parse(window.localStorage.getItem(REF_STORAGE_KEY) ?? '{}')).toMatchObject({ referrer: REFERRER, replaced: EARLIER });
	});

	it('says nothing about a replacement on a first link', async () => {
		open(`/points?ref=${REFERRER}`);
		await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/points'));
		expect(screen.getByTestId('referral-prompt-referrer').textContent).toBe(REFERRER);
		expect(screen.queryByText(/replaced an earlier referral link/)).toBeNull();
	});

	it('keeps the referrer for the visit when the browser blocks storage', async () => {
		const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
			throw new Error('QuotaExceededError');
		});
		const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
			throw new Error('SecurityError');
		});
		try {
			open(`/points?ref=${REFERRER}`);
			await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/points'));
			expect(screen.getByRole('button', { name: SIGN })).toBeTruthy();
		} finally {
			setItem.mockRestore();
			getItem.mockRestore();
		}
	});

	it('forgets the referrer on Dismiss and when the bind settles', async () => {
		open(`/points?ref=${REFERRER}`);
		fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
		await waitFor(() => expect(screen.queryByRole('button', { name: SIGN })).toBeNull());
		expect(window.localStorage.getItem(REF_STORAGE_KEY)).toBeNull();
		expect(state.reset).toHaveBeenCalledTimes(1);
		cleanup();

		open(`/points?ref=${REFERRER}`);
		expect(screen.getByRole('button', { name: SIGN })).toBeTruthy();
		act(() => state.onSettled?.());
		await waitFor(() => expect(screen.queryByRole('button', { name: SIGN })).toBeNull());
		expect(window.localStorage.getItem(REF_STORAGE_KEY)).toBeNull();
	});

	it('forgets a stored link that names the referrer the wallet already confirmed', async () => {
		state.account = answered<PointsAccountResponse>(okAccount({ referral: { referrer: REFERRER.toLowerCase(), boundAt: START, referredWallets: 0 } }));
		open(`/points?ref=${REFERRER}`);
		await waitFor(() => expect(window.localStorage.getItem(REF_STORAGE_KEY)).toBeNull());
		expect(screen.getByText(/^Referral confirmed\. This wallet was referred by 0x3c44…93bc on/)).toBeTruthy();
		expect(screen.queryByRole('button', { name: SIGN })).toBeNull();
	});

	it('asks for no account without a wallet, and asks to connect', () => {
		state.address = undefined;
		state.account = loading();
		open(`/points?ref=${REFERRER}`);
		expect(state.accountAsked.every((address) => address === undefined)).toBe(true);
		expect(screen.getByText('Connect a wallet to see your points.')).toBeTruthy();
		expect(screen.queryByRole('button', { name: SIGN })).toBeNull();
		// The leaderboard and the schedule need no wallet.
		expect(screen.getByRole('table', { name: 'Wallets ranked by total points' })).toBeTruthy();
	});

	it('never shows a zero while the index is recalculated', () => {
		state.leaderboard = answered<PointsLeaderboardResponse>({ status: 'unavailable', program: PROGRAM, ended: false });
		state.account = answered<PointsAccountResponse>({ status: 'unavailable' });
		open('/points');
		expect(screen.getAllByText('Points are being recalculated from on-chain activity. Check back shortly.').length).toBeGreaterThanOrEqual(2);
		expect(screen.queryByTestId('points-total')).toBeNull();
		expect(document.body.textContent).not.toMatch(/\b0\.00\b/);
	});

	it('says when the program starts before it has', () => {
		const later = Math.floor(Date.now() / 1000) + 7 * 86_400;
		state.leaderboard = answered<PointsLeaderboardResponse>(okLeaderboard({ program: { ...PROGRAM, startTimestamp: later }, entries: [], participants: 0 }));
		open('/points');
		expect(screen.getAllByText(/^The program starts on \d{1,2} \w{3} \d{4}, \d{2}:\d{2} UTC\.$/)).toHaveLength(2);
	});
});

describe('PointsPage and the end of the program', () => {
	// The runner's own zone decides the local form; the UTC form is in the sentence either way.
	const UTC_END = '11 Feb 2027, 12:00 UTC';

	it('says nothing of an end for a program that has none', () => {
		open('/points');
		expect(screen.queryByTestId('points-program-end')).toBeNull();
		expect(document.body.textContent).not.toMatch(/program (ends|ended|has ended)/);
	});

	it('states when the program ends in one plain line while it runs', () => {
		state.leaderboard = answered<PointsLeaderboardResponse>(runningSeason());
		open('/points');
		const line = screen.getByTestId('points-program-end');
		expect(line.textContent).toMatch(/^The program ends on .+\.$/);
		expect(line.textContent).toContain(UTC_END);
		expect(line.tagName).toBe('P');
		// A sentence and nothing else: no timer, no live region, no animation.
		expect(line.children).toHaveLength(0);
		expect(line.getAttribute('aria-live')).toBeNull();
		expect(line.className).not.toMatch(/animate|destructive|warning|primary/);
		expect(document.body.innerHTML).not.toMatch(/season/i);
		expect(document.body.textContent).toContain('The rates can change and the program can end at any time.');
		expect(screen.queryByRole('timer')).toBeNull();
		// The rest of the page is the running page.
		expect(screen.getByTestId('referral-link')).toBeTruthy();
		expect(screen.queryByTestId('points-ended')).toBeNull();
		expect(screen.queryByTestId('leaderboard-ended')).toBeNull();
	});

	it('shows the ended state on the totals, the referral card and the leaderboard once the API says so', () => {
		state.leaderboard = answered<PointsLeaderboardResponse>(endedSeason());
		state.account = answered<PointsAccountResponse>(okAccount({ final: true }));
		open(`/points?ref=${REFERRER}`);
		const line = screen.getByTestId('points-program-end');
		expect(line.textContent).toMatch(/^The program ended on .+ Points no longer accrue\.$/);
		expect(line.textContent).toContain(UTC_END);
		expect(screen.getByTestId('points-ended').textContent).toBe('These are the final points of this wallet.');
		expect(screen.getByTestId('leaderboard-ended').textContent).toBe('These are the final standings.');
		// The dated sentence stands once on the page, and the notice no longer says the program can end.
		expect(document.body.textContent?.match(/The program ended on/g)).toHaveLength(1);
		expect(document.body.textContent).not.toContain('the program can end at any time');
		expect(document.body.textContent).toContain('give no right or entitlement of any kind.');
		// Nothing in the page source names the line by a word the copy rule keeps off the page.
		expect(document.body.innerHTML).not.toMatch(/season/i);
		expect(screen.getByText('The program has ended, so referral links are no longer accepted.')).toBeTruthy();
		expect(screen.queryByTestId('referral-link')).toBeNull();
		expect(screen.queryByRole('button', { name: 'Copy link' })).toBeNull();
		expect(screen.queryByRole('button', { name: SIGN })).toBeNull();
		expect(screen.getByText(/The program has ended, so it can no longer be confirmed\.$/)).toBeTruthy();
	});

	it('takes the end from the API, not from the visitor clock', () => {
		// The end is far in the future by this machine's clock, and the API says the program has ended.
		const far = Math.floor(Date.now() / 1000) + 400 * 86_400;
		state.leaderboard = answered<PointsLeaderboardResponse>(endedSeason({ program: { ...SEASON_PROGRAM, endTimestamp: far } }));
		open('/points');
		expect(screen.getByTestId('points-program-end').textContent).toMatch(/^The program ended on /);
		expect(screen.queryByTestId('referral-link')).toBeNull();
		cleanup();
		// And the reverse: an end already past by this clock, while the API says it still runs.
		state.leaderboard = answered<PointsLeaderboardResponse>(runningSeason({ program: { ...SEASON_PROGRAM, endTimestamp: START + 60 } }));
		open('/points');
		expect(screen.getByTestId('points-program-end').textContent).toMatch(/^The program ends on /);
		expect(screen.getByTestId('referral-link')).toBeTruthy();
	});

	it('keeps the ended state while the scores are recalculated', () => {
		state.leaderboard = answered<PointsLeaderboardResponse>({ status: 'unavailable', program: SEASON_PROGRAM, ended: true });
		state.account = answered<PointsAccountResponse>({ status: 'unavailable' });
		open('/points');
		expect(screen.getByTestId('points-program-end').textContent).toMatch(/^The program ended on /);
		expect(screen.queryByTestId('referral-link')).toBeNull();
		expect(screen.queryByTestId('points-total')).toBeNull();
	});
});
