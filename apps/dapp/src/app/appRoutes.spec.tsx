import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

const TODAY = ['/', '/vault', '/vault/liquidate', '/pool', '/swap', '/redeem', '/borrow', '/earn', '/reserves', '/transparency', '/docs', '/docs/:slug', '/about', '/terms', '*'];

async function routePaths(): Promise<string[]> {
	vi.resetModules();
	const { appRoutes } = await import('./appRoutes');
	return appRoutes().map((route) => route.path);
}

afterEach(() => {
	vi.unstubAllEnvs();
});

describe('appRoutes', () => {
	// The first case imports the whole route table cold, which takes several seconds on a busy
	// machine: under a parallel workspace run it has overrun the default five second limit.
	it('is the route table of every earlier build when VITE_LEDGER_ENABLED is not set', async () => {
		expect(await routePaths()).toEqual(TODAY);
	}, 30_000);

	it.each(['false', 'TRUE', '1', ''])('has no /points route and no /ledger redirect for VITE_LEDGER_ENABLED=%j', async (value) => {
		vi.stubEnv('VITE_LEDGER_ENABLED', value);
		expect(await routePaths()).toEqual(TODAY);
	});

	it('adds /points and the /ledger redirect, and nothing else, for VITE_LEDGER_ENABLED=true', async () => {
		vi.stubEnv('VITE_LEDGER_ENABLED', 'true');
		const paths = await routePaths();
		expect(paths).toContain('/points');
		expect(paths).toContain('/ledger');
		expect(paths.filter((path) => path !== '/points' && path !== '/ledger')).toEqual(TODAY);
		// The page for an unknown address stays last.
		expect(paths[paths.length - 1]).toBe('*');
	});

	it('sends /ledger, the page the points page took the place of, to /points', async () => {
		vi.stubEnv('VITE_LEDGER_ENABLED', 'true');
		vi.resetModules();
		const { appRoutes } = await import('./appRoutes');
		const old = appRoutes().find((route) => route.path === '/ledger');
		expect(old?.element.props).toMatchObject({ to: '/points' });
	});

	it.each([
		['/borrow?receive=usdc', '/vault?receive=usdc'],
		['/earn#liquidity', '/pool#liquidity'],
		['/reserves', '/transparency'],
		['/redeem?ref=0xabc', '/swap?ref=0xabc'],
	])('sends %s to %s, with everything the link carried', async (from, to) => {
		vi.resetModules();
		const { appRoutes } = await import('./appRoutes');
		const Where = () => {
			const { pathname, search, hash } = useLocation();
			return <p>{`${pathname}${search}${hash}`}</p>;
		};
		const path = from.split(/[?#]/)[0];
		const moved = appRoutes().find((route) => route.path === path);
		render(
			<MemoryRouter initialEntries={[from]}>
				<Routes>
					<Route path={path} element={moved?.element} />
					<Route path="*" element={<Where />} />
				</Routes>
			</MemoryRouter>
		);
		expect(screen.getByText(to)).toBeTruthy();
	});
});
