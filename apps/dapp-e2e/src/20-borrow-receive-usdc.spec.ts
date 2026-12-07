import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { createPublicClient, encodeFunctionData, http, maxUint256, parseAbi, parseEther, parseUnits, type Address, type Hash, type Hex } from 'viem';
import { POOL_VICTIM, RPC, VICTIM, WALLET, allowanceOf, balanceOf, deployment, expectWalletConnected, fill, mintDelivers, setAllowance } from './helpers';

/**
 * Opening a loan and leaving with USDC: the combined form with "Receive USDC" chosen deposits
 * the gold, borrows the GSUSD and sells what the mint delivered on the local GSUSD/USDC pool,
 * as one plan. The e2e wallet does not batch, so the plan goes one transaction per step:
 * approve the gold, deposit, mint, approve the GSUSD, sell.
 *
 * The earlier suites leave the wallet with a vault, so this one closes it straight on the
 * chain first, and leaves a healthy one (1 PAXG against 1,000 GSUSD) behind.
 *
 * The local pool holds 20,000 of each token over the full price range, which is thin for a
 * sale of 1,000 GSUSD: at one dollar it would give up nearly 5% and the form would rightly
 * offer no sale. The smallest loan is 1,000 GSUSD, so the setup first leaves GSUSD dear on
 * the pool (about $1.06), where a sale that size brings about a dollar each.
 */
const client = createPublicClient({ transport: http(RPC) });
const abi = parseAbi([
	'function vaults(address) view returns (address collateralToken, uint256 collateralAmount, uint256 debtAmount)',
	'function getVaultCurrentDebt(address) view returns (uint256)',
	'function repay(uint256 amount)',
	'function withdraw(uint256 amount)',
	'function transfer(address to, uint256 amount) returns (bool)',
	'function approve(address spender, uint256 amount) returns (bool)',
	'function mint(address to, uint256 amount)',
	'function factory() view returns (address)',
	'function getPool(address, address, uint24) view returns (address)',
	'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16, uint16, uint16, uint8, bool)',
	'function exactInputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountOut)',
]);
/** Where the screenshots of the form are kept for a reader, when E2E_SHOTS names a folder. */
const SHOTS = process.env['E2E_SHOTS'];
const Q96 = 1n << 96n;
/** The square root of 1.06, times a billion: the pool's square root price moves by this when GSUSD goes from $1.00 to $1.06. */
const SQRT_DEAR = 1_029_563_014n;
const BILLION = 10n ** 9n;

async function send(from: Address, to: string, data: Hex): Promise<void> {
	const hash = await client.request<{ Method: 'eth_sendTransaction'; Parameters: [unknown]; ReturnType: Hash }>({
		method: 'eth_sendTransaction',
		params: [{ from, to, data }],
	});
	const receipt = await client.waitForTransactionReceipt({ hash });
	if (receipt.status !== 'success') throw new Error(`A setup transaction to ${to} reverted.`);
}

const position = (vault: Address) => client.readContract({ address: vault, abi, functionName: 'vaults', args: [WALLET] });

/** Repays whatever the wallet's vault owes and takes its collateral back, without the dapp. */
async function closeVault(env: Record<string, string>): Promise<void> {
	const vault = env['VITE_GOLD_VAULT_ADDRESS'] as Address;
	const gsusd = env['VITE_GUSD_ADDRESS'];
	const debt = await client.readContract({ address: vault, abi, functionName: 'getVaultCurrentDebt', args: [WALLET] });
	if (debt > 0n) {
		// The repayment is capped at the debt when it lands; the wallet must hold that much.
		const needed = debt + debt / 100n;
		for (const holder of [VICTIM, POOL_VICTIM]) {
			const held = await balanceOf(gsusd);
			if (held >= needed) break;
			const spare = await balanceOf(gsusd, holder);
			const moved = spare < needed - held ? spare : needed - held;
			if (moved > 0n) await send(holder, gsusd, encodeFunctionData({ abi, functionName: 'transfer', args: [WALLET, moved] }));
		}
		if ((await balanceOf(gsusd)) < debt) throw new Error('The wallet cannot be given enough GSUSD to close its vault.');
		await send(WALLET, gsusd, encodeFunctionData({ abi, functionName: 'approve', args: [vault, maxUint256] }));
		await send(WALLET, vault, encodeFunctionData({ abi, functionName: 'repay', args: [needed] }));
	}
	const [, collateral] = await position(vault);
	if (collateral > 0n) await send(WALLET, vault, encodeFunctionData({ abi, functionName: 'withdraw', args: [collateral] }));
	const [, left, owed] = await position(vault);
	if (left !== 0n || owed !== 0n) throw new Error('The wallet still has a vault after the setup closed it.');
}

/**
 * Leaves GSUSD at about $1.06 on the pool, by buying it with freshly minted test USDC up to
 * that price and no further. Nothing is done when it is already that dear.
 */
