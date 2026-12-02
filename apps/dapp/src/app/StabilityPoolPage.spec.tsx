import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import StabilityPoolPage from './StabilityPoolPage';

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

vi.mock('./components/Reveal', () => ({ Reveal: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock('./components/pool/PoolPositionCard', () => ({ PoolPositionCard: () => null }));
vi.mock('./components/pool/PoolActionTabs', () => ({ PoolActionTabs: () => null }));
vi.mock('./components/liquidity/LiquiditySection', () => ({ LiquiditySection: () => <section data-testid="liquidity-widget" /> }));

afterEach(cleanup);

const page = (widget: boolean, poolUrl: string | undefined) => {
	build.widget = widget;
	build.poolUrl = poolUrl;
	render(
		<MemoryRouter>
			<StabilityPoolPage />
		</MemoryRouter>
	);
};

describe('the Earn page', () => {
	it('keeps the link to Uniswap, exactly as it was, in a build without the liquidity widget', () => {
		page(false, POOL_URL);
		expect(screen.queryByTestId('liquidity-widget')).toBeNull();
		const link = screen.getByRole('link', { name: 'Add liquidity on Uniswap, opens in a new tab' });
		expect(link.getAttribute('href')).toBe(POOL_URL);
		expect(screen.getByText('The position is yours, held in your wallet. You add and remove it on Uniswap, not here.')).toBeTruthy();
		expect(screen.getByRole('link', { name: 'Read the step-by-step guide' }).getAttribute('href')).toBe('/docs/simple-guide');
	});

	it('says there is no pool to link to where the chain has none', () => {
		page(false, undefined);
		expect(screen.getByText('The GSUSD pool is on Ethereum mainnet. This build has no pool to link to.')).toBeTruthy();
	});

	it('shows the widget in place of the link in a build that carries it', () => {
		page(true, POOL_URL);
		expect(screen.getByTestId('liquidity-widget')).toBeTruthy();
		expect(screen.queryByRole('link', { name: /Add liquidity on Uniswap/ })).toBeNull();
		expect(screen.queryByText(/You add and remove it on Uniswap, not here/)).toBeNull();
	});
});
