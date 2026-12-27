import { fireEvent, render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import { getSqrtRatioAtTick, type LiquidityPosition, type LiquidityPositions as PositionsRead, type PlanState } from '@goldstandard/hooks';
import { LiquidityPositions } from './LiquidityPositions';
import { ACCOUNT, POOL, POOL_ABOVE_BAND, readsOf } from './testSupport';

/** The liquidity 1,000 GSUSD and 1,035.99 USDC buy in the band at one dollar. */
const LIQUIDITY = 370_707_851_822_607_956n;
const BAND_POSITION: LiquidityPosition = { tokenId: 41n, range: { tickLower: -276380, tickUpper: -276270 }, liquidity: LIQUIDITY, tokensOwed0: 0n, tokensOwed1: 0n };
/** A full-range position, as Uniswap's own site opens them. */
const WIDE_POSITION: LiquidityPosition = { tokenId: 7n, range: { tickLower: -887270, tickUpper: 887270 }, liquidity: 10n ** 12n, tokensOwed0: 0n, tokensOwed1: 0n };

const world = vi.hoisted(() => ({
	account: '0x00000000000000000000000000000000000000aa' as string | undefined,
	points: false,
	read: { positions: [], capped: false, scanned: 0, isLoading: false, isError: false } as unknown,
	fees: { amount0: 0n as bigint | undefined, amount1: 0n as bigint | undefined, isLoading: false, isError: false },
	phase: 'idle' as PlanState['phase'],
	start: vi.fn(),
}));

vi.mock('wagmi', () => ({ useAccount: () => ({ address: world.account }) }));

vi.mock('../Guard', () => ({
	Connection: ({ children }: { children: React.ReactNode }) => children,
	Chain: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock('../../points/pointsFlag', () => ({
	get POINTS_ENABLED() {
		return world.points;
	},
}));

vi.mock('@goldstandard/hooks', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@goldstandard/hooks')>();
	return {
		...actual,
		useLiquidityPositions: () => world.read,
		usePositionFees: () => world.fees,
		useSwapDeadline: () => 1_800_000_000n,
		usePlanCheck: () => ({ status: 'ok' }),
		useCallPlan: () => ({
			mode: 'steps',
			state: { ...actual.IDLE_PLAN, phase: world.phase },
			isRunning: world.phase !== 'idle',
			start: world.start,
			resume: vi.fn(),
			canSendInSteps: false,
			sendInSteps: vi.fn(),
			reset: vi.fn(),
		}),
	};
});

const read = (overrides: Partial<PositionsRead>): PositionsRead => ({ positions: [], capped: false, scanned: 0, isLoading: false, isError: false, ...overrides });
const rows = () => screen.queryAllByTestId('liquidity-position');
/** The value beside a label, as read: a pair of amounts is two spans of one definition. */
const valueOf = (row: HTMLElement, label: string): string | null | undefined =>
	[...row.querySelectorAll('dt')].find((term) => term.textContent === label)?.nextElementSibling?.textContent;

describe('LiquidityPositions', () => {
	beforeEach(() => {
		world.account = ACCOUNT;
		world.points = false;
		world.read = read({});
		world.fees = { amount0: 0n, amount1: 0n, isLoading: false, isError: false };
		world.phase = 'idle';
		world.start.mockClear();
	});

	it('renders nothing in a build without the widget', () => {
		const { container } = render(<LiquidityPositions reads={readsOf({ config: undefined, status: 'off', pool: undefined })} />);
		expect(container.textContent).toBe('');
	});

	it('asks for a wallet first', () => {
		world.account = undefined;
		render(<LiquidityPositions reads={readsOf()} />);
		expect(screen.getByText('Connect a wallet to see your positions in this pool.')).toBeTruthy();
	});

	it('says while the list is read, when it cannot be, and when it is empty', () => {
		world.read = read({ positions: undefined, isLoading: true });
		const { rerender } = render(<LiquidityPositions reads={readsOf()} />);
		expect(screen.getByText('Reading your positions.')).toBeTruthy();
		world.read = read({ positions: undefined, isError: true });
		rerender(<LiquidityPositions reads={readsOf()} />);
		expect(screen.getByText('Your positions could not be read. Check your connection; they are read again every few seconds.')).toBeTruthy();
		world.read = read({ positions: [] });
		rerender(<LiquidityPositions reads={readsOf()} />);
		expect(screen.getByText('You have no liquidity in this pool.')).toBeTruthy();
	});

	it('lists a position in range with what it holds, its range in dollars and its fees', () => {
		world.read = read({ positions: [BAND_POSITION] });
		world.fees = { amount0: 250_000_000_000_000_000n, amount1: 310_000n, isLoading: false, isError: false };
		render(<LiquidityPositions reads={readsOf()} />);
		const row = within(rows()[0]);
		expect(row.getByText('In range')).toBeTruthy();
		expect(row.getByText('Earning fees.')).toBeTruthy();
		expect(row.getByText('Position 41')).toBeTruthy();
		expect(row.getByText('$0.9944 to $1.0054')).toBeTruthy();
		// The pool rounds what it pays out down: a unit under what went in.
		expect(valueOf(rows()[0], 'Holds now')).toBe('1,000.00 GSUSD and 1,035.99 USDC');
		expect(valueOf(rows()[0], 'Uncollected fees')).toBe('0.25 GSUSD and 0.31 USDC');
		expect(row.getByRole('button', { name: 'Remove liquidity, Position 41' })).toBeTruthy();
		expect(row.getByRole('button', { name: 'Collect fees, Position 41' })).toBeTruthy();
	});

	it('says a position in range is counted for points in a build with the points page', () => {
		world.points = true;
		world.read = read({ positions: [BAND_POSITION] });
		render(<LiquidityPositions reads={readsOf()} />);
		expect(screen.getByText('Earning fees and counted for points.')).toBeTruthy();
	});

	it('says that USDC below the price is waiting, and that it counts for points', () => {
		world.points = true;
		world.read = read({ positions: [BAND_POSITION] });
		render(<LiquidityPositions reads={readsOf({ pool: POOL_ABOVE_BAND })} />);
		const row = within(rows()[0]);
		expect(row.getByText('Waiting')).toBeTruthy();
		expect(row.getByText('Counted for points while it waits below the price. It earns fees once GSUSD trades inside this range.')).toBeTruthy();
		expect(valueOf(rows()[0], 'Holds now')).toBe('0.00 GSUSD and 2,038.69 USDC');
	});

	it('says plainly when the price has fallen through a position, which then holds GSUSD alone', () => {
		world.points = true;
		world.read = read({ positions: [BAND_POSITION] });
		render(<LiquidityPositions reads={readsOf({ pool: { ...POOL, tick: -276400, sqrtPriceX96: getSqrtRatioAtTick(-276400) } })} />);
		const row = within(rows()[0]);
		expect(row.getByText('Out of range')).toBeTruthy();
		expect(row.getByText('Not earning fees and not counted for points until the pool price returns to this range.')).toBeTruthy();
		expect(valueOf(rows()[0], 'Holds now')).toMatch(/^2,0\d\d\.\d\d GSUSD and 0\.00 USDC$/);
	});

	it('lists a position opened on Uniswap with another range', () => {
		world.read = read({ positions: [BAND_POSITION, WIDE_POSITION] });
		render(<LiquidityPositions reads={readsOf()} />);
		expect(rows()).toHaveLength(2);
		const wide = within(rows()[1]);
		expect(wide.getByText('Every price')).toBeTruthy();
		expect(wide.getByText('In range')).toBeTruthy();
		// 1e12 of liquidity at one dollar: one GSUSD and one USDC, less the pool's rounding.
		expect(valueOf(rows()[1], 'Holds now')).toBe('1.00 GSUSD and 1.00 USDC');
	});

	it('offers Collect fees only when fees are owed, and says when they cannot be read', () => {
		world.read = read({ positions: [BAND_POSITION] });
		const { rerender } = render(<LiquidityPositions reads={readsOf()} />);
		expect(valueOf(rows()[0], 'Uncollected fees')).toBe('0.00 GSUSD and 0.00 USDC');
		expect(screen.queryByRole('button', { name: /Collect fees/ })).toBeNull();
		world.fees = { amount0: undefined, amount1: undefined, isLoading: false, isError: true };
		rerender(<LiquidityPositions reads={readsOf()} />);
		expect(screen.getByText('Read failed, retrying')).toBeTruthy();
		expect(screen.queryByRole('button', { name: /Collect fees/ })).toBeNull();
		expect(screen.getByRole('button', { name: /Remove liquidity/ })).toBeTruthy();
	});

	it('says when the wallet holds more Uniswap positions than were checked', () => {
		world.read = read({ positions: [BAND_POSITION], capped: true, scanned: 50 });
		render(<LiquidityPositions reads={readsOf()} />);
		expect(
			screen.getByText('Only the last 50 Uniswap positions in this wallet were checked. An older position in this pool is not listed here; it is on Uniswap.')
		).toBeTruthy();
	});

	it('reviews a removal as one step with a floor on each token, and sends it', () => {
		world.read = read({ positions: [BAND_POSITION] });
		world.fees = { amount0: 250_000_000_000_000_000n, amount1: 310_000n, isLoading: false, isError: false };
		render(<LiquidityPositions reads={readsOf()} />);
		fireEvent.click(screen.getByRole('button', { name: /Remove liquidity/ }));
		const dialog = within(screen.getByRole('dialog'));
		expect(dialog.getByRole('heading', { name: 'Review removal' })).toBeTruthy();
		expect(dialog.getAllByRole('listitem').map((row) => row.textContent)).toEqual([
			expect.stringContaining('Remove the liquidity and send both tokens and the fees to your wallet'),
		]);
		expect(dialog.getByText('Plus uncollected fees')).toBeTruthy();
		expect(dialog.getByText('814.78 GSUSD and 850.77 USDC')).toBeTruthy();
		fireEvent.click(dialog.getByRole('button', { name: 'Confirm removal' }));
		expect((world.start.mock.calls[0][0] as { step: string; functionName: string }[]).map((call) => [call.step, call.functionName])).toEqual([
			['remove-liquidity', 'multicall'],
		]);
	});

	it('reviews a collection of fees and sends the one call', () => {
		world.read = read({ positions: [BAND_POSITION] });
		world.fees = { amount0: 250_000_000_000_000_000n, amount1: 310_000n, isLoading: false, isError: false };
		render(<LiquidityPositions reads={readsOf()} />);
		fireEvent.click(screen.getByRole('button', { name: /Collect fees/ }));
		const dialog = within(screen.getByRole('dialog'));
		expect(dialog.getByRole('heading', { name: 'Review collection' })).toBeTruthy();
		expect(dialog.getByText('0.31 USDC')).toBeTruthy();
		fireEvent.click(dialog.getByRole('button', { name: 'Confirm collection' }));
		expect((world.start.mock.calls[0][0] as { step: string; functionName: string }[]).map((call) => [call.step, call.functionName])).toEqual([
			['collect-fees', 'collect'],
		]);
	});

	it('keeps a removed position on screen until its dialog is closed', () => {
		world.read = read({ positions: [BAND_POSITION] });
		const { rerender } = render(<LiquidityPositions reads={readsOf()} />);
		// The removal runs, confirms, and the chain no longer lists the position.
		world.phase = 'confirming';
		rerender(<LiquidityPositions reads={readsOf()} />);
		world.phase = 'done';
		world.read = read({ positions: [] });
		rerender(<LiquidityPositions reads={readsOf()} />);
		expect(rows()).toHaveLength(1);
		expect(screen.queryByText('You have no liquidity in this pool.')).toBeNull();
		// Closing the receipt resets the plan, and the row goes.
		world.phase = 'idle';
		rerender(<LiquidityPositions reads={readsOf()} />);
		rerender(<LiquidityPositions reads={readsOf()} />);
		expect(rows()).toHaveLength(0);
		expect(screen.getByText('You have no liquidity in this pool.')).toBeTruthy();
	});

	it('keeps the last list while the next one is read', () => {
		world.read = read({ positions: [BAND_POSITION] });
		const { rerender } = render(<LiquidityPositions reads={readsOf()} />);
		world.read = read({ positions: undefined, isLoading: true });
		rerender(<LiquidityPositions reads={readsOf()} />);
		expect(rows()).toHaveLength(1);
	});

	it('waits for the pool before it lists anything', () => {
		world.read = read({ positions: [BAND_POSITION] });
		render(<LiquidityPositions reads={readsOf({ status: 'loading', pool: undefined })} />);
		expect(screen.getByText('Reading the pool price.')).toBeTruthy();
		expect(rows()).toHaveLength(0);
	});
});
