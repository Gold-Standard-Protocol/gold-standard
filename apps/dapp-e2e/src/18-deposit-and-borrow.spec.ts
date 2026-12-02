import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { createPublicClient, encodeFunctionData, http, maxUint256, parseAbi, parseEther, type Address, type Hash, type Hex } from 'viem';
import { RPC, VICTIM, POOL_VICTIM, WALLET, allowanceOf, balanceOf, deployment, expectWalletConnected, fill, mintDelivers, setAllowance } from './helpers';

/**
 * Opening a loan in one piece of work: a wallet with no vault enters the gold to deposit and
 * the GSUSD to borrow in one form and confirms once. The e2e wallet does not batch, so the
 * plan goes one transaction per step (approve, deposit, mint), which is the route most
 * wallets take, and the one where a run can stop with the gold deposited and nothing borrowed.
 *
 * The earlier suites leave the wallet with a vault, so this one closes it straight on the
 * chain first, and leaves a healthy one (1 PAXG against 1,000 GSUSD) behind.
 */
const client = createPublicClient({ transport: http(RPC) });
const abi = parseAbi([
	'function vaults(address) view returns (address collateralToken, uint256 collateralAmount, uint256 debtAmount)',
	'function getVaultCurrentDebt(address) view returns (uint256)',
	'function repay(uint256 amount)',
	'function withdraw(uint256 amount)',
	'function quoteBorrowPrice(address token) view returns (uint256)',
	'function transfer(address to, uint256 amount) returns (bool)',
	'function approve(address spender, uint256 amount) returns (bool)',
]);
/** Where the screenshots of the form are kept for a reader, when E2E_SHOTS names a folder. */
const SHOTS = process.env['E2E_SHOTS'];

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

/** The combined form with 1 PAXG and 1,000 GSUSD entered. */
async function enterLoan(page: Page): Promise<void> {
	await page.goto('/vault');
	await expectWalletConnected(page);
	await expect(page.getByRole('heading', { name: 'No active vault' })).toBeVisible();
	await expect(page.getByText('Deposit tokenised gold and borrow GSUSD against it in one go.')).toBeVisible();
	await page.getByRole('button', { name: 'Choose token' }).click();
	const picker = page.getByRole('dialog');
	await picker.getByRole('button', { name: /PAXG/ }).click();
	await expect(picker).toBeHidden();
	await fill(page.getByLabel('You deposit'), '1');
	await fill(page.getByLabel('You borrow'), '1000');
}