async function makeGsusdDear(env: Record<string, string>): Promise<void> {
	const gsusd = env['VITE_GUSD_ADDRESS'] as Address;
	const usdc = env['VITE_GSUSD_MARKET_TOKEN'] as Address;
	const router = env['VITE_USDC_ROUTE_ROUTER'] as Address;
	const fee = Number(env['VITE_USDC_ROUTE_POOL_FEE']);
	const factory = await client.readContract({ address: env['VITE_LP_POSITION_MANAGER'] as Address, abi, functionName: 'factory' });
	const pool = await client.readContract({ address: factory, abi, functionName: 'getPool', args: [gsusd, usdc, fee] });
	const gsusdIsToken0 = gsusd.toLowerCase() < usdc.toLowerCase();
	// GSUSD has 18 decimals and the local USDC 6: the raw price at one dollar is 1e-12 or 1e12.
	const par = gsusdIsToken0 ? Q96 / 10n ** 6n : Q96 * 10n ** 6n;
	// The raw price is of token0 in token1, so dear GSUSD is a higher price when GSUSD is token0.
	const target = gsusdIsToken0 ? (par * SQRT_DEAR) / BILLION : (par * BILLION) / SQRT_DEAR;
	const [sqrtPrice] = await client.readContract({ address: pool, abi, functionName: 'slot0' });
	if (gsusdIsToken0 ? sqrtPrice >= target : sqrtPrice <= target) return;
	const spend = parseUnits('5000', 6);
	await send(WALLET, usdc, encodeFunctionData({ abi, functionName: 'mint', args: [WALLET, spend] }));
	await setAllowance(usdc, router, spend);
	const params = { tokenIn: usdc, tokenOut: gsusd, fee, recipient: WALLET, amountIn: spend, amountOutMinimum: 0n, sqrtPriceLimitX96: target };
	await send(WALLET, router, encodeFunctionData({ abi, functionName: 'exactInputSingle', args: [params] }));
	await setAllowance(usdc, router, 0n);
}

