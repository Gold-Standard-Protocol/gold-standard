import {
	borrowLimitReason,
	depositAndBorrowSummary,
	minProceedsFigure,
	salePriceFigure,
	saleProblem,
	saleWarning,
	type SaleFigures,
} from './depositAndBorrowWording';

const E18 = 10n ** 18n;
const figures = {
	deposit: '1.5',
	symbol: 'XAUT',
	borrow: 2_000n * E18,
	mintFee: { bps: 5n, fee: E18, received: 1_999n * E18 },
	ratioPercent: 300,
	liquidationPrice: 1466.6666,
};

describe('depositAndBorrowSummary', () => {
	it('heads the review with the GSUSD borrowed and lists the deposit and the position it leaves', () => {
		const summary = depositAndBorrowSummary(figures);
		expect(summary.noun).toBe('deposit and borrow');
		expect([summary.verb, summary.amount, summary.unit]).toEqual(['Borrowing', '2000', 'GSUSD']);
		expect(summary.lines).toEqual([
			{ label: 'Collateral', value: '1.5 XAUT' },
			{ label: 'To your wallet', value: '1,999.00 GSUSD' },
			{ label: 'Collateral ratio', value: '300.0%' },
			{ label: 'Liquidation price', value: '$1,466.67 per ounce' },
		]);
		expect(summary.note).toBe('Your vault owes the full 2,000 GSUSD. The 0.05% mint fee is taken from what it sends you.');
	});

	it('names each step by what it moves', () => {
		expect(depositAndBorrowSummary(figures).stepLabels).toEqual({
			'approve-collateral': 'Allow the vault to take 1.5 XAUT',
			deposit: 'Deposit 1.5 XAUT as collateral',
			mint: 'Borrow 2,000 GSUSD against it',
		});
	});

	it('says plainly what a run that stops after the deposit left behind', () => {
		const { stoppedAfter, done } = depositAndBorrowSummary(figures);
		expect(stoppedAfter?.['deposit']).toBe(
			'Your 1.5 XAUT was deposited as collateral and nothing was borrowed. Try the step again, or close this and borrow later on the Mint tab.'
		);
		expect(stoppedAfter?.['approve-collateral']).toBe('The vault may now take 1.5 XAUT. Nothing was deposited and nothing was borrowed.');
		expect(done).toBe('Deposited 1.5 XAUT and borrowed 2,000 GSUSD.');
	});

	it('leaves the fee note out for an account that pays none, and caps a very high ratio', () => {
		const summary = depositAndBorrowSummary({ ...figures, mintFee: { bps: 0n, fee: 0n, received: figures.borrow }, ratioPercent: 4200 });
		expect(summary.note).toBeUndefined();
		expect(summary.lines[2].value).toBe('above 1,000%');
	});
});

describe('depositAndBorrowSummary with the GSUSD sold for USDC', () => {
	const sale: SaleFigures = { symbol: 'USDC', decimals: 6, sold: 1_999n * E18, proceeds: 1_997_400_000n, minProceeds: 1_987_413_000n, protocolFee: 0n };
	const summary = depositAndBorrowSummary({ ...figures, sale });

	it('shows what reaches the wallet in USDC and the least it can be, and still heads the dialog with the debt', () => {
		expect([summary.verb, summary.amount, summary.unit]).toEqual(['Borrowing', '2000', 'GSUSD']);
		expect(summary.lines).toEqual([
			{ label: 'Collateral', value: '1.5 XAUT' },
			{ label: 'To your wallet', value: 'about 1,997.40 USDC' },
			{ label: 'At least', value: '1,987.41 USDC' },
			{ label: 'Collateral ratio', value: '300.0%' },
			{ label: 'Liquidation price', value: '$1,466.67 per ounce' },
		]);
		expect(summary.note).toBe(
			'Your vault owes the full 2,000 GSUSD. The 0.05% mint fee is taken from what it sends you. The 1,999.00 GSUSD it sends you is sold for USDC on Uniswap. The sale is refused if it would bring you less than 1,987.41 USDC.'
		);
	});

	it('says what the protocol takes of the sale, and that the figures shown are after it', () => {
		const withFee = depositAndBorrowSummary({ ...figures, sale: { ...sale, protocolFee: 999_200n } });
		expect(withFee.note).toBe(
			'Your vault owes the full 2,000 GSUSD. The 0.05% mint fee is taken from what it sends you. The 1,999.00 GSUSD it sends you is sold for USDC on Uniswap. The protocol takes 0.05% of what the sale brings, about 1.00 USDC, and what you receive is after it. The sale is refused if it would bring you less than 1,987.41 USDC.'
		);
	});

	it('names the two steps of the sale after the three of the loan', () => {
		expect(summary.stepLabels).toEqual({
			'approve-collateral': 'Allow the vault to take 1.5 XAUT',
			deposit: 'Deposit 1.5 XAUT as collateral',
			mint: 'Borrow 2,000 GSUSD against it',
			'approve-sell': 'Allow Uniswap to take 1,999.00 GSUSD',
			sell: 'Sell 1,999.00 GSUSD for USDC on Uniswap',
		});
	});

	it('says the loan is open, the GSUSD is in the wallet and nothing was sold when a run stops before the sale', () => {
		expect(summary.stoppedAfter?.['mint']).toBe(
			'Your loan is open: your vault owes 2,000 GSUSD and the 1,999.00 GSUSD is in your wallet. Nothing was sold. Try the step again, or close this and keep the GSUSD.'
		);
		expect(summary.stoppedAfter?.['approve-sell']).toBe(
			'Your loan is open: your vault owes 2,000 GSUSD and the 1,999.00 GSUSD is in your wallet. Uniswap may now take it, but nothing was sold. Try the step again, or close this and keep the GSUSD.'
		);
		// The earlier stops read as they do without the sale.
		expect(summary.stoppedAfter?.['deposit']).toBe(depositAndBorrowSummary(figures).stoppedAfter?.['deposit']);
	});

	it('says what was done once the sale has confirmed', () => {
		expect(summary.done).toBe('Deposited 1.5 XAUT, borrowed 2,000 GSUSD and sold 1,999.00 GSUSD for USDC. The USDC is in your wallet.');
	});

	it('uses the symbol the token gives, and carries the thin-pool warning only with a sale', () => {
		const other = depositAndBorrowSummary({ ...figures, sale: { ...sale, symbol: 'USDT' }, saleWarning: 'Thin.' });
		expect(other.lines[1].value).toBe('about 1,997.40 USDT');
		expect(other.stepLabels['sell']).toBe('Sell 1,999.00 GSUSD for USDT on Uniswap');
		expect(other.warning).toBe('Thin.');
		expect(depositAndBorrowSummary({ ...figures, saleWarning: 'Thin.' }).warning).toBeUndefined();
	});

	it('says nothing of a sale when GSUSD is received', () => {
		const plain = depositAndBorrowSummary(figures);
		expect(plain.stoppedAfter?.['mint']).toBeUndefined();
		expect(plain.stepLabels['sell']).toBeUndefined();
		expect(plain.lines.map((line) => line.label)).not.toContain('At least');
	});
});