test.describe.serial('deposit and borrow in one go', () => {
	let env: Record<string, string>;
	test.beforeAll(async () => {
		env = deployment();
		await closeVault(env);
		// Earlier suites leave approvals behind. Start from none, so the plan is its longest.
		await setAllowance(env['VITE_PAXG_ADDRESS'], env['VITE_GOLD_VAULT_ADDRESS'], 0n);
	});

	for (const width of [1280, 390]) {
		test(`the form fits a ${width}px screen and every control is a full tap target`, async ({ page }) => {
			await page.setViewportSize({ width, height: 900 });
			await enterLoan(page);
			const action = page.getByRole('button', { name: 'Deposit and borrow', exact: true });
			await expect(action).toBeEnabled();
			// The position both steps leave is on the page before anything is confirmed.
			const price = await client.readContract({
				address: env['VITE_GOLD_ORACLE_ADDRESS'] as Address,
				abi,
				functionName: 'quoteBorrowPrice',
				args: [env['VITE_PAXG_ADDRESS'] as Address],
			});
			await expect(page.getByText(`${(Number(price / 10n ** 6n) / 100 / 10).toFixed(1)}%`, { exact: true })).toBeVisible();
			await expect(page.getByText('$1,100.00', { exact: true })).toBeVisible();
			await expect(page.getByText('ask you 3 times, once per step')).toBeVisible();

			const card = page.locator('div', { has: page.getByRole('tablist') }).last();
			await card.scrollIntoViewIfNeeded();
			const layout = await card.evaluate((element) => {
				const controls = Array.from(element.querySelectorAll<HTMLElement>('button, input, a, [role="tab"]'));
				return {
					overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
					clipped: controls.filter((control) => control.getBoundingClientRect().right > window.innerWidth + 0.5).length,
					small: controls
						.map((control) => ({ name: control.textContent?.trim() || control.id, height: control.getBoundingClientRect().height }))
						.filter((control) => control.height < 44),
				};
			});
			expect(layout.overflow).toBeLessThanOrEqual(0);
			expect(layout.clipped).toBe(0);
			expect(layout.small).toEqual([]);
			await page.screenshot({ path: test.info().outputPath(`deposit-and-borrow-${width}.png`), fullPage: true });
			if (SHOTS) {
				mkdirSync(SHOTS, { recursive: true });
				await card.screenshot({ path: `${SHOTS}/form-${width}.png` });
				await action.click();
				const review = page.getByRole('dialog');
				await expect(review.getByRole('heading', { name: 'Review deposit and borrow' })).toBeVisible();
				await review.evaluate((element) => Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)));
				await page.screenshot({ path: `${SHOTS}/review-${width}.png` });
			}
		});
	}

	test('opens a position in three steps, and says what a run stopped after the deposit left behind', async ({ page }) => {
		test.setTimeout(4 * 60_000);
		const vault = env['VITE_GOLD_VAULT_ADDRESS'] as Address;
		const paxg = env['VITE_PAXG_ADDRESS'];
		const gsusd = env['VITE_GUSD_ADDRESS'];
		const [paxgBefore, gsusdBefore] = [await balanceOf(paxg), await balanceOf(gsusd)];

		// The wallet "rejects" the third request once: the mint, after the deposit has confirmed.
		let sends = 0;
		await page.route(`${RPC}/**`, async (route) => {
			const body: unknown = JSON.parse(route.request().postData() ?? 'null');
			const calls = (Array.isArray(body) ? body : [body]) as { id?: number; method?: string }[];
			const sent = calls.find((call) => call?.method === 'eth_sendTransaction');
			if (sent) sends += 1;
			if (sent && sends === 3) {
				await route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({ jsonrpc: '2.0', id: sent.id ?? 1, error: { code: 4001, message: 'User rejected the request.' } }),
				});
				return;
			}
			await route.fallback();
		});

		await enterLoan(page);
		await page.getByRole('button', { name: 'Deposit and borrow', exact: true }).click();
		const dialog = page.getByRole('dialog');
		await expect(dialog.getByRole('heading', { name: 'Review deposit and borrow' })).toBeVisible();
		await expect(dialog.getByRole('listitem')).toHaveCount(3);
		await expect(dialog).toContainText('ask you 3 times, once per step');
		await expect(dialog).toContainText('Allow the vault to take 1 PAXG');
		await dialog.getByRole('button', { name: 'Confirm deposit and borrow' }).click();

		// One dialog from the review to the end. It stops at the mint and says where things stand.
		await expect(dialog.getByRole('heading', { name: 'Stopped at step 3 of 3' })).toBeVisible({ timeout: 90_000 });
		await expect(dialog).toContainText('Your 1 PAXG was deposited as collateral and nothing was borrowed.');
		expect(await position(vault)).toEqual([expect.stringMatching(new RegExp(paxg, 'i')), parseEther('1'), 0n]);
		expect(await balanceOf(gsusd)).toBe(gsusdBefore);
		// The approval was for the deposit exactly, and the deposit used it up.
		expect(await allowanceOf(paxg, vault)).toBe(0n);

		// The same dialog sends the step again; the deposit is not repeated.
		await dialog.getByRole('button', { name: 'Try step 3 again' }).click();
		await expect(dialog.getByRole('heading', { name: 'Confirmed' })).toBeVisible({ timeout: 90_000 });
		await expect(dialog).toContainText('Deposited 1 PAXG and borrowed 1,000 GSUSD.');
		await expect(dialog.getByRole('link', { name: /View on Etherscan/ })).toHaveCount(3);
		await dialog.getByRole('button', { name: 'Close', exact: true }).first().click();
		await expect(page.getByRole('dialog')).toHaveCount(0);

		// Debt and collateral on the chain are what the form said, and the wallet has the GSUSD less the fee.
		expect(await position(vault)).toEqual([expect.stringMatching(new RegExp(paxg, 'i')), parseEther('1'), parseEther('1000')]);
		expect(paxgBefore - (await balanceOf(paxg))).toBe(parseEther('1'));
		expect((await balanceOf(gsusd)) - gsusdBefore).toBe(await mintDelivers(vault, parseEther('1000')));
		expect(sends).toBe(4);

		// The vault is open, so the page is back to the separate forms and shows the position.
		await expect(page.getByRole('heading', { name: 'No active vault' })).toHaveCount(0);
		await expect(page.getByRole('button', { name: 'Deposit and borrow', exact: true })).toHaveCount(0);
		await expect(page.getByRole('button', { name: /^Deposit$/ })).toBeVisible();
		await expect(page.getByText('Liquidation price')).toBeVisible();
	});
});
