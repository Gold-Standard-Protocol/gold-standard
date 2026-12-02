import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PoolBand } from './PoolBand';

const POOL_URL = 'https://app.uniswap.org/explore/pools/ethereum/0xf153226e4e7C5e2E269Bd2668509cfcC6b003c99';
const build = vi.hoisted(() => ({ widget: false, poolUrl: undefined as string | undefined }));

vi.mock('@goldstandard/constants', async (importOriginal) => ({
	...(await importOriginal<typeof import('@goldstandard/constants')>()),
	get LIQUIDITY_WIDGET_ENABLED() {
		return build.widget;
	},
	get GSUSD_POOL_URL() {
		return build.poolUrl;
	},
}));

vi.mock('../points/pointsFlag', () => ({ POINTS_ENABLED: false }));
vi.mock('../components/Reveal', () => ({ Reveal: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));

afterEach(cleanup);

const band = (widget: boolean, poolUrl: string | undefined) => {
	build.widget = widget;
	build.poolUrl = poolUrl;
	render(
		<MemoryRouter>
			<PoolBand />
		</MemoryRouter>
	);
};

describe('PoolBand', () => {
	it('leaves for the pool on Uniswap in a build without the liquidity widget', () => {
		band(false, POOL_URL);
		const link = screen.getByRole('link', { name: /^Add liquidity\s*on Uniswap, opens in a new tab$/ });
		expect(link.getAttribute('href')).toBe(POOL_URL);
		expect(link.getAttribute('target')).toBe('_blank');
		expect(screen.queryByText('Open the pool on Uniswap')).toBeNull();
	});

	it('says where the pool is when the chain has none and the build has no widget', () => {
		band(false, undefined);
		expect(screen.queryByRole('link', { name: /Add liquidity/ })).toBeNull();
		expect(screen.getByText('The GSUSD pool is on Ethereum mainnet.')).toBeTruthy();
	});

	it('goes to the form on the Earn page in a build with the widget, and keeps a small link to Uniswap', () => {
		band(true, POOL_URL);
		const link = screen.getByRole('link', { name: 'Add liquidity' });
		expect(link.getAttribute('href')).toBe('/pool#liquidity');
		expect(link.getAttribute('target')).toBeNull();
		const pool = screen.getByRole('link', { name: 'Open the pool on Uniswap, opens in a new tab' });
		expect(pool.getAttribute('href')).toBe(POOL_URL);
		expect(pool.getAttribute('target')).toBe('_blank');
	});

	it('shows the form link alone where the chain has no pool page to open', () => {
		band(true, undefined);
		expect(screen.getByRole('link', { name: 'Add liquidity' }).getAttribute('href')).toBe('/pool#liquidity');
		expect(screen.queryByText('Open the pool on Uniswap')).toBeNull();
	});
});
