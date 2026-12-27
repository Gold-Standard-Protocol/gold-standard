import { draftLiquidity } from './liquidityDraft';
import { E18, NO_WALLET, POOL, POOL_ABOVE_BAND, USDC_1, WALLET } from './testSupport';

const draft = (overrides: Partial<Parameters<typeof draftLiquidity>[0]> = {}) =>
	draftLiquidity({ pool: POOL, wallet: WALLET, connected: true, side: 'gsusd', typed: '', ...overrides });

describe('draftLiquidity', () => {
	it('reads the band and the price from the pool before anything is typed', () => {
		const result = draft();
		expect(result.range).toEqual({ tickLower: -276380, tickUpper: -276270 });
		expect(result.priceE6).toBe(1_000_000n);
		expect(result.inBand).toBe(true);
		expect(result).toMatchObject({ deposit: undefined, reason: undefined, blocker: undefined, otherText: '', ready: false });
	});

	// 1,000 GSUSD at one dollar pairs with 1,035.989741 USDC (see the maths spec for where that comes from).
	it('computes the paired token from a typed GSUSD amount', () => {
		const result = draft({ typed: '1000' });
		expect(result.deposit?.gsusd).toBe(1_000n * E18);
		expect(result.deposit?.pair).toBe(1_035_989_742n);
		expect(result.otherText).toBe('1035.989742');
		// What the liquidity holds with the price 0.1% away: 814.78 GSUSD and 850.77 USDC (see the maths spec).
		expect((result.minimum?.gsusd ?? 0n) / 10n ** 16n).toBe(81_478n);
		expect((result.minimum?.pair ?? 0n) / 10n ** 4n).toBe(85_077n);
		expect(result.liquidity).toBeGreaterThan(0n);
		expect(result.ready).toBe(true);
	});

	it('computes GSUSD from a typed amount of the paired token, shown to six decimals and never rounded up', () => {
		const result = draft({ side: 'pair', typed: '1035.989742' });
		expect(result.deposit?.pair).toBe(1_035_989_742n);
		const gsusd = result.deposit?.gsusd ?? 0n;
		expect(gsusd / E18).toBe(1_000n);
		// 1,000.0000000008 GSUSD: the field shows six decimals, rounded down.
		expect(result.otherText).toBe('1000');
		expect(result.ready).toBe(true);
	});

	it('offers nothing while the pool price is outside the band, whatever is typed', () => {
		const result = draft({ pool: POOL_ABOVE_BAND, typed: '1000' });
		expect(result.inBand).toBe(false);
		expect(result.priceE6).toBe(1_006_423n);
		expect(result).toMatchObject({ deposit: undefined, ready: false, max: { gsusd: undefined, pair: undefined } });
	});

	it('counts a remainder too small to add as holding none', () => {
		// What a Max deposit leaves behind: 0.000000086419814669 GSUSD.
		const left = draft({ wallet: { ...WALLET, gsusdBalance: 86_419_814_669n } });
		expect(left.blocker).toBe('This takes both tokens. Your wallet holds no GSUSD. Choose USDC only to add without it.');
		expect(left.ready).toBe(false);
	});

	it('names the token a wallet lacks, one or both', () => {
		expect(draft({ wallet: { ...WALLET, pairBalance: 0n }, typed: '10' })).toMatchObject({
			blocker: 'This takes both tokens. Your wallet holds no USDC.',
			ready: false,
		});
		expect(draft({ wallet: { ...WALLET, gsusdBalance: 0n } }).blocker).toBe('This takes both tokens. Your wallet holds no GSUSD. Choose USDC only to add without it.');
		expect(draft({ wallet: { ...WALLET, gsusdBalance: 0n, pairBalance: 0n } }).blocker).toBe(
			'This takes both tokens. Your wallet holds no GSUSD and no USDC.'
		);
	});

	it('says under the typed field when it is more than the balance', () => {
		const result = draft({ typed: '6000' });
		expect(result.reason).toEqual({ field: 'gsusd', text: 'More than your balance' });
		expect(result.ready).toBe(false);
	});

	it('says under the other field when that token is what runs short', () => {
		const result = draft({ wallet: { ...WALLET, pairBalance: 200n * USDC_1 }, typed: '1000' });
		expect(result.reason).toEqual({ field: 'pair', text: 'This needs 1,035.99 USDC and your wallet holds 200.00 USDC.' });
		expect(result.ready).toBe(false);
	});

	it('refuses text that is not an amount, and an amount too small to add', () => {
		expect(draft({ typed: '1e3' }).reason).toEqual({ field: 'gsusd', text: 'Only digits and one decimal point' });
		expect(draft({ typed: '0' }).reason).toEqual({ field: 'gsusd', text: 'Enter an amount' });
		expect(draft({ side: 'pair', typed: '1.0000001' }).reason).toEqual({ field: 'pair', text: 'More decimals than USDC supports' });
		expect(draft({ typed: '0.000000000000000001' }).reason).toEqual({ field: 'gsusd', text: 'This amount is too small to add.' });
	});

	it('caps Max at what the other token can pair with', () => {
		// 5,000 GSUSD would need about 5,180 USDC; 10,000 USDC pairs with about 9,652 GSUSD.
		const result = draft();
		expect(result.max.gsusd).toBe(5_000n * E18);
		expect((result.max.pair ?? 0n) / USDC_1).toBe(5_179n);
		const short = draft({ wallet: { ...WALLET, pairBalance: 1_035_989_742n } });
		// The USDC that pairs with 1,000 GSUSD, rounded up, pairs back with a hair over 1,000.
		expect((short.max.gsusd ?? 0n) / 10n ** 12n).toBe(1_000_000_000n);
		expect(short.max.pair).toBe(1_035_989_742n);
		// Whatever Max gives, the deposit built from it fits both balances.
		const filled = draft({ wallet: { ...WALLET, pairBalance: 1_035_989_742n }, typed: '1000' });
		expect(filled.deposit?.pair).toBeLessThanOrEqual(1_035_989_742n);
		expect(filled.ready).toBe(true);
	});

	it('is not ready without a wallet, and says nothing against it', () => {
		const result = draft({ wallet: NO_WALLET, connected: false, typed: '1000' });
		expect(result.deposit?.gsusd).toBe(1_000n * E18);
		expect(result).toMatchObject({ reason: undefined, blocker: undefined, ready: false });
	});

	it('is not ready while balances or allowances are unread, and says when a read failed', () => {
		expect(draft({ wallet: { ...NO_WALLET, isError: true }, typed: '10' })).toMatchObject({
			blocker: 'Your balances could not be read. Check your connection and try again.',
			ready: false,
		});
		expect(draft({ wallet: { ...WALLET, gsusdAllowance: undefined }, typed: '10' }).ready).toBe(false);
	});

	it('follows the token order: GSUSD as token1 gives the same deposit', () => {
		const reversed = { ...POOL, tokens: { ...POOL.tokens, gsusdIsToken0: false }, sqrtPriceX96: (1n << 96n) * 10n ** 6n, tick: 276324 };
		const result = draft({ pool: reversed, typed: '1000' });
		expect(result.range).toEqual({ tickLower: 276270, tickUpper: 276380 });
		expect(result.priceE6).toBe(1_000_000n);
		expect(result.deposit?.gsusd).toBe(1_000n * E18);
		expect(result.deposit?.pair).toBe(1_035_989_742n);
		// The floors follow the tokens, not their order in the pool.
		expect((result.minimum?.gsusd ?? 0n) / 10n ** 16n).toBe(81_478n);
		expect((result.minimum?.pair ?? 0n) / 10n ** 4n).toBe(85_077n);
	});
});
