import { fireEvent, render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import { BuyGsusdToClose } from './BuyGsusdToClose';

const E18 = 10n ** 18n;
const USDC = 10n ** 6n;
const ACCOUNT = '0x00000000000000000000000000000000000000aa';
const DEBT = 1_000n * E18;

const world = vi.hoisted(() => ({
	routeOn: true,
	debt: 1_000n * 10n ** 18n as bigint | undefined,
	gsusdBalance: 400n * 10n ** 18n as bigint | undefined,
	payBalance: 10_000_000_000n as bigint | undefined,
	payAllowance: 0n,
	phase: 'idle' as 'idle' | 'confirming',
	quote: { cost: 601_300_000n as bigint | undefined, maxCost: 604_306_500n as bigint | undefined, isLoading: false, notEnoughLiquidity: false, isError: false },
	bought: undefined as bigint | undefined,
	start: vi.fn(),
}));

vi.mock('wagmi', () => ({ useAccount: () => ({ address: ACCOUNT }) }));

vi.mock('../Guard', () => ({
	Connection: ({ children }: { children: React.ReactNode }) => children,
	Chain: ({ children }: { children: React.ReactNode }) => children,
}));

const ROUTE = vi.hoisted(() => ({
	router: { address: '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45', abi: [] },
	quoter: { address: '0x61fFE014bA17989E743c5F6cB21bF9697530B21e', abi: [] },
	payToken: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
	gsusd: '0x24C3597eF975bdB565fd146f61438Ef14e15601D',
	poolFee: 500,
}));

vi.mock('@goldstandard/constants', async (importOriginal) => ({
	...(await importOriginal<typeof import('@goldstandard/constants')>()),
	getUsdcRoute: () => (world.routeOn ? ROUTE : undefined),
}));

vi.mock('@goldstandard/hooks', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@goldstandard/hooks')>();
	return {
		...actual,
		useVaultContext: () => ({ fees: { currentDebt: world.debt }, chainId: 11155111 }),
		useUsdcRouteReads: () => ({
			route: world.routeOn ? ROUTE : undefined,
			payDecimals: 6,
			paySymbol: 'USDC',
			payBalance: world.payBalance,
			payAllowance: world.payAllowance,
			gsusdBalance: world.gsusdBalance,
			isLoading: false,
			isError: false,
		}),
		useGsusdBuyQuote: (_chainId: unknown, buy: bigint | undefined) => {
			world.bought = buy;
			return world.quote;
		},
		useSwapDeadline: () => 1_800_000_000n,
		usePlanCheck: () => ({ status: 'ok' }),
		useCallPlan: () => ({
			mode: 'steps',
			state: { ...actual.IDLE_PLAN, phase: world.phase },
			isRunning: world.phase !== 'idle',
			start: world.start,
			resume: vi.fn(), canSendInSteps: false, sendInSteps: vi.fn(),
			reset: vi.fn(),
		}),
	};
});

const button = () => screen.getByRole('button', { name: 'Buy 601.00 GSUSD with USDC' });

describe('BuyGsusdToClose', () => {
	beforeEach(() => {
		world.routeOn = true;
		world.debt = DEBT;
		world.gsusdBalance = 400n * E18;
		world.payBalance = 10_000n * USDC;
		world.payAllowance = 0n;
		world.phase = 'idle';
		world.quote = { cost: 601_300_000n, maxCost: 604_306_500n, isLoading: false, notEnoughLiquidity: false, isError: false };
		world.start.mockClear();
	});

	it('offers nothing in a build without the route, or to a vault with no debt', () => {
		world.routeOn = false;
		const { container, rerender } = render(<BuyGsusdToClose />);
		expect(container.textContent).toBe('');
		world.routeOn = true;
		world.debt = 0n;
		rerender(<BuyGsusdToClose />);
		expect(container.textContent).toBe('');
	});

	it('offers nothing to a wallet that can already close, even one below the padded repayment', () => {
		// 1,000 owed: the debt and its accrual margin are held, the 0.1% pad (1,001) is not.
		world.gsusdBalance = 1_000n * E18 + E18 / 2n;
		const { container } = render(<BuyGsusdToClose />);
		expect(container.textContent).toBe('');
	});

	it('buys what the wallet is short of the padded repayment and states the cost', () => {
		render(<BuyGsusdToClose />);
		// 1,000 owed, a close sends 1,001; 400 held.
		expect(world.bought).toBe(601n * E18);
		expect(button()).toBeTruthy();
		expect(screen.getByText('601.30 USDC')).toBeTruthy();
		expect(screen.getByText('604.31 USDC')).toBeTruthy();
	});

	it('reviews two steps and sends them: allow Uniswap, then buy', () => {
		render(<BuyGsusdToClose />);
		fireEvent.click(button());
		const dialog = within(screen.getByRole('dialog'));
		expect(dialog.getByRole('heading', { name: 'Review purchase' })).toBeTruthy();
		expect(dialog.getAllByRole('listitem').map((row) => row.textContent)).toEqual([
			expect.stringContaining('Allow Uniswap to take up to 604.31 USDC'),
			expect.stringContaining('Buy 601.00 GSUSD with USDC on Uniswap'),
		]);
		fireEvent.click(dialog.getByRole('button', { name: 'Confirm purchase' }));
		const sent = world.start.mock.calls[0][0] as { step: string }[];
		expect(sent.map((call) => call.step)).toEqual(['approve-pay', 'buy']);
	});

	it('is one step when Uniswap may already take the payment', () => {
		world.payAllowance = 1_000_000n * USDC;
		render(<BuyGsusdToClose />);
		fireEvent.click(button());
		expect(within(screen.getByRole('dialog')).getAllByRole('listitem')).toHaveLength(1);
	});

	it('refuses when the wallet cannot pay for the purchase at its limit', () => {
		world.payBalance = 600n * USDC;
		render(<BuyGsusdToClose />);
		expect(button()).toHaveProperty('disabled', true);
		expect(screen.getByRole('alert').textContent).toBe('This could cost up to 604.31 USDC and your wallet holds 600.00 USDC.');
	});

	it('says when the market cannot supply the GSUSD', () => {
		world.quote = { cost: undefined, maxCost: undefined, isLoading: false, notEnoughLiquidity: true, isError: false };
		render(<BuyGsusdToClose />);
		expect(screen.getByRole('alert').textContent).toBe('The GSUSD market does not hold 601.00 GSUSD right now.');
	});

	it('stays on the page while a purchase is under way, after it has ended the shortfall', () => {
		world.phase = 'confirming';
		world.gsusdBalance = 1_001n * E18;
		render(<BuyGsusdToClose />);
		expect(screen.getByRole('button', { name: 'Buy GSUSD with USDC' })).toBeTruthy();
	});
});
