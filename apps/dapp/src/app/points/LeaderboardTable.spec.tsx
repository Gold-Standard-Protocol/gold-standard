import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { TARGET_CHAIN_ID, explorerAddressUrl } from '@goldstandard/constants';
import type { PointsLeaderboardResponse } from '@goldstandard/trpc';
import { LeaderboardTable, ROWS_AT_FIRST } from './LeaderboardTable';
import { answered, failed, loading, okLeaderboard, PROGRAM, WALLET } from './testSupport';

afterEach(cleanup);

const NO_WALLET = 'none';

const view = (leaderboard: Parameters<typeof LeaderboardTable>[0]['leaderboard'], address: typeof WALLET | typeof NO_WALLET = WALLET) =>
	render(<LeaderboardTable leaderboard={leaderboard} address={address === NO_WALLET ? undefined : address} />);

describe('LeaderboardTable', () => {
	it('is a captioned table of rank, shortened wallet and points', () => {
		view(answered<PointsLeaderboardResponse>(okLeaderboard()));
		const table = screen.getByRole('table', { name: 'Wallets ranked by total points' });
		expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Rank', 'Wallet', 'Points']);
		const rows = within(table).getAllByRole('row').slice(1).map((row) => row.textContent);
		const HINT = ', on the block explorer, opens in a new tab';
		expect(rows).toEqual([`10x90f7…b906${HINT}1,234,567.89`, `20x7099…79c8${HINT}You7,887.76`, `30x3c44…93bc${HINT}0.01`]);
		// Nothing but the table's own words: no stray text beside it.
		expect(table.closest('[role="region"]')?.parentElement?.textContent).toBe(table.textContent);
		// No full address is printed.
		expect(table.textContent).not.toContain(WALLET.toLowerCase());
	});

	it('marks the connected wallet with the word You, whatever the case of the address', () => {
		view(answered<PointsLeaderboardResponse>(okLeaderboard()));
		const own = screen.getByText('You').closest('tr');
		expect(own?.getAttribute('data-own')).toBe('true');
		expect(document.querySelectorAll('tr[data-own]')).toHaveLength(1);
	});

	it('marks no row without a wallet', () => {
		view(answered<PointsLeaderboardResponse>(okLeaderboard()), NO_WALLET);
		expect(screen.queryByText('You')).toBeNull();
	});

	it('says how many wallets are shown and when the index was counted', () => {
		const { container } = view(answered<PointsLeaderboardResponse>(okLeaderboard({ participants: 240 })));
		expect(container.textContent).toContain('The first 3 of 240 wallets with points. Counted to block 4321, 14 Nov 2026, 12:00 UTC.');
	});

	it('warns when accounts may be missing', () => {
		view(answered<PointsLeaderboardResponse>(okLeaderboard({ incomplete: true })));
		expect(screen.getByText('The leaderboard may be missing some accounts.')).toBeTruthy();
	});

	it('says no wallet has points yet instead of an empty table', () => {
		view(answered<PointsLeaderboardResponse>(okLeaderboard({ entries: [], participants: 0 })));
		expect(screen.getByText('No wallet has earned points yet.')).toBeTruthy();
		expect(screen.queryByRole('table')).toBeNull();
	});

	it.each<[string, Parameters<typeof LeaderboardTable>[0]['leaderboard'], string]>([
		['recalculating', answered<PointsLeaderboardResponse>({ status: 'unavailable', program: PROGRAM, ended: false }), 'Points are being recalculated from on-chain activity. Check back shortly.'],
		['off', answered<PointsLeaderboardResponse>({ status: 'disabled' }), 'The points program is not running at present.'],
		['unreachable', failed(), 'The points service cannot be reached. Retrying.'],
	])('shows a sentence and no row when %s', (_name, leaderboard, sentence) => {
		const { container } = view(leaderboard);
		expect(screen.getByText(sentence)).toBeTruthy();
		expect(screen.queryByRole('table')).toBeNull();
		expect(container.textContent).not.toMatch(/\d/);
	});

	it('announces loading', () => {
		view(loading());
		expect(screen.getByRole('status', { name: 'Loading the leaderboard' })).toBeTruthy();
		expect(screen.getAllByRole('status')).toHaveLength(1);
	});

	it('puts the table in a named, focusable region, because a long figure scrolls sideways inside it', () => {
		view(answered<PointsLeaderboardResponse>(okLeaderboard()));
		const region = screen.getByRole('region', { name: 'Wallets ranked by total points' });
		expect(region.getAttribute('tabindex')).toBe('0');
		expect(region.className).toContain('overflow-x-auto');
		expect(region.className).toContain('focus-visible:ring-2');
		expect(within(region).getByRole('table')).toBeTruthy();
	});

	it('links each wallet to its page on the block explorer, in a new tab, as a 44px target', () => {
		view(answered<PointsLeaderboardResponse>(okLeaderboard()));
		const links = screen.getAllByRole('link');
		expect(links).toHaveLength(3);
		expect(links[1].getAttribute('href')).toBe(explorerAddressUrl(TARGET_CHAIN_ID, WALLET.toLowerCase()));
		for (const link of links) {
			expect(link.getAttribute('target')).toBe('_blank');
			expect(link.getAttribute('rel')).toBe('noopener noreferrer');
			expect(link.className).toContain('min-h-11');
			expect(link.className).toContain('focus-visible:ring-2');
		}
	});

	describe('with more rows than it opens with', () => {
		const address = (index: number): string => `0x${(index + 1).toString(16).padStart(40, '0')}`;
		const entries = Array.from({ length: 100 }, (_unused, index) => ({ rank: index + 1, address: address(index), points: `${1000 - index}.00` }));
		const long = () => answered<PointsLeaderboardResponse>(okLeaderboard({ entries, participants: 240 }));
		const rowCount = (): number => within(screen.getByRole('table')).getAllByRole('row').length - 1;

		it('opens with the first rows and a control that names how many there are', () => {
			view(long(), NO_WALLET);
			expect(rowCount()).toBe(ROWS_AT_FIRST);
			const toggle = screen.getByRole('button', { name: 'Show all 100 wallets' });
			expect(toggle.getAttribute('aria-expanded')).toBe('false');
			expect(toggle.getAttribute('aria-controls')).toBe(screen.getByRole('table').id);
		});

		it('shows every row on request and folds back again', () => {
			view(long(), NO_WALLET);
			fireEvent.click(screen.getByRole('button', { name: 'Show all 100 wallets' }));
			expect(rowCount()).toBe(100);
			const toggle = screen.getByRole('button', { name: 'Show the first 10 only' });
			expect(toggle.getAttribute('aria-expanded')).toBe('true');
			fireEvent.click(toggle);
			expect(rowCount()).toBe(ROWS_AT_FIRST);
		});

		it('keeps the connected wallet in view below the first rows, at its own rank', () => {
			render(<LeaderboardTable leaderboard={long()} address={address(41) as `0x${string}`} />);
			expect(rowCount()).toBe(ROWS_AT_FIRST + 1);
			const own = screen.getByText('You').closest('tr');
			expect(own?.querySelector('td')?.textContent).toBe('42');
		});

		it('has no control for a board that fits', () => {
			view(answered<PointsLeaderboardResponse>(okLeaderboard()));
			expect(screen.queryByRole('button')).toBeNull();
		});
	});

	it('says how ties are ranked', () => {
		view(answered<PointsLeaderboardResponse>(okLeaderboard()));
		expect(screen.getByText(/Wallets with equal points share a rank and are listed in address order\.$/)).toBeTruthy();
	});
});
