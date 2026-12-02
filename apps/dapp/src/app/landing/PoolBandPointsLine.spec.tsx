import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PointsLeaderboardResponse } from '@goldstandard/trpc';
import { answered, failed, LIQUIDITY_PROGRAM, loading, okLeaderboard, PROGRAM } from '../points/testSupport';
import { PoolBandPointsLine } from './PoolBandPointsLine';

const state = vi.hoisted(() => ({ leaderboard: undefined as unknown }));

vi.mock('../points/usePoints', () => ({
	useLeaderboard: () => state.leaderboard,
}));

afterEach(cleanup);

const line = (leaderboard: unknown): HTMLElement | null => {
	state.leaderboard = leaderboard;
	render(<PoolBandPointsLine />);
	return screen.queryByTestId('pool-band-points');
};

describe('PoolBandPointsLine', () => {
	it('states the liquidity rate the API sent, and that it is the highest when it is', () => {
		expect(line(answered<PointsLeaderboardResponse>(okLeaderboard({ program: LIQUIDITY_PROGRAM })))?.textContent).toBe(
			'Liquidity in range earns the highest rate in the points program: 5 points per dollar per day.'
		);
	});

	it('does not call a rate the highest when another matches or beats it', () => {
		const program = { ...LIQUIDITY_PROGRAM, liquidityPointsPerDollarDay: '1' };
		expect(line(answered<PointsLeaderboardResponse>(okLeaderboard({ program })))?.textContent).toBe(
			'Liquidity in range earns 1 point per dollar per day in the points program.'
		);
	});

	it('still states the rate while the scores are recalculated', () => {
		expect(line(answered<PointsLeaderboardResponse>({ status: 'unavailable', program: LIQUIDITY_PROGRAM, ended: false }))).not.toBeNull();
	});

	it.each<[string, unknown]>([
		['the API has not answered', loading()],
		['the API cannot be reached', failed()],
		['the program is off', answered<PointsLeaderboardResponse>({ status: 'disabled' })],
		['liquidity is not a source', answered<PointsLeaderboardResponse>(okLeaderboard({ program: PROGRAM }))],
		['the program has ended', answered<PointsLeaderboardResponse>(okLeaderboard({ program: LIQUIDITY_PROGRAM, ended: true, final: true }))],
	])('shows no line, and so no figure it has not read, when %s', (_name, leaderboard) => {
		expect(line(leaderboard)).toBeNull();
	});
});
