import { fireEvent, render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import type { PlannedCall } from '@goldstandard/hooks';
import { GsusdMarketForm } from './GsusdMarketForm';

const ACCOUNT = '0x00000000000000000000000000000000000000aa';
const E18 = 10n ** 18n;
const USDC_1 = 10n ** 6n;
const world = vi.hoisted(() => ({
	account: undefined as string | undefined,
	amountOut: undefined as bigint | undefined,
	asked: [] as [string, bigint | undefined][],
	readsFail: false,
	start: vi.fn(),
}));
const ROUTE = vi.hoisted(() => ({
	router: { address: '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45', abi: [] },
	quoter: { address: '0x61fFE014bA17989E743c5F6cB21bF9697530B21e', abi: [] },
	payToken: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
	gsusd: '0x24C3597eF975bdB565fd146f61438Ef14e15601D',
	poolFee: 500,
	saleFeeRecipient: '0xBEaEd7bacD53EB4c37bbbD0fBD7276a825D04D4c',
}));

vi.mock('wagmi', () => ({ useAccount: () => ({ address: world.account }) }));
vi.mock('../Guard', () => ({
	Connection: ({ children }: { children: React.ReactNode }) => (world.account ? children : <button type="button">Connect Wallet</button>),
	Chain: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('@goldstandard/hooks', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@goldstandard/hooks')>();
	return {
		...actual,
		useSwapDeadline: () => 1_800_000_000n,
		usePlanCheck: () => ({ status: 'ok' }),
		useCallPlan: () => ({ mode: 'steps', state: actual.IDLE_PLAN, isRunning: false, start: world.start, resume: vi.fn(), canSendInSteps: false, sendInSteps: vi.fn(), reset: vi.fn() }),
		useUsdcRouteReads: () => ({
			route: ROUTE,
			payDecimals: world.readsFail ? undefined : 6,
			paySymbol: 'USDC',
			payBalance: world.account ? 2_000n * 10n ** 6n : undefined,
			payAllowance: world.account ? 0n : undefined,
			gsusdBalance: world.account ? 300n * 10n ** 18n : undefined,
			gsusdAllowance: world.account ? 0n : undefined,
			isLoading: false,
			isError: world.readsFail,
		}),
		useRouteSwapQuote: (_chain: unknown, side: string, amountIn: bigint | undefined) => {
			// The form asks for one whole token as well, to know the pool's price: a dollar here.
			const isUnit = amountIn === (side === 'buy' ? 10n ** 6n : 10n ** 18n);
			if (!isUnit) world.asked.push([side, amountIn]);
			const amountOut = amountIn === undefined ? undefined : isUnit ? (side === 'buy' ? 10n ** 18n : 10n ** 6n) : world.amountOut;
			return { amountOut, minOut: amountOut === undefined ? undefined : actual.minSaleOut(amountOut), isLoading: false, notEnoughLiquidity: false, isError: false };
		},
	};
});

const field = () => screen.getByLabelText('You pay') as HTMLInputElement;
const action = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const sent = () => world.start.mock.calls[0][0] as PlannedCall[];

describe('GsusdMarketForm', () => {
	beforeEach(() => {
		world.account = ACCOUNT;
		world.amountOut = undefined;
		world.asked = [];
		world.readsFail = false;
		world.start.mockClear();
	});

	it('shows a visitor the price before asking for a wallet', () => {
		world.account = undefined;
		world.amountOut = 499_670_000_000_000_000_000n;
		render(<GsusdMarketForm />);
		fireEvent.change(field(), { target: { value: '500' } });
		// The pool is asked about what reaches it: 500 less the protocol's 0.25.
		expect(world.asked.at(-1)).toEqual(['buy', 499_750_000n]);
		expect(screen.getByText('Protocol fee').nextElementSibling?.textContent).toBe('0.25 USDC');
		expect(screen.getByText('499.67 GSUSD')).toBeTruthy();
		expect(action('Connect Wallet')).toBeTruthy();
		expect(screen.getByText('The swap runs in the GSUSD pool on Uniswap. The price includes the pool’s 0.05% fee and the protocol’s 0.05%.')).toBeTruthy();
	});

	it('buys with an approval of the exact amount, then the swap', () => {
		world.amountOut = 499_670_000_000_000_000_000n;
		render(<GsusdMarketForm />);
		expect(action('Buy GSUSD').disabled).toBe(true);
		fireEvent.change(field(), { target: { value: '500' } });
		fireEvent.click(action('Buy GSUSD'));
		const dialog = within(screen.getByRole('dialog'));
		expect(dialog.getByRole('heading', { name: 'Review purchase' })).toBeTruthy();
		expect(dialog.getAllByRole('listitem')).toHaveLength(2);
		fireEvent.click(dialog.getByRole('button', { name: 'Confirm purchase' }));
		expect(sent().map((call) => call.step)).toEqual(['approve-pay', 'buy']);
		expect(sent()[0].args).toEqual([ROUTE.router.address, 500n * USDC_1]);
	});

	it('sells the other way, with the amount cleared when the side changes', () => {
		world.amountOut = 99_900_000n;
		render(<GsusdMarketForm />);
		fireEvent.change(field(), { target: { value: '500' } });
		fireEvent.click(screen.getByRole('radio', { name: 'Sell GSUSD' }));
		expect(field().value).toBe('');
		fireEvent.click(screen.getByRole('button', { name: 'Max: 300.00 GSUSD' }));
		fireEvent.change(field(), { target: { value: '100' } });
		expect(world.asked.at(-1)).toEqual(['sell', 100n * E18]);
		expect(screen.getByText('99.85 USDC')).toBeTruthy();
		fireEvent.click(action('Sell GSUSD'));
		fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm sale' }));
		expect(sent().map((call) => call.step)).toEqual(['approve-sell', 'sell']);
	});

	it('offers nothing the pool is too thin for, and says why', () => {
		world.amountOut = 1_500n * E18;
		render(<GsusdMarketForm />);
		fireEvent.change(field(), { target: { value: '2000' } });
		expect(screen.getByRole('alert').textContent).toContain('The pool is too thin for 2,000.00 USDC');
		expect(screen.getAllByText('n/a')).toHaveLength(4);
		expect(screen.queryByText('Enter an amount')).toBeNull();
		expect(action('Buy GSUSD').disabled).toBe(true);
	});

	it('asks for no quote in a guessed unit when the token could not be read', () => {
		world.readsFail = true;
		render(<GsusdMarketForm />);
		fireEvent.change(field(), { target: { value: '500' } });
		expect(world.asked.every(([, amount]) => amount === undefined)).toBe(true);
		expect(screen.getByRole('alert').textContent).toContain('could not be read');
	});
});
