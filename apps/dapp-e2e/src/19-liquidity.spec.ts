import { expect, test } from '@playwright/test';
import { createPublicClient, encodeFunctionData, http, maxUint256, parseAbi, parseEther, parseUnits, type Address, type Hash, type Hex } from 'viem';
import { POOL_VICTIM, RPC, VICTIM, WALLET, balanceOf, deployment, expectWalletConnected, fill, openDialog, setAllowance } from './helpers';

/**
 * Liquidity on the Earn page: the wallet adds GSUSD and USDC to the local GSUSD/USDC pool in
 * the page's one price band, sees the position listed as in range, collects the fees a trade
 * leaves it and removes it, and the tokens come back. The e2e wallet does not batch, so the
 * deposit goes one transaction per step: two approvals, then the mint.
 *
 * The suites before this one trade on the pool and spend the wallet's GSUSD, so the pool is
 * first brought back to one dollar and the wallet topped up, straight on the chain.
 */
const client = createPublicClient({ transport: http(RPC) });
const abi = parseAbi([
	'function factory() view returns (address)',
	'function getPool(address, address, uint24) view returns (address)',
	'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16, uint16, uint16, uint8, bool)',
	'function balanceOf(address) view returns (uint256)',
	'function approve(address spender, uint256 amount) returns (bool)',
	'function transfer(address to, uint256 amount) returns (bool)',
	'function mint(address to, uint256 amount)',
	'function vaults(address) view returns (address collateralToken, uint256 collateralAmount, uint256 debtAmount)',
	'function quoteBorrowPrice(address token) view returns (uint256)',
	'function deposit(address token, uint256 amount)',
	'function exactInputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountOut)',
]);
const vaultMint = parseAbi(['function mint(uint256 amount)']);
const Q96 = 1n << 96n;

/** Sends a transaction straight to the node, which signs for its own accounts, and waits for it to mine. */
async function send(to: string, data: Hex, from: Address = WALLET): Promise<void> {
	const hash = await client.request<{ Method: 'eth_sendTransaction'; Parameters: [unknown]; ReturnType: Hash }>({
		method: 'eth_sendTransaction',
		params: [{ from, to, data }],
	});
	const receipt = await client.waitForTransactionReceipt({ hash });
	if (receipt.status !== 'success') throw new Error(`A setup transaction to ${to} reverted.`);
}

interface Market {
	gsusd: Address;
	usdc: Address;
	manager: Address;
	router: Address;
	pool: Address;
	fee: number;
	gsusdIsToken0: boolean;
	/** The pool's square root price with one GSUSD at exactly one USDC. */
	parSqrtPrice: bigint;
}

async function market(env: Record<string, string>): Promise<Market> {
	const gsusd = env['VITE_GUSD_ADDRESS'] as Address;
	const usdc = env['VITE_GSUSD_MARKET_TOKEN'] as Address;
	const manager = env['VITE_LP_POSITION_MANAGER'] as Address;
	const fee = Number(env['VITE_USDC_ROUTE_POOL_FEE']);
	const factory = await client.readContract({ address: manager, abi, functionName: 'factory' });
	const pool = await client.readContract({ address: factory, abi, functionName: 'getPool', args: [gsusd, usdc, fee] });
	const gsusdIsToken0 = gsusd.toLowerCase() < usdc.toLowerCase();
	return {
		gsusd,
		usdc,
		manager,
		router: env['VITE_USDC_ROUTE_ROUTER'] as Address,
		pool,
		fee,
		gsusdIsToken0,
		// GSUSD has 18 decimals and the local USDC 6: the raw price at par is 1e-12 or 1e12.
		parSqrtPrice: gsusdIsToken0 ? Q96 / 10n ** 6n : Q96 * 10n ** 6n,
	};
}

/**
 * Leaves the wallet holding at least `least` GSUSD. The earlier suites park the wallet's GSUSD
 * with the two victim accounts, so it is taken back from them first; only what is still
 * missing is minted, from the wallet's vault against fresh gold at four times its value.
 */
