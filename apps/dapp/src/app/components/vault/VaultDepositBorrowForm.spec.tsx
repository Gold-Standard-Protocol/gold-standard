import { fireEvent, render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import type { CallPlan, PlanState, PlannedCall } from '@goldstandard/hooks';
// Before the form: the hooks mock below builds its tokens from these when the form first loads it.
import { CurrencyAmount, Token } from '@goldstandard/models';
import { VaultDepositBorrowForm } from './VaultDepositBorrowForm';

const E18 = 10n ** 18n;
const { ACCOUNT, VAULT, PAXG, XAUT } = vi.hoisted(() => ({
	ACCOUNT: '0x00000000000000000000000000000000000000aa',
	VAULT: '0x00000000000000000000000000000000000000c1',
	PAXG: '0x45804880De22913dAFE09f4980848ECE6EcbAf78',
	XAUT: '0x68749665FF8D2d112Fa859AA293F07A622782F38',
}));

const world = vi.hoisted(() => ({
	connected: true,
	selected: undefined as string | undefined,
	decimals: 18,
	balance: 5n * 10n ** 18n as bigint | undefined,
	allowance: 0n as bigint | undefined,
	price8: 4_000n * 10n ** 8n as bigint | undefined,
	refusal: undefined as string | undefined,
	debtCeiling: 1_000_000n * 10n ** 18n,
	perBlockCap: 0n,
	check: { status: 'ok' } as { status: 'ok' } | { status: 'fails'; index: number; error: Error },
	setSelectedToken: vi.fn(),
	onlyPaxg: false,
	buyUrl: undefined as string | undefined,
}));

vi.mock('wagmi', () => ({ useAccount: () => ({ address: world.connected ? ACCOUNT : undefined, isConnected: world.connected }) }));

vi.mock('../Guard', () => ({
	Connection: ({ children }: { children: React.ReactNode }) => (world.connected ? children : <button type="button">Connect Wallet</button>),
	Chain: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock('@goldstandard/constants', async (importOriginal) => ({
	...(await importOriginal<typeof import('@goldstandard/constants')>()),
	getGoldVaultContractConfig: () => ({ address: VAULT, abi: [] }),
	collateralBuyUrl: () => world.buyUrl,
}));

vi.mock('@goldstandard/hooks', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@goldstandard/hooks')>();
	const token = (address: string, symbol: string, decimals: number) =>
		new Token({ chainId: 11155111, address, decimals, symbol, name: symbol, image: '', gold: true, priceApiId: symbol });
	const tokens = { [PAXG]: token(PAXG, 'PAXG', 18), [XAUT]: token(XAUT, 'XAUT', 6) };
	const amount = (held: Token | undefined, value: bigint | undefined) =>
		held && value !== undefined ? CurrencyAmount.fromRawAmount(held, value.toString()) : undefined;
	return {
		...actual,
		useVaultContext: () => ({
			state: { activeTab: 'deposit', typedAmount: '', selectedToken: world.selected },
			position: { position: world.connected ? { collateralToken: '0x0000000000000000000000000000000000000000', collateralAmount: 0n, debtAmount: 0n } : undefined, hasPosition: false },
			fees: { currentDebt: undefined },
			goldPrice: undefined,
			chainId: 11155111,
			userAddress: world.connected ? ACCOUNT : undefined,
			depositDecimals: world.selected ? world.decimals : undefined,
		}),
		useVaultStateActions: () => ({ setSelectedToken: world.setSelectedToken }),
		useAllGoldTokens: () => ({ data: tokens }),
		useActiveCollateralTokens: () => (world.onlyPaxg ? { [PAXG]: tokens[PAXG] } : tokens),
		useTokenBalance: (held: Token | undefined) => ({ data: world.connected ? amount(held, world.balance) : undefined, isLoading: false }),
		useTokenAllowance: ({ token: held }: { token?: Token }) => ({ data: world.connected ? amount(held, world.allowance) : undefined, isError: false }),
		useOraclePrice: () => ({ isDeployed: true, price8: world.price8, isLive: true, refusal: world.refusal, quoted: true, isLoading: false, isError: false }),
		useCollateralParams: () => ({ minRatioPercent: 130, liquidationRatioPercent: 110, liquidationPenaltyPercent: 5, active: true, isLoading: false }),
		useVaultMinDebt: () => 1_000n * 10n ** 18n,
		useOriginationFee: () => ({ bps: 5n, exempt: false }),
		// The contract's own limits, from the real maths, on the collateral the deposit leaves.
		useMintCapacity: (
			_chainId: unknown,
			_token: unknown,
			collateralAmount: bigint | undefined,
			currentDebt: bigint | undefined,
			collateralPrice: bigint | undefined,
			collateralDecimals: number | undefined,
			principalDebt: bigint | undefined
		) =>
			collateralAmount === undefined || collateralPrice === undefined || collateralDecimals === undefined
				? { available: undefined, recommended: undefined, limitedBy: undefined, isLoading: false }
				: {
						...actual.computeMintCapacity({
							collateralAmount,
							collateralDecimals,
							collateralPrice,
							currentDebt: currentDebt ?? 0n,
							principalDebt: principalDebt ?? 0n,
							minRatio: 1_300_000n,
							debtCeiling: world.debtCeiling,
							totalDebt: 0n,
							perBlockCap: world.perBlockCap,
							mintedThisBlock: 0n,
							minDebt: 1_000n * 10n ** 18n,
						}),
						isLoading: false,
					},
		usePlanCheck: () => world.check,
	};
});

const start = vi.fn();
const onDepositOnly = vi.fn();
const IDLE: PlanState = { phase: 'idle', mode: 'steps', calls: [], completed: 0, hashes: [], unread: false };
const planOf = (mode: CallPlan['mode'], state: Partial<PlanState> = {}): CallPlan => ({
	mode,
	state: { ...IDLE, mode, ...state },
	isRunning: false,
	start,
	resume: vi.fn(),
	canSendInSteps: false,
	sendInSteps: vi.fn(),
	reset: vi.fn(),
});

const form = (plan: CallPlan = planOf('steps')) => <VaultDepositBorrowForm plan={plan} onDepositOnly={onDepositOnly} />;
const depositField = () => screen.getByLabelText('You deposit') as HTMLInputElement;
const borrowField = () => screen.getByLabelText('You borrow') as HTMLInputElement;
const action = () => screen.getByRole('button', { name: 'Deposit and borrow' }) as HTMLButtonElement;
const type = (deposit: string, borrow: string) => {
	fireEvent.change(depositField(), { target: { value: deposit } });
	fireEvent.change(borrowField(), { target: { value: borrow } });
};
const sent = () => start.mock.calls[0][0] as PlannedCall[];

describe('VaultDepositBorrowForm', () => {
	beforeEach(() => {
		world.connected = true;
		world.selected = PAXG;
		world.decimals = 18;
		world.balance = 5n * E18;
		world.allowance = 0n;
		world.price8 = 4_000n * 10n ** 8n;
		world.refusal = undefined;
		world.debtCeiling = 1_000_000n * E18;
		world.perBlockCap = 0n;
		world.check = { status: 'ok' };
		world.onlyPaxg = false;
		world.buyUrl = undefined;
		world.setSelectedToken.mockClear();
		start.mockClear();
		onDepositOnly.mockClear();
	});

	const minimum = () => screen.queryByText(/^The smallest loan is/);

	it('picks the collateral itself when the vault accepts one, and offers no picker', () => {
		world.onlyPaxg = true;
		world.selected = undefined;
		const { unmount } = render(form());
		expect(world.setSelectedToken).toHaveBeenCalledWith(PAXG);
		unmount();
		world.selected = PAXG;
		render(form());
		expect(screen.queryByRole('button', { name: /Choose token/ })).toBeNull();
		expect(document.querySelector('[data-token-pill]')?.closest('button')).toBeNull();
		expect(depositField().disabled).toBe(false);
	});

	it('says what the smallest loan takes before anything is typed, until the deposit carries it', () => {
		render(form());
		// 1,000 at 130% with the margin Max leaves, at $4,000 an ounce: 0.3259, rounded up.
		expect(minimum()?.textContent).toBe('The smallest loan is 1,000 GSUSD, which takes at least 0.33 PAXG. ');
		expect(screen.getByText('Minimum 1,000 GSUSD')).toBeTruthy();
		fireEvent.change(depositField(), { target: { value: '0.32' } });
		expect(minimum()).toBeTruthy();
		fireEvent.change(depositField(), { target: { value: '0.33' } });
		expect(minimum()).toBeNull();
		expect(screen.getByRole('button', { name: /^Max: 1,0\d\d GSUSD$/ })).toBeTruthy();
	});

	it('shows what the deposit is worth', () => {
		render(form());
		fireEvent.change(depositField(), { target: { value: '0.5' } });
		expect(screen.getByText('$2,000.00')).toBeTruthy();
	});

	it('says one thing about an amount, not two', () => {
		render(form());
		type('0.3', '800');
		expect(screen.getByText(/^This deposit is too small to borrow the 1,000 GSUSD minimum\./)).toBeTruthy();
		expect(screen.queryByText(/A vault must owe at least/)).toBeNull();
	});

	it('shows a reader with no gold where to get it, and nobody else', () => {
		world.buyUrl = 'https://app.uniswap.org/swap?x';
		const link = () => screen.queryByRole('link', { name: 'Get PAXG on Uniswap, opens in a new tab' });
		const { rerender } = render(form());
		expect(link()).toBeNull();
		world.balance = undefined;
		rerender(form());
		expect(link()).toBeNull();
		world.balance = 0n;
		rerender(form());
		expect(link()?.getAttribute('href')).toBe(world.buyUrl);
		world.connected = false;
		rerender(form());
		expect(link()?.getAttribute('rel')).toBe('noopener noreferrer');
	});

	it('asks a visitor with no wallet to connect, and to choose a token before an amount', () => {
		world.connected = false;
		world.selected = undefined;
		render(form());
		expect(screen.getByRole('button', { name: 'Connect Wallet' })).toBeTruthy();
		expect(screen.queryByRole('button', { name: 'Deposit and borrow' })).toBeNull();
		expect(screen.getByRole('button', { name: /Choose token/ })).toBeTruthy();
		expect(depositField().disabled).toBe(true);
	});

	it('offers nothing to send until both amounts are entered', () => {
		render(form());
		expect(action().disabled).toBe(true);
		fireEvent.change(depositField(), { target: { value: '1' } });
		expect(action().disabled).toBe(true);
		expect(screen.queryByRole('alert')).toBeNull();
	});

	it('refuses a deposit above the balance in the words of the deposit form', () => {
		render(form());
		type('6', '1000');
		expect(screen.getByText('More than your balance')).toBeTruthy();
		expect(depositField().getAttribute('aria-invalid')).toBe('true');
		expect(action().disabled).toBe(true);
	});

	it('takes whole GSUSD only, refused at the keystroke as on the mint tab', () => {
		render(form());
		type('1', '1000');
		fireEvent.change(borrowField(), { target: { value: '1000.5' } });
		expect(borrowField().value).toBe('1000');
	});

	it('shows the position both steps leave, from the mint preview, before anything is confirmed', () => {
		render(form());
		type('1', '1000');
		// 1 PAXG at $4,000 against 1,000 GSUSD: 400%, liquidated below 1,000 x 110% per ounce.
		expect(screen.getByText('400.0%')).toBeTruthy();
		expect(screen.getByText('$1,100.00')).toBeTruthy();
		expect(screen.getByText('1,000.00 GSUSD')).toBeTruthy();
		expect(screen.getByText('999.50 GSUSD')).toBeTruthy();
		expect(action().disabled).toBe(false);
	});

	it('refuses a loan below the minimum debt', () => {
		render(form());
		type('1', '500');
		expect(screen.getByText('A vault must owe at least 1,000 GSUSD')).toBeTruthy();
		expect(action().disabled).toBe(true);
	});

	it('refuses a loan that would leave the ratio below the minimum, and names the most the deposit carries', () => {
		render(form());
		type('1', '3500');
		// 4,000 / 130% is 3,076.92; Max leaves 0.25% of that unused and rounds down.
		expect(screen.getByText('The most you can borrow against this deposit now is 3,069 GSUSD. The limit is set by your collateral ratio.')).toBeTruthy();
		expect(action().disabled).toBe(true);
	});

	it('keeps the margin Max leaves under the ratio: a loan inside the ratio but inside the margin is refused', () => {
		render(form());
		type('1', '3076');
		expect(screen.queryByText('Ratio would drop below 130%')).toBeNull();
		expect(borrowField().getAttribute('aria-invalid')).toBe('true');
		expect(action().disabled).toBe(true);
		fireEvent.click(screen.getByRole('button', { name: 'Max: 3,069 GSUSD' }));
		expect(borrowField().value).toBe('3069');
		expect(action().disabled).toBe(false);
	});

	it('refuses a loan above the debt ceiling or the per-block cap', () => {
		world.debtCeiling = 1_500n * E18;
		const { unmount } = render(form());
		type('1', '2000');
		expect(screen.getByText(/The most you can borrow against this deposit now is 1,500 GSUSD. The limit is set by this collateral debt ceiling\./)).toBeTruthy();
		expect(action().disabled).toBe(true);
		unmount();
		world.debtCeiling = 1_000_000n * E18;
		world.perBlockCap = 1_200n * E18;
		render(form());
		type('1', '2000');
		expect(screen.getByText(/1,200 GSUSD. The limit is set by the protocol per-block mint cap\./)).toBeTruthy();
	});

	it('says when a deposit is too small to carry the minimum debt', () => {
		render(form());
		type('0.1', '1000');
		expect(screen.getByText('This deposit is too small to borrow the 1,000 GSUSD minimum. Deposit more, or deposit without borrowing.')).toBeTruthy();
	});

	it('says why when the oracle refuses a borrowing price for the token', () => {
		world.refusal = 'Off gold band';
		render(form());
		type('1', '1000');
		expect(screen.getByRole('alert').textContent).toContain('Borrowing against this gold token is paused while its market price sits outside the band');
		expect(action().disabled).toBe(true);
	});

	it('shows the reason the chain gives when the plan would be refused, such as a pause', () => {
		world.check = { status: 'fails', index: 2, error: new Error('The guardian has paused this action.') };
		render(form());
		type('1', '1000');
		expect(screen.getByRole('alert').textContent).toBe('The guardian has paused this action.');
		expect(action().disabled).toBe(true);
	});

	it('is one confirmation for all three steps on a wallet that batches', () => {
		render(form(planOf('batch')));
		type('1', '1000');
		expect(screen.getByText('Your wallet sends these 3 steps as one transaction and asks you once. Either all of them happen or none do.')).toBeTruthy();
		fireEvent.click(action());
		const dialog = within(screen.getByRole('dialog'));
		expect(dialog.getByRole('heading', { name: 'Review deposit and borrow' })).toBeTruthy();
		expect(dialog.getAllByRole('listitem').map((row) => row.textContent)).toEqual([
			expect.stringContaining('Allow the vault to take 1 PAXG'),
			expect.stringContaining('Deposit 1 PAXG as collateral'),
			expect.stringContaining('Borrow 1,000 GSUSD against it'),
		]);
		expect(dialog.getByText(/asks you once/)).toBeTruthy();
		expect(dialog.getByText('400.0%')).toBeTruthy();
		expect(dialog.getByText('$1,100.00 per ounce')).toBeTruthy();
		fireEvent.click(dialog.getByRole('button', { name: 'Confirm deposit and borrow' }));
		expect(sent().map((call) => call.step)).toEqual(['approve-collateral', 'deposit', 'mint']);
	});

	it('is three steps without batching when the vault may not yet move the collateral, for the exact deposit', () => {
		render(form());
		type('1', '1000');
		expect(screen.getByText('Your wallet will ask you 3 times, once per step. Each step is sent as soon as the one before it confirms.')).toBeTruthy();
		fireEvent.click(action());
		fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm deposit and borrow' }));
		expect(sent().map((call) => [call.step, call.args])).toEqual([
			['approve-collateral', [VAULT, E18]],
			['deposit', [PAXG, E18]],
			['mint', [1_000n * E18]],
		]);
	});

	it('is two steps without batching when the allowance already covers the deposit', () => {
		world.allowance = 2n * E18;
		render(form());
		type('1', '1000');
		expect(screen.getByText(/ask you 2 times, once per step/)).toBeTruthy();
		fireEvent.click(action());
		expect(within(screen.getByRole('dialog')).getAllByRole('listitem')).toHaveLength(2);
	});

	it('moves XAUT in its six decimals and GSUSD in eighteen', () => {
		world.selected = XAUT;
		world.decimals = 6;
		world.balance = 3_000_000n;
		world.allowance = 1_000_000n;
		render(form());
		type('1.5', '2000');
		// 1.5 XAUT at $4,000 against 2,000 GSUSD.
		expect(screen.getByText('300.0%')).toBeTruthy();
		fireEvent.click(action());
		fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm deposit and borrow' }));
		expect(sent().map((call) => [call.step, call.args])).toEqual([
			['approve-collateral', [VAULT, 1_500_000n]],
			['deposit', [XAUT, 1_500_000n]],
			['mint', [2_000n * E18]],
		]);
	});

	it('says the collateral was deposited and nothing was borrowed when the run stops after the deposit', () => {
		const { rerender } = render(form());
		type('1', '1000');
		fireEvent.click(action());
		fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm deposit and borrow' }));
		const rejected = new Error('User rejected the request.');
		rerender(form(planOf('steps', { phase: 'failed', calls: sent(), completed: 2, failure: { kind: 'wallet', error: rejected } })));
		const dialog = within(screen.getByRole('dialog'));
		expect(dialog.getByRole('heading', { name: 'Stopped at step 3 of 3' })).toBeTruthy();
		expect(dialog.getByRole('status').textContent).toContain(
			'Your 1 PAXG was deposited as collateral and nothing was borrowed. Try the step again, or close this and borrow later on the Mint tab.'
		);
		expect(dialog.getByRole('button', { name: 'Try step 3 again' })).toBeTruthy();
		// The amounts stay: nothing is cleared until a run has finished.
		fireEvent.click(dialog.getAllByRole('button', { name: 'Close' })[0]);
		expect(depositField().value).toBe('1');
	});

	it('states what was done once every step has confirmed, and clears the form when the dialog closes', () => {
		const { rerender } = render(form());
		type('1', '1000');
		fireEvent.click(action());
		fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm deposit and borrow' }));
		rerender(form(planOf('steps', { phase: 'done', calls: sent(), completed: 3 })));
		const dialog = within(screen.getByRole('dialog'));
		expect(dialog.getByRole('heading', { name: 'Confirmed' })).toBeTruthy();
		expect(dialog.getByRole('status').textContent).toContain('Deposited 1 PAXG and borrowed 1,000 GSUSD.');
		fireEvent.click(dialog.getAllByRole('button', { name: 'Close' })[0]);
		expect(depositField().value).toBe('');
		expect(borrowField().value).toBe('');
	});

	it('leaves the plain deposit one press away', () => {
		render(form());
		fireEvent.click(screen.getByRole('button', { name: 'Deposit without borrowing' }));
		expect(onDepositOnly).toHaveBeenCalledTimes(1);
	});
});
