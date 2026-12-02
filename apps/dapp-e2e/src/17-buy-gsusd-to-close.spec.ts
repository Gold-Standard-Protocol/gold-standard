import { expect, test } from '@playwright/test';
import { createPublicClient, encodeFunctionData, http, parseAbi, parseEther, parseUnits, type Address, type Hash } from 'viem';
import { RPC, VICTIM, WALLET, balanceOf, deployment, expectWalletConnected, prepareVaultAtRatio, setAllowance } from './helpers';

/**
 * Buying the GSUSD a vault close is short of, with USDC, on the repay tab: the purchase runs
 * on the local GSUSD/USDC pool, and the ordinary Close position button is then on offer. The
 * e2e wallet does not batch, so the purchase goes one transaction per step, which is the
 * route most wallets take.
 */
const client = createPublicClient({ transport: http(RPC) });
const abi = parseAbi([
	'function transfer(address to, uint256 amount) returns (bool)',
	'function getVaultCurrentDebt(address) view returns (uint256)',
]);

test.describe('buying GSUSD to close a vault', () => {
	let env: Record<string, string>;
	test.beforeAll(() => {
		env = deployment();
	});

	test('tops up a wallet short of GSUSD, after which the vault can be closed', async ({ page }) => {
		const gsusd = env['VITE_GUSD_ADDRESS'];
		const usdc = env['VITE_GSUSD_MARKET_TOKEN'];
		const vault = env['VITE_GOLD_VAULT_ADDRESS'] as Address;
		// A vault with debt, and a wallet holding 100 GSUSD: far short of closing it.
		await prepareVaultAtRatio(env, 300n);
		const held = await balanceOf(gsusd);
		const keep = parseEther('100');
		if (held > keep) {
			const hash = await client.request<{ Method: 'eth_sendTransaction'; Parameters: [unknown]; ReturnType: Hash }>({
				method: 'eth_sendTransaction',
				params: [{ from: WALLET, to: gsusd, data: encodeFunctionData({ abi, functionName: 'transfer', args: [VICTIM, held - keep] }) }],
			});
			await client.waitForTransactionReceipt({ hash });
		}
		// Earlier suites leave approvals behind, and a purchase leaves out the one in place.
		// Start from none, so the purchase under test is the longest one: approval, then buy.
		await setAllowance(usdc, env['VITE_USDC_ROUTE_ROUTER'], 0n);
		const debt = await client.readContract({ address: vault, abi, functionName: 'getVaultCurrentDebt', args: [WALLET] });
		expect(debt).toBeGreaterThan(keep);
		const usdcBefore = await balanceOf(usdc);

		await page.goto('/vault');
		await expectWalletConnected(page);
		await page.getByRole('tab', { name: 'Repay' }).click();
		await expect(page.getByText('You hold less GSUSD than it takes to close this vault.')).toBeVisible();
		await page.getByRole('button', { name: /^Buy [\d,.]+ GSUSD with USDC$/ }).click();

		const dialog = page.getByRole('dialog');
		await expect(dialog.getByRole('heading', { name: 'Review purchase' })).toBeVisible();
		await expect(dialog.getByRole('listitem')).toHaveCount(2);
		await expect(dialog).toContainText('ask you 2 times, once per step');
		// The limit shown in the dialog is the one the purchase is sent with.
		const limitRow = dialog.locator('div', { has: page.getByText('Never more than', { exact: true }) }).last();
		await expect(limitRow).toContainText(/[\d,.]+ USDC/);
		const limit = parseUnits(((await limitRow.textContent()) ?? '').replace(/[^\d.]/g, ''), 6);
		await dialog.getByRole('button', { name: 'Confirm purchase' }).click();
		// One dialog from the review to the end: it never closes between the two steps.
		await expect(dialog.getByRole('heading', { name: 'Confirmed' })).toBeVisible({ timeout: 90_000 });
		await expect(dialog).toContainText('The GSUSD is in your wallet.');
		await expect(dialog.getByRole('link', { name: /View on Etherscan/ })).toHaveCount(2);
		await dialog.getByRole('button', { name: 'Close', exact: true }).first().click();
		await expect(page.getByRole('dialog')).toHaveCount(0);

		// The wallet now covers the debt, with the small pad a close sends and no more.
		const now = await balanceOf(gsusd);
		const owed = await client.readContract({ address: vault, abi, functionName: 'getVaultCurrentDebt', args: [WALLET] });
		expect(now).toBeGreaterThan(owed);
		expect(now - owed).toBeLessThan(debt / 100n);
		const spent = usdcBefore - (await balanceOf(usdc));
		expect(spent).toBeGreaterThan(0n);
		// The figure on the page is rounded to cents; the limit itself is never passed.
		expect(spent).toBeLessThanOrEqual(limit + parseUnits('0.01', 6));
		// Nothing is left to buy, so the offer is gone and the ordinary close is on.
		await expect(page.getByRole('button', { name: /with USDC$/ })).toHaveCount(0);
		await expect(page.getByRole('button', { name: 'Close position' })).toBeVisible();
	});
});
