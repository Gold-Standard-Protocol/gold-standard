import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import Redis from 'ioredis';
import { deployment, expectWalletConnected, prepareVaultAtRatio, RPC, VICTIM, WALLET } from './helpers';
import { rpc } from './rpcProbe';

/**
 * The points page: tools/up.mjs starts the API with the ledger on, which the points are
 * computed beside, and builds the dapp with VITE_LEDGER_ENABLED=true.
 *
 * Earlier specs revert the chain to a snapshot while the API indexes it at zero
 * confirmations, so by now the index can describe blocks that no longer exist. The
 * operator's remedy for that (docs/USAGE_LEDGER.md) is to delete the index's meta key, after
 * which the next run recomputes every figure from the deploy block; this spec does the same
 * before it reads one. It also gives the wallet a debt of its own, so it passes when run alone.
 *
 * The referral is signed by the node for the wallet (personal_sign, no transaction). The
 * referrer is the node's account #2, which needs no activity to be named.
 */
const CHAIN_ID = 11155111;
const PHONE = { width: 390, height: 844 };
const SIGN = 'Sign to confirm referral';

function redisClient(): Redis {
	return new Redis({ host: process.env['REDIS_HOST'] ?? '127.0.0.1', port: 6379, lazyConnect: true, maxRetriesPerRequest: 1 });
}

/** Runs one command set against the API's Redis namespace; a no-op when the API is not the suite's own. */
async function withLedgerKeys(env: Record<string, string>, use: (redis: Redis, scope: string) => Promise<void>): Promise<void> {
	const namespace = env['SUITE_REDIS_NAMESPACE'];
	if (!namespace) return;
	const redis = redisClient();
	try {
		await redis.connect();
		await use(redis, `${namespace}:ledger:v1:${CHAIN_ID}:${env['VITE_GOLD_VAULT_ADDRESS'].toLowerCase()}`);
	} finally {
		redis.disconnect();
	}
}

const asNumber = (text: string | null): number => Number((text ?? '').replace(/,/g, ''));

/** What the wallet card says the wallet earns a day, as a number. */
const shownPerDay = async (page: Page): Promise<number> => asNumber(await page.getByTestId('points-earning').locator('span').first().textContent());

/** The total the wallet card shows, as a number; NaN while the card shows no figure. */
async function shownTotal(page: Page): Promise<number> {
	const total = page.getByTestId('points-total');
	const shown = await total.waitFor({ timeout: 10_000 }).then(
		() => true,
		() => false
	);
	return shown ? asNumber(await total.textContent()) : Number.NaN;
}

async function expectNoOverflow(page: Page): Promise<void> {
	const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
	expect(overflow).toBeLessThanOrEqual(0);
}