async function ensureGsusd(env: Record<string, string>, least: bigint): Promise<void> {
	const gsusd = env['VITE_GUSD_ADDRESS'];
	for (const holder of [VICTIM, POOL_VICTIM]) {
		const short = least - (await balanceOf(gsusd));
		if (short <= 0n) return;
		const spare = await balanceOf(gsusd, holder);
		const moved = spare < short ? spare : short;
		if (moved > 0n) await send(gsusd, encodeFunctionData({ abi, functionName: 'transfer', args: [WALLET, moved] }), holder);
	}
	const held = await balanceOf(gsusd);
	if (held >= least) return;
	const vault = env['VITE_GOLD_VAULT_ADDRESS'] as Address;
	const [heldToken, collateral] = await client.readContract({ address: vault, abi, functionName: 'vaults', args: [WALLET] });
	const token = (collateral > 0n ? heldToken : env['VITE_PAXG_ADDRESS']) as Address;
	const decimals = token.toLowerCase() === env['VITE_XAUT_ADDRESS'].toLowerCase() ? 6n : 18n;
	const price8 = await client.readContract({ address: env['VITE_GOLD_ORACLE_ADDRESS'] as Address, abi, functionName: 'quoteBorrowPrice', args: [token] });
	// The origination fee comes out of what is delivered, so a little more is minted.
	const amount = ((least - held) * 101n) / 100n;
	const gold = (amount * 4n * 10n ** 8n) / (price8 * 10n ** (18n - decimals)) + 1n;
	await send(token, encodeFunctionData({ abi, functionName: 'approve', args: [vault, maxUint256] }));
	await send(vault, encodeFunctionData({ abi, functionName: 'deposit', args: [token, gold] }));
	await send(vault, encodeFunctionData({ abi: vaultMint, functionName: 'mint', args: [amount] }));
}

async function ensureUsdc(usdc: Address, least: bigint): Promise<void> {
	const held = await balanceOf(usdc);
	if (held < least) await send(usdc, encodeFunctionData({ abi, functionName: 'mint', args: [WALLET, least - held] }));
}

/** Sells `amountIn` of one token for the other from the wallet, stopping at `priceLimit` when one is given. */
async function swap(m: Market, tokenIn: Address, amountIn: bigint, priceLimit = 0n): Promise<void> {
	await setAllowance(tokenIn, m.router, amountIn);
	const params = { tokenIn, tokenOut: tokenIn === m.gsusd ? m.usdc : m.gsusd, fee: m.fee, recipient: WALLET, amountIn, amountOutMinimum: 0n, sqrtPriceLimitX96: priceLimit };
	await send(m.router, encodeFunctionData({ abi, functionName: 'exactInputSingle', args: [params] }));
	await setAllowance(tokenIn, m.router, 0n);
}

/**
 * Brings the pool back to one dollar: the earlier suites buy GSUSD on it, which leaves the
 * price outside the band the page adds liquidity in. The swap carries par as its price limit,
 * so it takes only what it needs to get there.
 */
async function restorePar(env: Record<string, string>, m: Market): Promise<void> {
	const [sqrtPrice] = await client.readContract({ address: m.pool, abi, functionName: 'slot0' });
	if (sqrtPrice === m.parSqrtPrice) return;
	// A raw price above par means token0 is dear: GSUSD when it is token0, USDC otherwise.
	const gsusdIsDear = sqrtPrice > m.parSqrtPrice === m.gsusdIsToken0;
	if (gsusdIsDear) {
		await ensureGsusd(env, parseEther('6000'));
		await swap(m, m.gsusd, parseEther('5000'), m.parSqrtPrice);
	} else {
		await ensureUsdc(m.usdc, parseUnits('6000', 6));
		await swap(m, m.usdc, parseUnits('5000', 6), m.parSqrtPrice);
	}
	const [after] = await client.readContract({ address: m.pool, abi, functionName: 'slot0' });
	if (after !== m.parSqrtPrice) throw new Error('The GSUSD/USDC pool could not be brought back to one dollar.');
}

const positionsHeld = (manager: Address) => client.readContract({ address: manager, abi, functionName: 'balanceOf', args: [WALLET] });

