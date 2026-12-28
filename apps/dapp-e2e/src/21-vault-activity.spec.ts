import { expect, test, type Page } from '@playwright/test';
import { expectWalletConnected, WALLET } from './helpers';

/**
 * The activity feed takes a wallet's past from the API's index and the newest blocks from the
 * chain, and reads all of it from the chain when the API cannot answer. By now the wallet has
 * deposited, borrowed, repaid and swapped with the reserve in the earlier specs. The index runs
 * once a minute, so the first test waits for a run.
 */
const HISTORY = `/trpc/vaultsRouter.history?input=${encodeURIComponent(JSON.stringify({ chainId: 11155111, address: WALLET }))}`;

interface HistoryAnswer {
	status: string;
	entries?: { kind: string }[];
}

const activity = (page: Page) =>
	page.getByRole('heading', { name: 'Activity', exact: true }).locator('xpath=../..').getByRole('listitem');

const expectFullFeed = async (page: Page): Promise<void> => {
	for (const line of [/Deposited 2\.00 XAUT/, /Minted 1,000\.00 GSUSD/, /Repaid/, /Swapped/]) {
		await expect(activity(page).filter({ hasText: line }).first()).toBeVisible({ timeout: 15_000 });
	}
};

test.describe.serial('vault activity', () => {
	test('the API holds every kind of event the wallet made', async ({ request }) => {
		test.setTimeout(120_000);
		await expect(async () => {
			const answer = ((await (await request.get(HISTORY)).json()) as { result: { data: HistoryAnswer } }).result.data;
			expect(answer.status).toBe('ok');
			const kinds = new Set((answer.entries ?? []).map((entry) => entry.kind));
			for (const kind of ['deposit', 'withdraw', 'mint', 'repay', 'swap']) expect(kinds).toContain(kind);
		}).toPass({ timeout: 100_000, intervals: [2_000] });
	});

	test('the vault page lists them', async ({ page }) => {
		const answered = page.waitForResponse((response) => response.url().includes('vaultsRouter.history') && response.ok());
		await page.goto('/vault');
		await expectWalletConnected(page);
		await answered;
		await expectFullFeed(page);
	});

	test('the same list is read from the chain while the API is down', async ({ page }) => {
		await page.route('**/trpc/**', (route) => route.abort());
		await page.goto('/vault');
		await expectWalletConnected(page);
		await expectFullFeed(page);
	});
});