test.describe.serial('points', () => {
	let env: Record<string, string>;
	let snapshot: unknown;

	test.beforeAll(async () => {
		test.setTimeout(5 * 60_000);
		env = deployment();
		snapshot = await rpc('evm_snapshot');
		// A debt for the wallet, then twenty minutes of chain time for it to earn on.
		await prepareVaultAtRatio(env, 300n);
		await rpc('hardhat_mine', ['0x2', '0x258']);
		await withLedgerKeys(env, async (redis, scope) => {
			// A wallet binds once: a rerun against the same stack starts unbound again.
			await redis.hdel(`${scope}:referrals`, WALLET.toLowerCase());
			await redis.del(`${scope}:meta`);
		});
	});

	test.afterAll(async () => {
		await rpc('evm_revert', [snapshot]);
	});

	test('the navigation offers Points and the page says what points are in its lead', async ({ page }) => {
		await page.goto('/');
		await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Points' }).first().click();
		await expect(page).toHaveURL(/\/points$/);
		await expect(page).toHaveTitle('Points · Gold Standard');
		await expect(page.getByRole('heading', { level: 1, name: 'Points' })).toBeVisible();
		await expect(page.getByText(/They have no monetary value and are not redeemable\.$/)).toBeVisible();
		// The rates come from the API and are on the page.
		await expect(page.getByTestId('schedule-liquidity-rate').or(page.getByTestId('schedule-rates'))).toBeVisible();
	});

	test('the old address of the page leads to the points page', async ({ page }) => {
		await page.goto('/ledger');
		await expect(page).toHaveURL(/\/points$/);
		await expect(page.getByRole('heading', { level: 1, name: 'Points' })).toBeVisible();
	});

	test('the wallet has points, sees what it earns a day and its row is on the leaderboard', async ({ page }) => {
		test.setTimeout(5 * 60_000);
		await page.goto('/points');
		await expectWalletConnected(page);
		// The index runs once a minute and was dropped above, so the first answers can be
		// "being recalculated"; the page must say so and never show a zero meanwhile.
		// The API shares one leaderboard answer between callers for a few seconds and reads a
		// wallet's own figures afresh, and the page asks again only once a minute: a reload
		// that lands just after the index is stamped shows the wallet's total above a board
		// that is still "being recalculated". The board is therefore awaited in the same loop.
		const ownRow = page.locator('tr[data-own]');
		await expect(async () => {
			await page.reload();
			expect(await shownTotal(page)).toBeGreaterThan(0);
			await expect(ownRow).toHaveCount(1, { timeout: 10_000 });
		}).toPass({ timeout: 4 * 60_000, intervals: [5_000] });

		expect(await shownPerDay(page)).toBeGreaterThan(0);
		await expect(ownRow).toHaveCount(1);
		await expect(ownRow).toContainText('0x7099…79C8');
		await expect(ownRow).toContainText('You');
		await expect(page.getByTestId('referral-link')).toHaveText(`http://localhost:4201/points?ref=${WALLET}`);
	});

	test('a day of debt earns what the page says the wallet earns a day', async ({ page }) => {
		test.setTimeout(5 * 60_000);
		await page.goto('/points');
		await expectWalletConnected(page);
		await expect(async () => {
			await page.reload();
			expect(await shownTotal(page)).toBeGreaterThan(0);
		}).toPass({ timeout: 4 * 60_000, intervals: [5_000] });
		const before = await shownTotal(page);
		const perDay = await shownPerDay(page);
		expect(perDay).toBeGreaterThan(0);
		// One more day of chain time.
		await rpc('hardhat_mine', ['0x2', '0x15180']);
		await expect(async () => {
			await page.reload();
			expect(await shownTotal(page)).toBeGreaterThan(before + perDay * 0.5);
		}).toPass({ timeout: 4 * 60_000, intervals: [5_000] });
		const gained = (await shownTotal(page)) - before;
		// About one day at the stated rate: within a tenth below and a fifth above for the blocks in between.
		expect(gained / perDay).toBeGreaterThan(0.9);
		expect(gained / perDay).toBeLessThan(1.2);
	});

	test('a declined signature request leaves the prompt in place', async ({ page }) => {
		await page.route(`${RPC}/**`, async (route) => {
			if (!(route.request().postData() ?? '').includes('"personal_sign"')) return route.continue();
			return route.fulfill({
				contentType: 'application/json',
				body: JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: 4001, message: 'User rejected the request.' } }),
			});
		});
		await page.goto(`/points?ref=${VICTIM}`);
		await expectWalletConnected(page);
		// The referrer leaves the address bar once it is remembered.
		await expect(page).toHaveURL(/\/points$/);
		// The binding is permanent, so the prompt names the referrer in full.
		await expect(page.getByTestId('referral-prompt-referrer')).toHaveText(VICTIM);
		await page.getByRole('button', { name: SIGN }).click();
		await expect(page.getByRole('alert').filter({ hasText: 'You declined the request in your wallet. Nothing was signed.' })).toBeVisible();
		await expect(page.getByRole('button', { name: SIGN })).toBeEnabled();
	});

	test('signing confirms the referral once, and a reload shows it without a prompt', async ({ page }) => {
		// The link was remembered by the test above; a fresh page carries its own storage.
		await page.goto(`/points?ref=${VICTIM}`);
		await expectWalletConnected(page);
		await expect(page.getByText('Signing costs no gas and sends no transaction.', { exact: false })).toBeVisible();
		const nonceBefore = await rpc('eth_getTransactionCount', [WALLET, 'latest']);
		await page.getByRole('button', { name: SIGN }).click();
		await expect(page.getByRole('status').filter({ hasText: 'Referral confirmed. This wallet was referred by 0x3C44…93BC.' })).toBeVisible();
		await expect(page.getByRole('button', { name: SIGN })).toHaveCount(0);
		// A signature, not a transaction.
		expect(await rpc('eth_getTransactionCount', [WALLET, 'latest'])).toBe(nonceBefore);

		await page.reload();
		await expectWalletConnected(page);
		await expect(page.getByText(/Referral confirmed\. This wallet was referred by 0x3C44…93BC on \d{1,2} \w{3} \d{4}, \d{2}:\d{2} UTC\./)).toBeVisible();
		await expect(page.getByRole('button', { name: SIGN })).toHaveCount(0);

		// Another link cannot replace it.
		await page.goto('/points?ref=0x90F79bf6EB2c4f870365E785982E1f101E93b906');
		await expect(page.getByText('This wallet has already confirmed a referral from 0x3C44…93BC. A referral cannot be changed.')).toBeVisible();
		await expect(page.getByRole('button', { name: SIGN })).toHaveCount(0);
	});

	test('the copy control copies the link and says so', async ({ page, context }) => {
		await context.grantPermissions(['clipboard-read', 'clipboard-write']);
		await page.goto('/points');
		await expectWalletConnected(page);
		await page.getByRole('button', { name: 'Copy link' }).click();
		await expect(page.getByRole('button', { name: 'Link copied' })).toBeVisible();
		expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`http://localhost:4201/points?ref=${WALLET}`);
	});

	test('the whole record downloads from the link on the page, and its bytes have the hash the page shows', async ({ page }) => {
		await page.goto('/points');
		const link = page.getByRole('link', { name: 'Download the whole record (CSV)' });
		await expect(link).toBeVisible();
		const href = (await link.getAttribute('href')) ?? '';
		expect(href).toMatch(/\/usage-ledger\.csv$/);
		await expect(page.getByTestId('record-file')).toContainText('SHA-256 of the file');
		// The index writes a new state each minute: read the file and the page's hash again
		// until both describe the same state.
		await expect(async () => {
			await page.reload();
			const response = await page.request.get(href);
			expect(response.status()).toBe(200);
			expect(response.headers()['content-type']).toContain('text/csv');
			const body = await response.body();
			const sha256 = createHash('sha256').update(body).digest('hex');
			expect(response.headers()['etag']).toBe(`"${sha256}"`);
			await expect(page.getByTestId('record-file')).toContainText(sha256, { timeout: 3_000 });
			const lines = body.toString('utf8').trimEnd().split('\n');
			// The record stays what it was: unweighted figures, in address order, with no score.
			expect(lines[0]).toBe('address,debtGsusdDays,poolGsusdDays,liquidityDollarDays,waitingDollarDays,debtGsusd,poolGsusd,liquidityDollars,waitingDollars,asOfBlock,asOfTimestamp');
			const addresses = lines.slice(1).map((line) => line.split(',')[0]);
			expect(addresses.length).toBeGreaterThan(0);
			expect([...addresses].sort()).toEqual(addresses);
		}).toPass({ timeout: 60_000 });
	});

	test('the footer of every page links to the terms', async ({ page }) => {
		await page.goto('/vault');
		await page.getByRole('contentinfo').getByRole('link', { name: 'Terms' }).click();
		await expect(page).toHaveURL(/\/terms$/);
		await expect(page.getByRole('heading', { level: 1, name: 'Terms' })).toBeVisible();
	});

	test('every control is reached with the keyboard and shows where the focus is', async ({ page }) => {
		await page.goto('/points');
		await expectWalletConnected(page);
		await expect(page.getByTestId('points-total')).toBeVisible();
		let reached = 0;
		for (let presses = 0; presses < 80; presses += 1) {
			await page.keyboard.press('Tab');
			const done = await page.evaluate(() => document.activeElement === document.body);
			if (done) break;
			const visible = await page.evaluate(() => document.activeElement?.matches(':focus-visible') ?? false);
			expect(visible).toBe(true);
			reached += 1;
		}
		expect(reached).toBeGreaterThan(5);
	});

	test.describe('at phone width', () => {
		test.use({ viewport: PHONE, reducedMotion: 'reduce' });

		test('nothing scrolls sideways, no navigation label is clipped and every control is large enough', async ({ page }) => {
			await page.goto('/points');
			await expectWalletConnected(page);
			await expect(page.getByTestId('points-total')).toBeVisible();
			await expect(page.locator('tr[data-own]')).toHaveCount(1);
			await expectNoOverflow(page);
			const clipped = await page.evaluate(() =>
				Array.from(document.querySelectorAll<HTMLElement>('nav[aria-label="Primary"] a'))
					.filter((link) => link.offsetParent !== null && link.scrollWidth > link.clientWidth)
					.map((link) => link.textContent ?? '')
			);
			expect(clipped).toEqual([]);
			const tooSmall = await page.evaluate(() =>
				Array.from(document.querySelectorAll<HTMLElement>('main button, nav[aria-label="Primary"] a'))
					.filter((control) => control.offsetParent !== null && control.offsetHeight < 44)
					.map((control) => `${control.textContent ?? ''} (${control.offsetHeight}px)`)
			);
			expect(tooSmall).toEqual([]);
		});
	});
});