test.describe('liquidity on the Earn page', () => {
	let env: Record<string, string>;
	let m: Market;
	test.beforeAll(async () => {
		env = deployment();
		m = await market(env);
		await restorePar(env, m);
		await ensureGsusd(env, parseEther('600'));
		await ensureUsdc(m.usdc, parseUnits('600', 6));
		// Start from no approval, so the deposit under test is the longest one: two approvals, then the mint.
		await setAllowance(m.gsusd, m.manager, 0n);
		await setAllowance(m.usdc, m.manager, 0n);
	});

	test('the landing page sends "Add liquidity" to the form', async ({ page }) => {
		await page.goto('/');
		await page.getByRole('link', { name: 'Add liquidity', exact: true }).first().click();
		await expect(page).toHaveURL(/\/pool#liquidity$/);
		await expect(page.getByLabel('GSUSD to add')).toBeInViewport();
	});

	test('adds both tokens in the band and lists the position as in range', async ({ page }) => {
		const gsusdBefore = await balanceOf(m.gsusd);
		const usdcBefore = await balanceOf(m.usdc);
		const heldBefore = await positionsHeld(m.manager);

		await page.goto('/pool#liquidity');
		await expectWalletConnected(page);
		await expect(page.getByRole('heading', { name: 'Liquidity on Uniswap' })).toBeVisible();
		await expect(page.getByText('Both tokens go in around the price, in one band: one GSUSD between $0.995 and $1.005.')).toBeVisible();
		await expect(page.getByText('$1.0000 USDC per GSUSD')).toBeVisible();

		// One amount is typed; the other follows from the pool's price.
		await fill(page.getByLabel('GSUSD to add'), '200');
		const usdcField = page.getByLabel('USDC to add');
		await expect(usdcField).toHaveValue(/^2\d\d\.\d+$/);
		const usdcTyped = parseUnits(await usdcField.inputValue(), 6);
		await page.getByRole('button', { name: 'Add liquidity', exact: true }).click();

		const dialog = openDialog(page);
		await expect(dialog.getByRole('heading', { name: 'Review liquidity' })).toBeVisible();
		await expect(dialog.getByRole('listitem')).toHaveCount(3);
		await expect(dialog).toContainText('ask you 3 times, once per step');
		await expect(dialog).toContainText('Earns fees between');
		await dialog.getByRole('button', { name: 'Confirm liquidity' }).click();
		// One dialog from the review to the end.
		await expect(dialog.getByRole('heading', { name: 'Confirmed' })).toBeVisible({ timeout: 90_000 });
		await expect(dialog).toContainText('The liquidity is in the pool and the position is in your wallet.');
		await expect(dialog.getByRole('link', { name: /View on Etherscan/ })).toHaveCount(3);
		await dialog.getByRole('button', { name: 'Close', exact: true }).first().click();
		await expect(page.getByRole('dialog')).toHaveCount(0);

		// The chain holds a new position, paid for with both tokens and no more than was stated.
		expect(await positionsHeld(m.manager)).toBe(heldBefore + 1n);
		const gsusdIn = gsusdBefore - (await balanceOf(m.gsusd));
		const usdcIn = usdcBefore - (await balanceOf(m.usdc));
		expect(gsusdIn).toBeGreaterThan(parseEther('199'));
		expect(gsusdIn).toBeLessThanOrEqual(parseEther('200'));
		expect(usdcIn).toBeGreaterThan((usdcTyped * 995n) / 1000n);
		expect(usdcIn).toBeLessThanOrEqual(usdcTyped);

		// The form is cleared and the position is listed, in range.
		await expect(page.getByLabel('GSUSD to add')).toHaveValue('');
		const position = page.getByTestId('liquidity-position');
		await expect(position).toHaveCount(1);
		await expect(position).toContainText('In range');
		await expect(position).toContainText('Earning fees and counted for points.');
		await expect(position).toContainText(/\$0\.99\d\d to \$1\.00\d\d/);
		await expect(position).toContainText(/(199\.\d\d|200\.00) GSUSD and 2\d\d\.\d\d USDC/);
	});

	test('collects the fees a trade leaves, then removes the position and gets the tokens back', async ({ page }) => {
		// A trade through the pool pays the position its share of the 0.05% fee.
		await ensureGsusd(env, parseEther('100'));
		await swap(m, m.gsusd, parseEther('40'));
		const gsusdBefore = await balanceOf(m.gsusd);
		const usdcBefore = await balanceOf(m.usdc);

		await page.goto('/pool#liquidity');
		await expectWalletConnected(page);
		const position = page.getByTestId('liquidity-position');
		await expect(position).toHaveCount(1);
		await expect(position).toContainText('In range');

		await position.getByRole('button', { name: /^Collect fees/ }).click();
		const dialog = openDialog(page);
		await expect(dialog.getByRole('heading', { name: 'Review collection' })).toBeVisible();
		await expect(dialog.getByRole('listitem')).toHaveCount(1);
		await dialog.getByRole('button', { name: 'Confirm collection' }).click();
		await expect(dialog.getByRole('heading', { name: 'Confirmed' })).toBeVisible({ timeout: 90_000 });
		await expect(dialog).toContainText('The fees are in your wallet.');
		await dialog.getByRole('button', { name: 'Close', exact: true }).first().click();
		await expect(page.getByRole('dialog')).toHaveCount(0);
		// The trade paid its fee in GSUSD, the token it sold.
		const gsusdAfterFees = await balanceOf(m.gsusd);
		expect(gsusdAfterFees).toBeGreaterThan(gsusdBefore);
		// Nothing is left to collect, and the position is still there.
		await expect(position.getByRole('button', { name: /^Collect fees/ })).toHaveCount(0);
		await expect(position).toHaveCount(1);

		await position.getByRole('button', { name: /^Remove liquidity/ }).click();
		await expect(dialog.getByRole('heading', { name: 'Review removal' })).toBeVisible();
		await expect(dialog.getByRole('listitem')).toHaveCount(1);
		await dialog.getByRole('button', { name: 'Confirm removal' }).click();
		await expect(dialog.getByRole('heading', { name: 'Confirmed' })).toBeVisible({ timeout: 90_000 });
		await expect(dialog).toContainText('The tokens and the fees are in your wallet.');
		await dialog.getByRole('button', { name: 'Close', exact: true }).first().click();
		await expect(page.getByRole('dialog')).toHaveCount(0);

		// Both tokens are back: together about the 400 dollars that went in.
		const gsusdBack = (await balanceOf(m.gsusd)) - gsusdAfterFees;
		const usdcBack = (await balanceOf(m.usdc)) - usdcBefore;
		expect(gsusdBack).toBeGreaterThan(parseEther('150'));
		expect(usdcBack).toBeGreaterThan(parseUnits('150', 6));
		const total = gsusdBack / 10n ** 12n + usdcBack;
		expect(total).toBeGreaterThan(parseUnits('400', 6));
		expect(total).toBeLessThan(parseUnits('410', 6));
		// The emptied position leaves the list; its token is not burned.
		await expect(page.getByText('You have no liquidity in this pool.')).toBeVisible();
		await expect(position).toHaveCount(0);
		expect(await positionsHeld(m.manager)).toBeGreaterThan(0n);
	});

	test('adds USDC alone below the price, where it waits, and takes it back', async ({ page }) => {
		await restorePar(env, m);
		await ensureUsdc(m.usdc, parseUnits('600', 6));
		await setAllowance(m.usdc, m.manager, 0n);
		const gsusdBefore = await balanceOf(m.gsusd);
		const usdcBefore = await balanceOf(m.usdc);

		// The name in the menu is an address too, and keeps the fragment.
		await page.goto('/earn#liquidity');
		await expect(page).toHaveURL(/\/pool#liquidity$/);
		await expectWalletConnected(page);
		await page.getByRole('radio', { name: 'USDC only' }).click();
		await expect(page.getByText(/^USDC alone goes in below the price now, from \$0\.99\d\d to \$0\.999\d,/)).toBeVisible();
		await fill(page.getByLabel('USDC to add'), '250');
		await page.getByRole('button', { name: 'Add liquidity', exact: true }).click();

		const dialog = openDialog(page);
		await expect(dialog.getByRole('listitem')).toHaveCount(2);
		await dialog.getByRole('button', { name: 'Confirm liquidity' }).click();
		await expect(dialog.getByRole('heading', { name: 'Confirmed' })).toBeVisible({ timeout: 90_000 });
		await dialog.getByRole('button', { name: 'Close', exact: true }).first().click();
		await expect(page.getByRole('dialog')).toHaveCount(0);

		// Not one unit of GSUSD went in, and the USDC did to within the rounding of the pool.
		expect(await balanceOf(m.gsusd)).toBe(gsusdBefore);
		const usdcIn = usdcBefore - (await balanceOf(m.usdc));
		expect(usdcIn).toBeLessThanOrEqual(parseUnits('250', 6));
		expect(usdcIn).toBeGreaterThanOrEqual(parseUnits('250', 6) - 1n);
		const position = page.getByTestId('liquidity-position');
		await expect(position).toHaveCount(1);
		await expect(position).toContainText('Waiting');
		await expect(position).toContainText('Counted for points while it waits below the price.');

		await position.getByRole('button', { name: /^Remove liquidity/ }).click();
		await dialog.getByRole('button', { name: 'Confirm removal' }).click();
		await expect(dialog.getByRole('heading', { name: 'Confirmed' })).toBeVisible({ timeout: 90_000 });
		await dialog.getByRole('button', { name: 'Close', exact: true }).first().click();
		await expect(position).toHaveCount(0);
		expect(await balanceOf(m.usdc)).toBeGreaterThanOrEqual(usdcBefore - 2n);
	});

	test('buys GSUSD with USDC on the Swap page and sells some back', async ({ page }) => {
		await restorePar(env, m);
		await ensureUsdc(m.usdc, parseUnits('600', 6));
		await setAllowance(m.usdc, m.router, 0n);
		await setAllowance(m.gsusd, m.router, 0n);
		const field = page.locator('#gsusd-market-amount');
		const run = async (action: 'Buy GSUSD' | 'Sell GSUSD', noun: 'purchase' | 'sale') => {
			await page.getByRole('button', { name: action, exact: true }).click();
			const dialog = openDialog(page);
			await expect(dialog.getByRole('heading', { name: `Review ${noun}` })).toBeVisible();
			await expect(dialog.getByRole('listitem')).toHaveCount(2);
			await dialog.getByRole('button', { name: `Confirm ${noun}` }).click();
			await expect(dialog.getByRole('heading', { name: 'Confirmed' })).toBeVisible({ timeout: 90_000 });
			await dialog.getByRole('button', { name: 'Close', exact: true }).first().click();
			await expect(page.getByRole('dialog')).toHaveCount(0);
			await expect(field).toHaveValue('');
		};

		await page.goto('/swap');
		await expectWalletConnected(page);
		await expect(page.getByRole('heading', { level: 1, name: 'Swap GSUSD' })).toBeVisible();
		const gsusdBefore = await balanceOf(m.gsusd);
		const usdcBefore = await balanceOf(m.usdc);
		await fill(field, '50');
		await expect(page.getByText(/^49\.\d\d GSUSD$/).first()).toBeVisible();
		await run('Buy GSUSD', 'purchase');
		expect(usdcBefore - (await balanceOf(m.usdc))).toBe(parseUnits('50', 6));
		const bought = (await balanceOf(m.gsusd)) - gsusdBefore;
		expect(bought).toBeGreaterThan(parseEther('49'));

		const usdcMid = await balanceOf(m.usdc);
		await page.getByRole('radio', { name: 'Sell GSUSD' }).click();
		await fill(field, '20');
		await run('Sell GSUSD', 'sale');
		expect(gsusdBefore + bought - (await balanceOf(m.gsusd))).toBe(parseEther('20'));
		expect((await balanceOf(m.usdc)) - usdcMid).toBeGreaterThan(parseUnits('19', 6));

		// The local pool is thin: an order that would lose more than 2% is not offered.
		await page.getByRole('radio', { name: 'Buy GSUSD' }).click();
		await fill(field, '600');
		await expect(page.getByRole('alert').filter({ hasText: 'The pool is too thin for 600.00 USDC' })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Buy GSUSD', exact: true })).toBeDisabled();
	});

	test('an address with no page says so and leads back', async ({ page }) => {
		await page.goto('/no-such-page');
		await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
		await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Borrow' }).click();
		await expect(page).toHaveURL(/\/vault$/);
	});
});
