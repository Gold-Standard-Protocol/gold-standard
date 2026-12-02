import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PointsLeaderboardResponse } from '@goldstandard/trpc';
import { ScheduleCard } from './ScheduleCard';
import { answered, LIQUIDITY_PROGRAM, okLeaderboard, PROGRAM, START } from './testSupport';

const POOL_URL = 'https://app.uniswap.org/explore/pools/ethereum/0xf153226e4e7C5e2E269Bd2668509cfcC6b003c99';
const build = vi.hoisted(() => ({ poolUrl: undefined as string | undefined }));

// The build with the liquidity widget: the card sends the reader to the form on the Earn page.
vi.mock('@goldstandard/constants', async (importOriginal) => ({
	...(await importOriginal<typeof import('@goldstandard/constants')>()),
	LIQUIDITY_WIDGET_ENABLED: true,
	get GSUSD_POOL_URL() {
		return build.poolUrl;
	},
}));

afterEach(cleanup);

const DAY = 86_400;
const view = (program = LIQUIDITY_PROGRAM, hasPoolPage = true) => {
	build.poolUrl = hasPoolPage ? POOL_URL : undefined;
	render(
		<MemoryRouter>
			<ScheduleCard leaderboard={answered<PointsLeaderboardResponse>(okLeaderboard({ program }))} nowSeconds={START + DAY} />
		</MemoryRouter>
	);
};

describe('ScheduleCard in a build with the liquidity widget', () => {
	it('links to the form on the Earn page, in the same tab', () => {
		view();
		const link = screen.getByTestId('schedule-add-liquidity');
		expect(link.getAttribute('href')).toBe('/pool#liquidity');
		expect(link.getAttribute('target')).toBeNull();
		expect(link.textContent).toBe('Add liquidity');
	});

	it('keeps a small link to the pool on Uniswap, in a new tab', () => {
		view();
		const pool = screen.getByTestId('schedule-open-pool');
		expect(pool.getAttribute('href')).toBe(POOL_URL);
		expect(pool.getAttribute('target')).toBe('_blank');
		expect(pool.textContent).toBe('Open the pool on Uniswap, opens in a new tab');
	});

	it('shows the form link alone where the chain has no pool page', () => {
		view(LIQUIDITY_PROGRAM, false);
		expect(screen.getByTestId('schedule-add-liquidity')).toBeTruthy();
		expect(screen.queryByTestId('schedule-open-pool')).toBeNull();
	});

	it('shows neither while the program scores no liquidity', () => {
		view(PROGRAM);
		expect(screen.queryByTestId('schedule-add-liquidity')).toBeNull();
		expect(screen.queryByTestId('schedule-open-pool')).toBeNull();
	});
});
