import { fireEvent, render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import { getSqrtRatioAtTick } from '@goldstandard/hooks';
import { AddLiquidity } from './AddLiquidity';
import { draftPairOnly } from './pairOnlyDraft';
import { ACCOUNT, E18, NO_WALLET, POOL, readsOf, USDC_1, WALLET } from './testSupport';

const world = vi.hoisted(() => ({ account: undefined as string | undefined, start: vi.fn() }));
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
		useCallPlan: () => ({ mode: 'steps', state: actual.IDLE_PLAN, isRunning: false, start: world.start, resume: vi.fn(), canSendInSteps: false, sendInSteps: vi.fn(), reset: vi.fn() }),
	};
});

const NO_GSUSD = { ...WALLET, gsusdBalance: 0n };
const field = () => screen.getByLabelText('USDC to add') as HTMLInputElement;
const action = () => screen.getByRole('button', { name: 'Add liquidity' }) as HTMLButtonElement;
const open = (reads = readsOf({ wallet: NO_GSUSD })) => {
	render(<AddLiquidity reads={reads} />);
	fireEvent.click(screen.getByRole('radio', { name: 'USDC only' }));
};

describe('adding USDC alone', () => {
	beforeEach(() => {
		world.account = ACCOUNT;
		world.start.mockClear();
	});

	it('starts on both tokens and keeps USDC alone one press away', () => {
		render(<AddLiquidity reads={readsOf()} />);
		expect(screen.getByRole('radio', { name: 'GSUSD and USDC' }).getAttribute('aria-checked')).toBe('true');
		expect(screen.getByLabelText('GSUSD to add')).toBeTruthy();
	});

	it('says where the USDC waits and that it earns nothing yet, before an amount is typed', () => {
		open();
		expect(screen.queryByLabelText('GSUSD to add')).toBeNull();
		expect(
			screen.getByText('USDC alone goes in below the price now, from $0.9944 to $0.9994, and buys GSUSD from people who sell there. It earns nothing until GSUSD trades inside that band.')
		).toBeTruthy();
		expect(screen.getByText('If GSUSD falls below $0.9944, all of your USDC has become GSUSD and it stops earning until the price returns.')).toBeTruthy();
		expect(action().disabled).toBe(true);
	});

	it('needs no GSUSD: an approval, then the deposit below the price', () => {
		open();
		fireEvent.change(field(), { target: { value: '2500' } });
		fireEvent.click(action());
		const dialog = within(screen.getByRole('dialog'));
		expect(dialog.getAllByRole('listitem').map((row) => row.textContent)).toEqual([
			expect.stringContaining('Allow Uniswap to take 2,500.00 USDC'),
			expect.stringContaining('Add 2,500.00 USDC to the pool'),
		]);
		fireEvent.click(dialog.getByRole('button', { name: 'Confirm liquidity' }));
		const calls = world.start.mock.calls[0][0] as { step: string; args: readonly unknown[] }[];
		expect(calls.map((call) => call.step)).toEqual(['approve-pair', 'add-liquidity']);
		expect(calls[1].args[0]).toMatchObject({ tickLower: -276380, tickUpper: -276330, amount0Desired: 0n, amount1Desired: 2_500n * USDC_1 });
	});

	it('fills the whole balance with Max and refuses more than it', () => {
		open();
		fireEvent.click(screen.getByRole('button', { name: 'Max: 10,000.00 USDC' }));
		expect(field().value).toBe('10000');
		expect(action().disabled).toBe(false);
		fireEvent.change(field(), { target: { value: '10001' } });
		expect(screen.getByText('More than your balance')).toBeTruthy();
		expect(action().disabled).toBe(true);
	});

	it('offers nothing to a wallet without USDC, or without a wallet', () => {
		open(readsOf({ wallet: { ...WALLET, pairBalance: 0n } }));
		expect(screen.getByRole('status').textContent).toBe('Your wallet holds no USDC.');
		expect(draftPairOnly({ pool: POOL, wallet: NO_WALLET, connected: false, typed: '10' })).toMatchObject({ ready: false, blocker: undefined, amount: 10n * USDC_1 });
	});

	it('is off when GSUSD already trades at the bottom of the band', () => {
		open(readsOf({ pool: { ...POOL, tick: -276380, sqrtPriceX96: getSqrtRatioAtTick(-276380) }, wallet: { ...WALLET, gsusdBalance: E18 } }));
		expect(screen.getByRole('status').textContent).toBe(
			'The pool price is $0.9944, at or under the bottom of the band this page adds liquidity in, so there is no room below it for USDC alone.'
		);
		expect(field().disabled).toBe(true);
	});
});
