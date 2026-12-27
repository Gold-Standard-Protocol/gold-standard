import { fireEvent, render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import type { PlanState } from '@goldstandard/hooks';
import { AddLiquidityForm } from './AddLiquidityForm';
import { ACCOUNT, E18, NO_WALLET, POOL_ABOVE_BAND, readsOf, USDC_1, WALLET } from './testSupport';

const world = vi.hoisted(() => ({
	account: '0x00000000000000000000000000000000000000aa' as string | undefined,
	state: undefined as PlanState | undefined,
	start: vi.fn(),
	reset: vi.fn(),
	resume: vi.fn(),
}));

vi.mock('wagmi', () => ({ useAccount: () => ({ address: world.account }) }));

vi.mock('../Guard', () => ({
	Connection: ({ children }: { children: React.ReactNode }) => children,
	Chain: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock('@goldstandard/hooks', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@goldstandard/hooks')>();
	return {
		...actual,
		useSwapDeadline: () => 1_800_000_000n,
		usePlanCheck: () => ({ status: 'ok' }),
		useCallPlan: () => ({
			mode: 'steps',
			state: world.state ?? actual.IDLE_PLAN,
			isRunning: false,
			start: world.start,
			resume: world.resume,
			canSendInSteps: false,
			sendInSteps: vi.fn(),
			reset: world.reset,
		}),
	};
});

const gsusdField = () => screen.getByLabelText('GSUSD to add') as HTMLInputElement;
const usdcField = () => screen.getByLabelText('USDC to add') as HTMLInputElement;
const action = () => screen.getByRole('button', { name: 'Add liquidity' }) as HTMLButtonElement;
const type = (field: HTMLInputElement, text: string) => fireEvent.change(field, { target: { value: text } });
const sentCalls = () => world.start.mock.calls[0][0] as { step: string }[];

describe('AddLiquidityForm', () => {
	beforeEach(() => {
		world.account = ACCOUNT;
		world.state = undefined;
		world.start.mockClear();
		world.reset.mockClear();
	});

	it('renders nothing in a build without the widget', () => {
		const { container } = render(<AddLiquidityForm reads={readsOf({ config: undefined, status: 'off', pool: undefined })} />);
		expect(container.textContent).toBe('');
	});

	it('states the band, the risk and the pool price, and waits for an amount', () => {
		render(<AddLiquidityForm reads={readsOf()} />);
		expect(screen.getByText('Both tokens go in around the price, in one band: one GSUSD between $0.995 and $1.005.')).toBeTruthy();
		expect(
			screen.getByText('If the pool price leaves the band, a position ends up entirely in GSUSD or entirely in USDC, and it stops earning until the price returns.')
		).toBeTruthy();
		expect(screen.getByText('$1.0000 USDC per GSUSD')).toBeTruthy();
		expect(screen.getByText('$0.995 to $1.005')).toBeTruthy();
		expect(action().disabled).toBe(true);
	});

	it('shows no balance and offers nothing to send without a wallet', () => {
		world.account = undefined;
		render(<AddLiquidityForm reads={readsOf({ wallet: NO_WALLET })} />);
		expect(screen.queryByText(/Balance/)).toBeNull();
		expect(screen.queryByRole('button', { name: /^Max/ })).toBeNull();
		type(gsusdField(), '1000');
		expect(usdcField().value).toBe('1035.989742');
		expect(action().disabled).toBe(true);
	});

	it('says while the pool is being read, when it cannot be, and when there is none', () => {
		const { rerender } = render(<AddLiquidityForm reads={readsOf({ status: 'loading', pool: undefined })} />);
		expect(screen.getByRole('status').textContent).toBe('Reading the pool price.');
		expect(gsusdField().disabled).toBe(true);
		rerender(<AddLiquidityForm reads={readsOf({ status: 'error', pool: undefined })} />);
		expect(screen.getByRole('status').textContent).toBe('The pool could not be read. Check your connection; it is read again every few seconds.');
		rerender(<AddLiquidityForm reads={readsOf({ status: 'no-pool', pool: undefined })} />);
		expect(screen.getByRole('status').textContent).toBe('There is no GSUSD pool at this fee tier on this network yet.');
		expect(action().disabled).toBe(true);
	});

	it('is off, with the reason, while the pool price is outside the band', () => {
		render(<AddLiquidityForm reads={readsOf({ pool: POOL_ABOVE_BAND })} />);
		expect(screen.getByRole('status').textContent).toBe(
			'The pool price is $1.0064, outside the band from $0.995 to $1.005. A position added now would hold one token only and earn nothing, so adding liquidity is off until the price returns.'
		);
		expect(gsusdField().disabled).toBe(true);
		expect(usdcField().disabled).toBe(true);
		expect(screen.queryByRole('button', { name: /^Max/ })).toBeNull();
		expect(action().disabled).toBe(true);
	});

	it('is off for a wallet that lacks one of the two tokens', () => {
		render(<AddLiquidityForm reads={readsOf({ wallet: { ...WALLET, pairBalance: 0n } })} />);
		expect(screen.getByRole('status').textContent).toBe('This takes both tokens. Your wallet holds no USDC.');
		type(gsusdField(), '10');
		expect(action().disabled).toBe(true);
	});

	it('points a wallet with USDC and no GSUSD at the way in without it', () => {
		render(<AddLiquidityForm reads={readsOf({ wallet: { ...WALLET, gsusdBalance: 0n } })} />);
		expect(screen.getByRole('status').textContent).toBe('This takes both tokens. Your wallet holds no GSUSD. Choose USDC only to add without it.');
	});

	it('computes the other token as one is typed, in either field', () => {
		render(<AddLiquidityForm reads={readsOf()} />);
		type(gsusdField(), '1000');
		expect(usdcField().value).toBe('1035.989742');
		expect(screen.getByText('You deposit').nextElementSibling?.textContent).toBe('1,000.00 GSUSD and 1,035.99 USDC');
		type(usdcField(), '500');
		expect(gsusdField().value).toMatch(/^482\.\d+$/);
		expect(action().disabled).toBe(false);
	});

	it('fills the most the wallet can add with Max', () => {
		render(<AddLiquidityForm reads={readsOf()} />);
		fireEvent.click(screen.getByRole('button', { name: 'Max: 5,000.00 GSUSD' }));
		expect(gsusdField().value).toBe('5000');
		expect(action().disabled).toBe(false);
	});

	it('says which token runs short and does not offer the deposit', () => {
		render(<AddLiquidityForm reads={readsOf({ wallet: { ...WALLET, pairBalance: 200n * USDC_1 } })} />);
		type(gsusdField(), '1000');
		expect(screen.getByText('This needs 1,035.99 USDC and your wallet holds 200.00 USDC.')).toBeTruthy();
		expect(action().disabled).toBe(true);
		type(gsusdField(), '6000');
		expect(screen.getByText('More than your balance')).toBeTruthy();
	});

	it('reviews three steps with no approval in place and sends them in order', () => {
		render(<AddLiquidityForm reads={readsOf()} />);
		type(gsusdField(), '1000');
		fireEvent.click(action());
		const dialog = within(screen.getByRole('dialog'));
		expect(dialog.getByRole('heading', { name: 'Review liquidity' })).toBeTruthy();
		expect(dialog.getAllByRole('listitem').map((row) => row.textContent)).toEqual([
			expect.stringContaining('Allow Uniswap to take 1,000.00 GSUSD'),
			expect.stringContaining('Allow Uniswap to take 1,035.99 USDC'),
			expect.stringContaining('Add 1,000.00 GSUSD and 1,035.99 USDC to the pool'),
		]);
		expect(dialog.queryByText('At least')).toBeNull();
		fireEvent.click(dialog.getByRole('button', { name: 'Confirm liquidity' }));
		expect(sentCalls().map((call) => call.step)).toEqual(['approve-gsusd', 'approve-pair', 'add-liquidity']);
	});

	it('leaves out the approvals already in place', () => {
		const { rerender } = render(<AddLiquidityForm reads={readsOf({ wallet: { ...WALLET, gsusdAllowance: 1_000n * E18 } })} />);
		type(gsusdField(), '1000');
		fireEvent.click(action());
		expect(within(screen.getByRole('dialog')).getAllByRole('listitem')).toHaveLength(2);
		rerender(<AddLiquidityForm reads={readsOf({ wallet: { ...WALLET, gsusdAllowance: 1_000n * E18, pairAllowance: 2_000n * USDC_1 } })} />);
		const rows = within(screen.getByRole('dialog')).getAllByRole('listitem');
		expect(rows).toHaveLength(1);
		expect(rows[0].textContent).toContain('Add 1,000.00 GSUSD and 1,035.99 USDC to the pool');
	});

	describe('once sent', () => {
		const send = () => {
			const view = render(<AddLiquidityForm reads={readsOf()} />);
			type(gsusdField(), '1000');
			fireEvent.click(action());
			fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm liquidity' }));
			const calls = world.start.mock.calls[0][0] as PlanState['calls'];
			const show = (state: Partial<PlanState>) => {
				world.state = { phase: 'idle', mode: 'steps', calls, completed: 0, hashes: [], unread: false, ...state };
				view.rerender(<AddLiquidityForm reads={readsOf()} />);
				return within(screen.getByRole('dialog'));
			};
			return show;
		};

		it('follows the steps while the plan runs', () => {
			const dialog = send()({ phase: 'wallet', completed: 1 });
			expect(dialog.getByRole('heading', { name: 'Step 2 of 3' })).toBeTruthy();
			expect(dialog.getByText('Adding')).toBeTruthy();
			expect(dialog.getAllByRole('listitem').map((row) => row.textContent)).toEqual([
				expect.stringContaining('Confirmed'),
				expect.stringContaining('Waiting for your wallet'),
				expect.stringContaining('To do'),
			]);
		});

		it('says what happened and clears the form when the receipt is closed', () => {
			const dialog = send()({ phase: 'done', completed: 3 });
			expect(dialog.getByRole('heading', { name: 'Confirmed' })).toBeTruthy();
			expect(dialog.getByText('Added')).toBeTruthy();
			expect(dialog.getByText(/The liquidity is in the pool and the position is in your wallet\./)).toBeTruthy();
			fireEvent.click(dialog.getAllByRole('button', { name: 'Close' })[0]);
			expect(world.reset).toHaveBeenCalled();
			expect(gsusdField().value).toBe('');
			expect(usdcField().value).toBe('');
		});

		it('says where a failed plan stopped, why, and keeps what was typed', () => {
			const dialog = send()({ phase: 'failed', completed: 2, failure: { kind: 'reverted', error: null } });
			expect(dialog.getByRole('heading', { name: 'Stopped at step 3 of 3' })).toBeTruthy();
			expect(dialog.getByText(/The transaction was sent but failed on-chain, so this step did not happen\./)).toBeTruthy();
			expect(dialog.getByRole('button', { name: 'Try step 3 again' })).toBeTruthy();
			fireEvent.click(dialog.getAllByRole('button', { name: 'Close' })[0]);
			expect(gsusdField().value).toBe('1000');
		});
	});
});
