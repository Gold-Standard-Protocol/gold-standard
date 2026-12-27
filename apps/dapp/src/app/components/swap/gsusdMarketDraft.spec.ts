import { draftMarketSwap, marketSummary, type MarketDraftInput } from './gsusdMarketDraft';

const E18 = 10n ** 18n;
const USDC_1 = 10n ** 6n;
const USDC = { symbol: 'USDC', decimals: 6 };
const quoteOf = (amountOut: bigint) => ({ amountOut, minOut: (amountOut * 9_950n) / 10_000n, notEnoughLiquidity: false, isError: false });
const SILENT = { amountOut: undefined, minOut: undefined, notEnoughLiquidity: false, isError: false };
const BUY_UNIT = { amountIn: USDC_1, amountOut: (E18 * 9_995n) / 10_000n };
const SELL_UNIT = { amountIn: E18, amountOut: 999_450n };
const FREE = {};
const PAID = { saleFeeRecipient: '0xBEaEd7bacD53EB4c37bbbD0fBD7276a825D04D4c' } as const;
const buy: MarketDraftInput = { side: 'buy', route: FREE, unit: BUY_UNIT, pair: USDC, typed: '1000', balance: 5_000n * USDC_1, quote: quoteOf(999_110_000_000_000_000_000n) };
const sell: MarketDraftInput = { side: 'sell', route: FREE, unit: SELL_UNIT, pair: USDC, typed: '1000', balance: 5_000n * E18, quote: quoteOf(999_013_330n) };

describe('draftMarketSwap', () => {
	it('shows what a purchase brings, its price and its floor', () => {
		const draft = draftMarketSwap(buy);
		expect(draft.figures).toMatchObject({ receives: '999.11 GSUSD', least: '994.11 GSUSD', price: '1.0009 USDC per GSUSD' });
		expect(draft.ready).toBe(true);
		expect(draft.warning).toBeUndefined();
	});

	it('shows a sale the same way, in the other token', () => {
		const draft = draftMarketSwap(sell);
		expect(draft.figures).toMatchObject({ receives: '999.01 USDC', least: '994.01 USDC', price: '0.9990 USDC per GSUSD' });
		expect(draft.ready).toBe(true);
	});

	it('takes the protocol share of a purchase from what is paid, and counts it in the price', () => {
		// 1,000 USDC: 0.50 to the protocol, 999.50 to the pool.
		const draft = draftMarketSwap({ ...buy, route: PAID, quote: quoteOf(998_610_000_000_000_000_000n) });
		expect(draft.figures).toMatchObject({ receives: '998.61 GSUSD', least: '993.61 GSUSD', fee: '0.50 USDC', price: '1.0014 USDC per GSUSD' });
		expect(draft.ready).toBe(true);
		expect(marketSummary('buy', USDC, '1000', draft).lines).toContainEqual({ label: 'Protocol fee, included', value: '0.50 USDC' });
	});

	it('takes the protocol share of a sale from what the pool pays: every figure shown is after it', () => {
		const draft = draftMarketSwap({ ...sell, route: PAID });
		expect(draft.figures).toMatchObject({ receives: '998.51 USDC', least: '993.52 USDC', fee: '0.50 USDC', price: '0.9985 USDC per GSUSD' });
		// The floor sent to the pool is before the share, as the router checks it.
		expect(draft.figures?.minOut).toBe(quoteOf(999_013_330n).minOut);
	});

	it('names no fee on a route that takes none', () => {
		const draft = draftMarketSwap(buy);
		expect(draft.figures?.fee).toBeUndefined();
		expect(marketSummary('buy', USDC, '1000', draft).lines).toHaveLength(2);
	});

	it('quotes a visitor with no wallet and a wallet that holds too little, and offers neither the swap', () => {
		const visitor = draftMarketSwap({ ...buy, balance: undefined });
		expect(visitor.figures).toBeDefined();
		expect(visitor.ready).toBe(false);
		const short = draftMarketSwap({ ...buy, balance: 10n * USDC_1 });
		expect(short.reason).toBe('More than your balance');
		expect(short.figures).toBeDefined();
		expect(short.ready).toBe(false);
	});

	it('refuses an order past what the pool holds, whose quote is only what it could fill', () => {
		const draft = draftMarketSwap({ ...sell, typed: '10000', balance: 20_000n * E18, quote: quoteOf(5_416_097_725n) });
		expect(draft.problem).toBe(
			'The pool is too thin for 10,000.00 GSUSD: its size alone would cost you about 45.8%. The page stops at 2%. Try a smaller amount.'
		);
		expect(draft.figures).toBeUndefined();
		expect(draft.ready).toBe(false);
	});

	it('warns when the size costs 1% and still offers the swap', () => {
		const draft = draftMarketSwap({ ...buy, quote: quoteOf(985n * E18) });
		expect(draft.warning).toBe('The pool is thin for this amount: its size costs you about 1.4%. A smaller amount costs less.');
		expect(draft.ready).toBe(true);
	});

	it('lets a holder sell when GSUSD has slipped from a dollar, and says where it trades', () => {
		const draft = draftMarketSwap({ ...sell, typed: '100', unit: { amountIn: E18, amountOut: 950_000n }, quote: quoteOf(94_900_000n) });
		expect(draft.problem).toBeUndefined();
		expect(draft.warning).toBe('GSUSD is away from one dollar in this pool: it trades at 0.9500 USDC per GSUSD.');
		expect(draft.ready).toBe(true);
	});

	it('waits for the pool price before it judges an amount', () => {
		expect(draftMarketSwap({ ...buy, unit: { ...BUY_UNIT, amountOut: undefined } })).toMatchObject({ problem: undefined, figures: undefined, ready: false });
	});

	it('tells a pool that cannot answer from a node that did not', () => {
		expect(draftMarketSwap({ ...buy, quote: { ...SILENT, notEnoughLiquidity: true } }).problem).toBe('The pool cannot take 1,000.00 USDC right now. Try a smaller amount.');
		expect(draftMarketSwap({ ...buy, quote: { ...SILENT, isError: true } }).problem).toContain('could not be read');
		expect(draftMarketSwap({ ...buy, quote: SILENT })).toMatchObject({ problem: undefined, figures: undefined, ready: false });
	});

	it('says nothing before an amount is typed and names what is wrong with one that is not a number', () => {
		expect(draftMarketSwap({ ...buy, typed: '', quote: SILENT })).toMatchObject({ reason: undefined, amountIn: undefined, ready: false });
		expect(draftMarketSwap({ ...buy, typed: '1,5', quote: SILENT }).reason).toBe('Only digits and one decimal point');
	});
});

describe('marketSummary', () => {
	it('heads the review with exactly what was typed and lists what arrives', () => {
		const summary = marketSummary('buy', USDC, '1000', draftMarketSwap(buy));
		expect(summary).toMatchObject({ noun: 'purchase', amount: '1000', unit: 'USDC', done: 'The GSUSD is in your wallet.' });
		expect(summary.lines.map((line) => line.value)).toEqual(['999.11 GSUSD', '994.11 GSUSD']);
		expect(summary.stepLabels['approve-pay']).toBe('Allow Uniswap to take 1,000.00 USDC');
		expect(marketSummary('sell', USDC, '1000', draftMarketSwap(sell))).toMatchObject({ noun: 'sale', unit: 'GSUSD', done: 'The USDC is in your wallet.' });
	});
});