describe('the figures of a sale', () => {
	const sale: SaleFigures = { symbol: 'USDC', decimals: 6, sold: 1_000n * E18, proceeds: 985_000_000n, minProceeds: 980_075_000n, protocolFee: 0n };

	it('rounds the floor down to the cent, never up past the floor itself', () => {
		expect(minProceedsFigure({ ...sale, minProceeds: 994_507_999n })).toBe('994.50 USDC');
		expect(minProceedsFigure(sale)).toBe('980.07 USDC');
	});

	it('states the price each GSUSD brings', () => {
		expect(salePriceFigure(sale)).toBe('0.985 USDC per GSUSD');
		expect(salePriceFigure({ ...sale, proceeds: 999_237_000n })).toBe('0.9992 USDC per GSUSD');
	});

	it('warns that the pool is thin and what the sale gives up in dollars', () => {
		expect(saleWarning(sale)).toBe(
			'The pool is thin for an amount this size: selling 1,000.00 GSUSD here gives up about $15.00 against one dollar for each GSUSD. Borrowing less gives up less.'
		);
	});
});

describe('saleProblem', () => {
	const base = { sold: 1_000n * E18, symbol: 'USDC', notEnoughLiquidity: false, quoteFailed: false, readsFailed: false, refused: undefined };

	it('is nothing when a sale can be offered', () => {
		expect(saleProblem(base)).toBeUndefined();
	});

	it('says the market cannot take the amount when the quoter reverts, and what to do', () => {
		expect(saleProblem({ ...base, notEnoughLiquidity: true })).toBe(
			'The GSUSD market cannot take 1,000.00 GSUSD right now. Borrow less, or receive GSUSD and sell it in parts.'
		);
	});

	it('names a price that could not be read, and a wallet that could not', () => {
		expect(saleProblem({ ...base, quoteFailed: true })).toBe(
			'The pool price could not be read, so the sale cannot be offered. Check your connection; it is asked for again every few seconds.'
		);
		expect(saleProblem({ ...base, readsFailed: true })).toBe(
			'Your wallet could not be read for the sale to USDC. Check your connection; it is read again shortly.'
		);
	});

	it('refuses a sale past the 2% line with the dollars it would give up', () => {
		const refused: SaleFigures = { symbol: 'USDC', decimals: 6, sold: base.sold, proceeds: 950_000_000n, minProceeds: 945_250_000n };
		expect(saleProblem({ ...base, refused })).toBe(
			'The pool is too thin to sell 1,000.00 GSUSD: the sale would give up about $50.00, more than 2% of it. Borrow less, or receive GSUSD and sell it in parts.'
		);
	});
});

describe('borrowLimitReason', () => {
	it('states the most the deposit can borrow and which limit sets it', () => {
		expect(borrowLimitReason(3_069n, 'ratio', '1,000 GSUSD')).toBe(
			'The most you can borrow against this deposit now is 3,069 GSUSD. The limit is set by your collateral ratio.'
		);
		expect(borrowLimitReason(500n, 'per-block cap', '1,000 GSUSD')).toContain('set by the protocol per-block mint cap');
	});

	it('says when the deposit cannot carry the minimum debt, or anything at all', () => {
		expect(borrowLimitReason(0n, 'minimum debt', '1,000 GSUSD')).toBe(
			'This deposit is too small to borrow the 1,000 GSUSD minimum. Deposit more, or deposit without borrowing.'
		);
		expect(borrowLimitReason(0n, 'debt ceiling', '1,000 GSUSD')).toBe(
			'Nothing can be borrowed against this deposit right now. The limit is set by this collateral debt ceiling.'
		);
	});
});
