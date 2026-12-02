import { borrowLimitReason, depositAndBorrowSummary } from './depositAndBorrowWording';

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
