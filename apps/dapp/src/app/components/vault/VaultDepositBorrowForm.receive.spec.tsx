import { fireEvent, render, screen, within } from '@testing-library/react';
import { decodeFunctionData, getAddress } from 'viem';
import { vi } from 'vitest';
import { uniswapSwapRouter02Abi } from '@goldstandard/constants';
import type { CallPlan, PlanState, PlannedCall } from '@goldstandard/hooks';
// Before the form: the hooks mock below builds its tokens from these when the form first loads it.
import { CurrencyAmount, Token } from '@goldstandard/models';
import { MemoryRouter } from 'react-router-dom';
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
	routeOn: true,
	paySymbol: 'USDC' as string | undefined,
	gsusdAllowance: 0n as bigint | undefined,
	readsFail: false,
	quote: { proceeds: undefined as bigint | undefined, isLoading: false, notEnoughLiquidity: false, isError: false },
	quoted: [] as (bigint | undefined)[],
	poolHolds: undefined as bigint | undefined,
}));

const ROUTE = vi.hoisted(() => ({
	router: { address: '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45', abi: [] },
	quoter: { address: '0x61fFE014bA17989E743c5F6cB21bF9697530B21e', abi: [] },
	payToken: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
	gsusd: '0x24C3597eF975bdB565fd146f61438Ef14e15601D',
	poolFee: 500,
}));

vi.mock('wagmi', () => ({ useAccount: () => ({ address: world.connected ? ACCOUNT : undefined, isConnected: world.connected }) }));