test.describe('deposit and borrow, receiving USDC', () => {
	let env: Record<string, string>;
	test.beforeAll(async () => {
		env = deployment();
		await closeVault(env);
		await makeGsusdDear(env);
		// Earlier suites leave approvals behind. Start from none, so the plan is its longest.
		await setAllowance(env['VITE_PAXG_ADDRESS'], env['VITE_GOLD_VAULT_ADDRESS'], 0n);
		await setAllowance(env['VITE_GUSD_ADDRESS'], env['VITE_USDC_ROUTE_ROUTER'], 0n);
	});

	test('opens a vault in five steps and leaves the wallet with USDC, its own GSUSD untouched', async ({ page }) => {
		test.setTimeout(5 * 60_000);
		const vault = env['VITE_GOLD_VAULT_ADDRESS'] as Address;
		const paxg = env['VITE_PAXG_ADDRESS'];
		const gsusd = env['VITE_GUSD_ADDRESS'];
		const usdc = env['VITE_GSUSD_MARKET_TOKEN'];
		const router = env['VITE_USDC_ROUTE_ROUTER'];
		const [paxgBefore, gsusdBefore, usdcBefore] = [await balanceOf(paxg), await balanceOf(gsusd), await balanceOf(usdc)];
		const feeRecipient = env['VITE_USDC_ROUTE_FEE_RECIPIENT'] as Address;
		const feeBefore = await balanceOf(usdc, feeRecipient);
		// The wallet holds GSUSD of its own, so a sale of more than the mint delivered would show.
		expect(gsusdBefore).toBeGreaterThan(0n);

		// The address asks for USDC, so the choice starts there.
		await page.goto('/vault?receive=usdc');
		await expectWalletConnected(page);
		await expect(page.getByRole('heading', { name: 'No active vault' })).toBeVisible();
		const choice = page.getByRole('radiogroup', { name: 'What you receive' });
		const toUsdc = choice.getByRole('radio', { name: 'Receive USDC' });
		const toGsusd = choice.getByRole('radio', { name: 'Receive GSUSD' });
		await expect(toUsdc).toHaveAttribute('aria-checked', 'true');

		await page.getByRole('button', { name: 'Choose token' }).click();
		const picker = page.getByRole('dialog');
		await picker.getByRole('button', { name: /PAXG/ }).click();
		await expect(picker).toBeHidden();
		await fill(page.getByLabel('You deposit'), '1');
		await fill(page.getByLabel('You borrow'), '1000');

		// The choice is worked from the keyboard: the arrow keys move it, and the plan follows.
		await expect(page.getByText(/^You receive about [\d,.]+ USDC, at [\d.]+ USDC per GSUSD\.$/)).toBeVisible();
		await expect(page.getByText('ask you 5 times, once per step')).toBeVisible();
		await toUsdc.focus();
		await page.keyboard.press('ArrowLeft');
		await expect(toGsusd).toHaveAttribute('aria-checked', 'true');
		await expect(toGsusd).toBeFocused();
		await expect(page.getByText('ask you 3 times, once per step')).toBeVisible();
		await expect(page.getByText(/You receive about/)).toHaveCount(0);
		await page.keyboard.press('ArrowRight');
		await expect(toUsdc).toHaveAttribute('aria-checked', 'true');
		await expect(page.getByText('ask you 5 times, once per step')).toBeVisible();
		for (const option of [toGsusd, toUsdc]) expect((await option.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);

		// The form with USDC chosen fits a phone: nothing spills past the screen.
		await page.setViewportSize({ width: 390, height: 900 });
		const card = page.locator('div', { has: page.getByRole('tablist') }).last();
		await card.scrollIntoViewIfNeeded();
		expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
		if (SHOTS) {
			mkdirSync(SHOTS, { recursive: true });
			await card.screenshot({ path: `${SHOTS}/receive-usdc-390.png` });
		}
		await page.setViewportSize({ width: 1280, height: 900 });
		if (SHOTS) await card.screenshot({ path: `${SHOTS}/receive-usdc-1280.png` });

		await page.getByRole('button', { name: 'Deposit and borrow', exact: true }).click();
		const dialog = page.getByRole('dialog');
		await expect(dialog.getByRole('heading', { name: 'Review deposit and borrow' })).toBeVisible();
		await expect(dialog.getByRole('listitem')).toHaveCount(5);
		await expect(dialog).toContainText('Allow Uniswap to take 999.50 GSUSD');
		await expect(dialog).toContainText('Sell 999.50 GSUSD for USDC on Uniswap');
		await expect(dialog).toContainText('The protocol takes 0.05% of what the sale brings');
		// The floor shown in the dialog is the one the sale is sent with.
		const floorRow = dialog.locator('div', { has: page.getByText('At least', { exact: true }) }).last();
		await expect(floorRow).toContainText(/[\d,.]+ USDC/);
		const floor = parseUnits(((await floorRow.textContent()) ?? '').replace(/[^\d.]/g, ''), 6);
		expect(floor).toBeGreaterThan(parseUnits('980', 6));
		if (SHOTS) {
			await dialog.evaluate((element) => Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)));
			await page.screenshot({ path: `${SHOTS}/receive-usdc-review.png` });
		}
		await dialog.getByRole('button', { name: 'Confirm deposit and borrow' }).click();

		// One dialog from the review to the end: it never closes between the five steps.
		await expect(dialog.getByRole('heading', { name: 'Confirmed' })).toBeVisible({ timeout: 180_000 });
		await expect(dialog).toContainText('Deposited 1 PAXG, borrowed 1,000 GSUSD and sold 999.50 GSUSD for USDC. The USDC is in your wallet.');
		await expect(dialog.getByRole('link', { name: /View on Etherscan/ })).toHaveCount(5);
		await dialog.getByRole('button', { name: 'Close', exact: true }).first().click();
		await expect(page.getByRole('dialog')).toHaveCount(0);

		// The vault owes the whole loan and holds the gold.
		expect(await position(vault)).toEqual([expect.stringMatching(new RegExp(paxg, 'i')), parseEther('1'), parseEther('1000')]);
		expect(paxgBefore - (await balanceOf(paxg))).toBe(parseEther('1'));
		// The wallet's USDC rose by at least the floor on the page, which is rounded down to the cent.
		const received = (await balanceOf(usdc)) - usdcBefore;
		expect(received).toBeGreaterThanOrEqual(floor);
		// The protocol's 0.05% of what the pool paid reached its address in the same call, rounded
		// down as the router rounds it, and the router kept nothing.
		const share = (await balanceOf(usdc, feeRecipient)) - feeBefore;
		expect(share).toBe(((received + share) * 5n) / 10_000n);
		expect(share).toBeGreaterThan(0n);
		expect(await balanceOf(usdc, router as Address)).toBe(0n);
		// Exactly what the mint delivered was sold: the GSUSD the wallet held before is all still there.
		expect(await mintDelivers(vault, parseEther('1000'))).toBe(parseEther('999.5'));
		expect(await balanceOf(gsusd)).toBe(gsusdBefore);
		// Both approvals were for the exact amounts, and the steps used them up.
		expect(await allowanceOf(paxg, vault)).toBe(0n);
		expect(await allowanceOf(gsusd, router)).toBe(0n);

		// The vault is open, so the page is back to the separate forms.
		await expect(page.getByRole('heading', { name: 'No active vault' })).toHaveCount(0);
		await expect(page.getByRole('button', { name: 'Deposit and borrow', exact: true })).toHaveCount(0);
	});
});
