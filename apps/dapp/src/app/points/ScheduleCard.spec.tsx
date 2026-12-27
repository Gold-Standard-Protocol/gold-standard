import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { GSUSD_POOL_URL } from '@goldstandard/constants';
import type { PointsLeaderboardResponse } from '@goldstandard/trpc';
import { ScheduleCard } from './ScheduleCard';
import { answered, failed, LIQUIDITY_PROGRAM, loading, okLeaderboard, PROGRAM, START } from './testSupport';

afterEach(cleanup);

const DAY = 86_400;
const view = (leaderboard: Parameters<typeof ScheduleCard>[0]['leaderboard'], nowSeconds = START + DAY) =>
	render(<ScheduleCard leaderboard={leaderboard} nowSeconds={nowSeconds} />);

/** The rate rows as read: source, then the figure and its unit. */
const rates = (): (string | null)[] => [...screen.getByTestId('schedule-rates').querySelectorAll('dt')].map((term) => term.parentElement?.textContent ?? null);

describe('ScheduleCard', () => {
	it('states the rates and the referral terms with the numbers the API sent', () => {
		const { container } = view(answered<PointsLeaderboardResponse>(okLeaderboard()));
		expect(rates()).toEqual(['Stability pool deposits2points per GSUSD per day', 'Vault debt1point per GSUSD per day']);
		expect(screen.getByText('Both are counted by the second.')).toBeTruthy();
		expect(container.textContent).toContain(
			'When a wallet you referred earns points, you earn 10% of them on top. A referred wallet earns a 5% bonus on its own points. Both apply from the moment the referral is confirmed. A wallet can confirm one referral and cannot change it.'
		);
	});

	it('says nothing about liquidity while the source is off', () => {
		const { container } = view(answered<PointsLeaderboardResponse>(okLeaderboard()));
		expect(container.textContent).not.toMatch(/liquidity|uniswap|in range/i);
		expect(screen.queryByTestId('schedule-liquidity-rate')).toBeNull();
		expect(screen.queryByTestId('schedule-add-liquidity')).toBeNull();
	});

	it('states the two liquidity rates and what counts for each while the source is on', () => {
		view(answered<PointsLeaderboardResponse>(okLeaderboard({ program: LIQUIDITY_PROGRAM })));
		expect(rates()).toEqual([
			'Liquidity in rangeGSUSD pool on Uniswap v3The highest rate.5points per dollar per day',
			'USDC waiting below the priceThe same pool, with USDC alone3points per dollar per day',
			'Stability pool deposits2points per GSUSD per day',
			'Vault debt1point per GSUSD per day',
		]);
		// The one figure set in the accent is the rate the page leads with.
		expect(screen.getByTestId('schedule-liquidity-rate').querySelectorAll('.text-primary')).toHaveLength(1);
		expect(screen.getByTestId('schedule-rates').querySelectorAll('.text-primary')).toHaveLength(1);
		expect(
			screen.getByText(
				'A position counts at the value it holds when GSUSD trades at one dollar. Outside its range it earns nothing, with one exception: USDC alone, waiting close below the price, earns the rate shown for it.'
			)
		).toBeTruthy();
		expect(screen.getByText('All are counted by the second.')).toBeTruthy();
		expect(screen.queryByText('Both are counted by the second.')).toBeNull();
	});

	it('says nothing of waiting USDC to a reader of an API that does not score it', () => {
		view(answered<PointsLeaderboardResponse>(okLeaderboard({ program: { ...LIQUIDITY_PROGRAM, waitingPointsPerDollarDay: null } })));
		expect(screen.queryByTestId('schedule-waiting-rate')).toBeNull();
		expect(
			screen.getByText('A position counts at the value it holds when GSUSD trades at one dollar, and earns nothing while the pool price is outside its range.')
		).toBeTruthy();
	});

	it('states the liquidity rate in the past tense once the program has ended, with the number the API sent', () => {
		const program = { ...LIQUIDITY_PROGRAM, liquidityPointsPerDollarDay: '1', endTimestamp: START + DAY };
		view(answered<PointsLeaderboardResponse>(okLeaderboard({ program, ended: true, final: true })), START + 2 * DAY);
		// One point is not above the two of the stability pool, so nothing calls it the highest.
		expect(screen.getByTestId('schedule-liquidity-rate').textContent).toBe('Liquidity in rangeGSUSD pool on Uniswap v31point per dollar per day');
		expect(
			screen.getByText(
				'A position counted at the value it holds when GSUSD trades at one dollar. Outside its range it earned nothing, with one exception: USDC alone, waiting close below the price, earned the rate shown for it.'
			)
		).toBeTruthy();
		expect(screen.getByText('All were counted by the second.')).toBeTruthy();
		// Nothing accrues any more, so there is nothing to add.
		expect(screen.queryByTestId('schedule-add-liquidity')).toBeNull();
	});

	it('links to the pool on Uniswap, in a new tab, only in a build whose chain has one', () => {
		view(answered<PointsLeaderboardResponse>(okLeaderboard({ program: LIQUIDITY_PROGRAM })));
		const link = screen.queryByTestId('schedule-add-liquidity');
		if (GSUSD_POOL_URL === undefined) {
			expect(link).toBeNull();
			return;
		}
		expect(link?.getAttribute('href')).toBe(GSUSD_POOL_URL);
		expect(link?.getAttribute('target')).toBe('_blank');
		expect(link?.textContent).toBe('Add liquidity on Uniswap, opens in a new tab');
	});

	it('says when the program starts, before it has', () => {
		view(answered<PointsLeaderboardResponse>(okLeaderboard()), START - DAY);
		expect(screen.getByTestId('schedule-starts-on').textContent).toBe('The program starts on 13 Nov 2026, 12:00 UTC.');
	});

	it('says nothing about the start once the program runs or has ended', () => {
		view(answered<PointsLeaderboardResponse>(okLeaderboard()), START);
		expect(screen.queryByTestId('schedule-starts-on')).toBeNull();
		cleanup();
		view(answered<PointsLeaderboardResponse>(okLeaderboard({ program: { ...PROGRAM, endTimestamp: START + DAY }, ended: true, final: true })), START - DAY);
		expect(screen.queryByTestId('schedule-starts-on')).toBeNull();
	});

	it('shows the rates and the referral terms and nothing else: no table and no factor', () => {
		const { container } = view(answered<PointsLeaderboardResponse>(okLeaderboard({ program: LIQUIDITY_PROGRAM })));
		expect(screen.queryByRole('table')).toBeNull();
		expect(screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual(['Referrals']);
		expect(container.textContent).not.toMatch(/multiplier|\dx\b/i);
	});

	it('uses changed rates and referral terms without any change in the dapp', () => {
		const program = { ...PROGRAM, borrowPointsPerGsusdDay: '2', poolPointsPerGsusdDay: '1', referrerShareBps: 750, referredBonusBps: 250 };
		const { container } = view(answered<PointsLeaderboardResponse>(okLeaderboard({ program })));
		expect(rates()).toEqual(['Stability pool deposits1point per GSUSD per day', 'Vault debt2points per GSUSD per day']);
		expect(container.textContent).toContain('you earn 7.5% of them on top. A referred wallet earns a 2.5% bonus');
	});

	it('still shows the rates while the scores are recalculated', () => {
		view(answered<PointsLeaderboardResponse>({ status: 'unavailable', program: PROGRAM, ended: false }));
		expect(rates()).toEqual(['Stability pool deposits2points per GSUSD per day', 'Vault debt1point per GSUSD per day']);
	});

	it.each<[string, Parameters<typeof ScheduleCard>[0]['leaderboard'], string]>([
		['off', answered<PointsLeaderboardResponse>({ status: 'disabled' }), 'The points program is not running at present.'],
		['unreachable', failed(), 'The points service cannot be reached. Retrying.'],
	])('shows a sentence and no number when %s', (_name, leaderboard, sentence) => {
		const { container } = view(leaderboard);
		expect(screen.getByText(sentence)).toBeTruthy();
		expect(container.textContent).not.toMatch(/\d/);
	});

	it('announces loading', () => {
		view(loading());
		expect(screen.getByRole('status', { name: 'Loading the rates' })).toBeTruthy();
		expect(screen.getAllByRole('status')).toHaveLength(1);
	});
});