vi.mock('../Guard', () => ({
	Connection: ({ children }: { children: React.ReactNode }) => (world.connected ? children : <button type="button">Connect Wallet</button>),
	Chain: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock('@goldstandard/constants', async (importOriginal) => ({
	...(await importOriginal<typeof import('@goldstandard/constants')>()),
	getGoldVaultContractConfig: () => ({ address: VAULT, abi: [] }),
	getUsdcRoute: () => (world.routeOn ? ROUTE : undefined),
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
		useActiveCollateralTokens: () => tokens,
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
		useUsdcRouteReads: () => ({
			route: world.routeOn ? ROUTE : undefined,
			// The token's own facts need no wallet; the wallet's side of it does.
			payDecimals: world.readsFail ? undefined : 6,
			paySymbol: world.paySymbol,
			payBalance: 0n,
			payAllowance: 0n,
			gsusdBalance: 250n * 10n ** 18n,
			gsusdAllowance: world.connected && !world.readsFail ? world.gsusdAllowance : undefined,
			isLoading: false,
			isError: world.readsFail,
		}),
		// The floor is the real one: the quote hook's own arithmetic on the mocked answer.
		useGsusdSellQuote: (_chainId: unknown, sold: bigint | undefined) => {
			world.quoted.push(sold);
			const asked = sold !== undefined;
			return {
				...actual.readSellQuote(asked ? world.quote.proceeds : undefined),
				isLoading: asked && world.quote.isLoading,
				notEnoughLiquidity: asked && world.quote.notEnoughLiquidity,
				isError: asked && world.quote.isError,
			};
		},
		usePoolPayBalance: (_chainId: unknown, enabled: boolean) => (enabled ? world.poolHolds : undefined),
		useSwapDeadline: () => 1_800_000_000n,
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

const form = (plan: CallPlan = planOf('steps'), address = '/vault') => (
	<MemoryRouter initialEntries={[address]}>
		<VaultDepositBorrowForm plan={plan} onDepositOnly={onDepositOnly} />
	</MemoryRouter>
);
const depositField = () => screen.getByLabelText('You deposit') as HTMLInputElement;
const borrowField = () => screen.getByLabelText('You borrow') as HTMLInputElement;
const action = () => screen.getByRole('button', { name: 'Deposit and borrow' }) as HTMLButtonElement;
const type = (deposit: string, borrow: string) => {
	fireEvent.change(depositField(), { target: { value: deposit } });
	fireEvent.change(borrowField(), { target: { value: borrow } });
};
const sent = () => start.mock.calls[0][0] as PlannedCall[];

/** What a mint of 1,000 GSUSD delivers at the 5 basis point fee: the amount the sale is of. */
const DELIVERED = 999_500_000_000_000_000_000n;
const ROUTER = ROUTE.router.address;
const option = (name: string) => screen.getByRole('radio', { name }) as HTMLButtonElement;
const chooseUsdc = () => fireEvent.click(option('Receive USDC'));
const confirm = () => {
	fireEvent.click(action());
	fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm deposit and borrow' }));
};
/** The swap inside the router's multicall of a planned sale. */
const swapOf = (call: PlannedCall) => {
	const [deadline, inner] = call.args as [bigint, `0x${string}`[]];
	return { deadline, swap: decodeFunctionData({ abi: uniswapSwapRouter02Abi, data: inner[0] }) };
};

describe('VaultDepositBorrowForm with the GSUSD/USDC route', () => {
	beforeEach(() => {
		world.poolHolds = undefined;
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
		world.routeOn = true;
		world.paySymbol = 'USDC';
		world.gsusdAllowance = 0n;
		world.readsFail = false;
		// 999.50 GSUSD for 999.00 USDC: five basis points under a dollar, the pool's own fee.
		world.quote = { proceeds: 999_000_000n, isLoading: false, notEnoughLiquidity: false, isError: false };
		world.quoted = [];
		start.mockClear();
		onDepositOnly.mockClear();
	});

	it('offers no choice in a build without the route', () => {
		world.routeOn = false;
		render(form());
		type('1', '1000');
		expect(screen.queryByRole('radiogroup')).toBeNull();
		expect(screen.queryByText(/USDC/)).toBeNull();
		confirm();
		expect(sent().map((call) => call.step)).toEqual(['approve-collateral', 'deposit', 'mint']);
	});

	it('starts on GSUSD, adds one control and nothing else, and sends the plan it always did', () => {
		render(form());
		const group = screen.getByRole('radiogroup', { name: 'What you receive' });
		expect(within(group).getAllByRole('radio').map((radio) => [radio.textContent, radio.getAttribute('aria-checked')])).toEqual([
			['Receive GSUSD', 'true'],
			['Receive USDC', 'false'],
		]);
		type('1', '1000');
		expect(screen.queryByText(/You receive about/)).toBeNull();
		expect(screen.queryByText('Reading the pool price.')).toBeNull();
		expect(screen.getByText(/You receive/).textContent).toContain('999.50 GSUSD');
		// Nothing is quoted for a borrower who keeps the GSUSD.
		expect(world.quoted.every((sold) => sold === undefined)).toBe(true);
		confirm();
		expect(sent().map((call) => call.step)).toEqual(['approve-collateral', 'deposit', 'mint']);
	});

	it('names the option by the symbol the token gives', () => {
		world.paySymbol = 'USDT';
		render(form());
		expect(option('Receive USDT')).toBeTruthy();
	});

	it('is one stop in the tab order, moved by the arrow keys, with every option a full tap target', () => {
		render(form());
		expect([option('Receive GSUSD').tabIndex, option('Receive USDC').tabIndex]).toEqual([0, -1]);
		fireEvent.keyDown(option('Receive GSUSD'), { key: 'ArrowRight' });
		expect(option('Receive USDC').getAttribute('aria-checked')).toBe('true');
		expect(document.activeElement).toBe(option('Receive USDC'));
		expect([option('Receive GSUSD').tabIndex, option('Receive USDC').tabIndex]).toEqual([-1, 0]);
		fireEvent.keyDown(option('Receive USDC'), { key: 'ArrowLeft' });
		expect(option('Receive GSUSD').getAttribute('aria-checked')).toBe('true');
		for (const radio of screen.getAllByRole('radio')) {
			expect(radio.className).toContain('min-h-11');
			expect(radio.className).toContain('focus-visible:ring-2');
		}
	});

	it('starts on USDC when the address says ?receive=usdc, and on GSUSD for anything else', () => {
		const { unmount } = render(form(planOf('steps'), '/vault?receive=usdc'));
		expect(option('Receive USDC').getAttribute('aria-checked')).toBe('true');
		unmount();
		render(form(planOf('steps'), '/vault?receive=gold'));
		expect(option('Receive GSUSD').getAttribute('aria-checked')).toBe('true');
	});

	it('quotes the sale of exactly what the mint delivers, and says what it brings and at what price', () => {
		render(form());
		type('1', '1000');
		chooseUsdc();
		expect(world.quoted.at(-1)).toBe(DELIVERED);
		expect(screen.getByText(/You receive about/).textContent).toBe('You receive about 999.00 USDC, at 0.9995 USDC per GSUSD.');
		expect(screen.getByText(/The mint sends you/).textContent).toBe(
			'The mint sends you 999.50 GSUSD after the 0.05% mint fee, and that is what is sold for USDC. Your vault owes the full amount.'
		);
		expect(screen.queryByRole('alert')).toBeNull();
		expect(action().disabled).toBe(false);
	});

	it('appends an exact approval of GSUSD and the sale, with the floor 0.50% under the quote', () => {
		render(form());
		type('1', '1000');
		chooseUsdc();
		expect(screen.getByText(/ask you 5 times, once per step/)).toBeTruthy();
		fireEvent.click(action());
		const dialog = within(screen.getByRole('dialog'));
		expect(dialog.getAllByRole('listitem').map((row) => row.textContent)).toEqual([
			expect.stringContaining('Allow the vault to take 1 PAXG'),
			expect.stringContaining('Deposit 1 PAXG as collateral'),
			expect.stringContaining('Borrow 1,000 GSUSD against it'),
			expect.stringContaining('Allow Uniswap to take 999.50 GSUSD'),
			expect.stringContaining('Sell 999.50 GSUSD for USDC on Uniswap'),
		]);
		expect(dialog.getByText('about 999.00 USDC')).toBeTruthy();
		expect(dialog.getByText('994.00 USDC')).toBeTruthy();
		fireEvent.click(dialog.getByRole('button', { name: 'Confirm deposit and borrow' }));
		const calls = sent();
		expect(calls.map((call) => call.step)).toEqual(['approve-collateral', 'deposit', 'mint', 'approve-sell', 'sell']);
		expect(calls[2].args).toEqual([1_000n * E18]);
		expect([calls[3].address, calls[3].functionName, calls[3].args]).toEqual([ROUTE.gsusd, 'approve', [ROUTER, DELIVERED]]);
		expect([calls[4].address, calls[4].functionName]).toEqual([ROUTER, 'multicall']);
		expect(swapOf(calls[4])).toEqual({
			deadline: 1_800_000_000n,
			swap: {
				functionName: 'exactInputSingle',
				args: [
					{
						tokenIn: ROUTE.gsusd,
						tokenOut: ROUTE.payToken,
						fee: 500,
						recipient: getAddress(ACCOUNT),
						amountIn: DELIVERED,
						// 999.00 less 0.50% is 994.005.
						amountOutMinimum: 994_005_000n,
						sqrtPriceLimitX96: 0n,
					},
				],
			},
		});
	});

	it('leaves the GSUSD approval out when the router may already move the amount, and sells no more than the mint delivers', () => {
		world.gsusdAllowance = DELIVERED;
		render(form());
		type('1', '1000');
		chooseUsdc();
		confirm();
		expect(sent().map((call) => call.step)).toEqual(['approve-collateral', 'deposit', 'mint', 'sell']);
	});

	it('says it is reading the pool price until the pool answers, and offers no plan meanwhile', () => {
		world.quote = { proceeds: undefined, isLoading: true, notEnoughLiquidity: false, isError: false };
		render(form());
		type('1', '1000');
		chooseUsdc();
		expect(screen.getByText('Reading the pool price.')).toBeTruthy();
		expect(action().disabled).toBe(true);
	});

	it('warns from a 1.00% discount with what the sale gives up, and still offers the plan', () => {
		world.quote = { ...world.quote, proceeds: 989_500_000n };
		render(form());
		type('1', '1000');
		chooseUsdc();
		const warning = 'The pool is thin for an amount this size: selling 999.50 GSUSD here gives up about $10.00 against one dollar for each GSUSD. Borrowing less gives up less.';
		expect(screen.getByText(warning)).toBeTruthy();
		expect(action().disabled).toBe(false);
		fireEvent.click(action());
		expect(within(screen.getByRole('dialog')).getByText(warning)).toBeTruthy();
	});

	it('says nothing of a thin pool just under the 1.00% line', () => {
		world.quote = { ...world.quote, proceeds: 989_600_000n };
		render(form());
		type('1', '1000');
		chooseUsdc();
		expect(screen.queryByText(/The pool is thin/)).toBeNull();
		expect(action().disabled).toBe(false);
	});

	it('offers a sale at exactly a 2.00% discount and none above it, saying why and what to do', () => {
		world.quote = { ...world.quote, proceeds: 979_510_000n };
		const { unmount } = render(form());
		type('1', '1000');
		chooseUsdc();
		expect(action().disabled).toBe(false);
		unmount();
		world.quote = { ...world.quote, proceeds: 979_509_999n };
		render(form());
		type('1', '1000');
		chooseUsdc();
		expect(screen.getByRole('alert').textContent).toBe(
			'The pool is too thin to sell 999.50 GSUSD: the sale would give up about $19.99, more than 2% of it. Borrow less, or receive GSUSD and sell it in parts.'
		);
		expect(screen.queryByText(/You receive about/)).toBeNull();
		expect(action().disabled).toBe(true);
		// Receiving GSUSD is still on offer: the loan itself is sound.
		fireEvent.click(option('Receive GSUSD'));
		expect(screen.queryByRole('alert')).toBeNull();
		expect(action().disabled).toBe(false);
	});

	it('offers no plan when the pool cannot take the amount, or its price cannot be read', () => {
		world.quote = { proceeds: undefined, isLoading: false, notEnoughLiquidity: true, isError: false };
		const { unmount } = render(form());
		type('1', '1000');
		chooseUsdc();
		expect(screen.getByRole('alert').textContent).toBe(
			'The GSUSD market cannot take 999.50 GSUSD right now. Borrow less, or receive GSUSD and sell it in parts.'
		);
		expect(action().disabled).toBe(true);
		unmount();
		world.quote = { proceeds: undefined, isLoading: false, notEnoughLiquidity: false, isError: true };
		render(form());
		type('1', '1000');
		chooseUsdc();
		expect(screen.getByRole('alert').textContent).toBe(
			'The pool price could not be read, so the sale cannot be offered. Check your connection; it is asked for again every few seconds.'
		);
		expect(action().disabled).toBe(true);
	});

	it('offers no plan when the wallet could not be read for the sale', () => {
		world.readsFail = true;
		render(form());
		type('1', '1000');
		chooseUsdc();
		expect(screen.getByRole('alert').textContent).toBe('Your wallet could not be read for the sale to USDC. Check your connection; it is read again shortly.');
		expect(action().disabled).toBe(true);
	});

	it('shows a visitor with no wallet what a loan would bring in USDC', () => {
		world.connected = false;
		world.quote.proceeds = 998_500_000n;
		render(form(planOf('steps'), '/vault?receive=usdc'));
		type('1', '1000');
		expect(screen.getByText('998.50 USDC')).toBeTruthy();
		expect(screen.getByRole('button', { name: 'Connect Wallet' })).toBeTruthy();
		expect(screen.queryByRole('alert')).toBeNull();
	});

	it('says what the pool can pay before an amount is typed, and again beside a loan it cannot', () => {
		world.connected = false;
		world.poolHolds = 5_416_098_727n;
		const depth = 'The pool holds 5,416 USDC right now, so no loan can pay out more than that in USDC.';
		render(form(planOf('steps'), '/vault?receive=usdc'));
		expect(screen.getByText(depth)).toBeTruthy();
		world.quote.proceeds = 999_000_000n;
		type('4', '1000');
		expect(screen.queryByText(depth)).toBeNull();
		world.quote.proceeds = 5_416_097_725n;
		type('4', '10000');
		expect(screen.getByText(depth)).toBeTruthy();
		expect(screen.getByRole('alert').textContent).toMatch(/^The pool is too thin to sell 9,995\.00 GSUSD:.*Borrow less, or receive GSUSD and sell it in parts\.$/);
	});

	it('says nothing of the pool while GSUSD is what the borrower receives', () => {
		world.poolHolds = 5_416_098_727n;
		render(form());
		expect(screen.queryByText(/The pool holds/)).toBeNull();
	});

	it('says the loan is open and nothing was sold when the run stops after the mint', () => {
		const { rerender } = render(form());
		type('1', '1000');
		chooseUsdc();
		confirm();
		const rejected = new Error('User rejected the request.');
		rerender(form(planOf('steps', { phase: 'failed', calls: sent(), completed: 3, failure: { kind: 'wallet', error: rejected } })));
		const dialog = within(screen.getByRole('dialog'));
		expect(dialog.getByRole('heading', { name: 'Stopped at step 4 of 5' })).toBeTruthy();
		expect(dialog.getByRole('status').textContent).toContain(
			'Your loan is open: your vault owes 1,000 GSUSD and the 999.50 GSUSD is in your wallet. Nothing was sold. Try the step again, or close this and keep the GSUSD.'
		);
		expect(dialog.getByRole('button', { name: 'Try step 4 again' })).toBeTruthy();
	});

	it('says the same, and that Uniswap may now take the GSUSD, when it stops after the approval', () => {
		const { rerender } = render(form());
		type('1', '1000');
		chooseUsdc();
		confirm();
		rerender(form(planOf('steps', { phase: 'failed', calls: sent(), completed: 4, failure: { kind: 'reverted', error: null } })));
		const dialog = within(screen.getByRole('dialog'));
		expect(dialog.getByRole('heading', { name: 'Stopped at step 5 of 5' })).toBeTruthy();
		expect(dialog.getByRole('status').textContent).toContain(
			'Your loan is open: your vault owes 1,000 GSUSD and the 999.50 GSUSD is in your wallet. Uniswap may now take it, but nothing was sold.'
		);
	});

	it('states the sale once every step has confirmed, from the figures that were confirmed', () => {
		const { rerender } = render(form());
		type('1', '1000');
		chooseUsdc();
		confirm();
		// A later quote does not rewrite a run that is finished.
		world.quote = { ...world.quote, proceeds: 900_000_000n };
		rerender(form(planOf('steps', { phase: 'done', calls: sent(), completed: 5 })));
		const dialog = within(screen.getByRole('dialog'));
		expect(dialog.getByRole('status').textContent).toContain(
			'Deposited 1 PAXG, borrowed 1,000 GSUSD and sold 999.50 GSUSD for USDC. The USDC is in your wallet.'
		);
		expect(dialog.getByText('about 999.00 USDC')).toBeTruthy();
	});
});
