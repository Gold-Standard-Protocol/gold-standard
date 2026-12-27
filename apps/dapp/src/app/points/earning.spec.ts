import { describe, expect, it } from 'vitest';
import { isHighestRate, parseRate, pointsPerDay } from './earning';
import { LIQUIDITY_PROGRAM, PROGRAM } from './testSupport';

const GSUSD = (amount: number): string => (BigInt(amount) * 10n ** 18n).toString();

describe('parseRate', () => {
	it('reads whole and decimal rates', () => {
		expect(parseRate('5')).toBe(5_000_000n);
		expect(parseRate('2.5')).toBe(2_500_000n);
		expect(parseRate('0.000001')).toBe(1n);
	});

	it.each(['', 'five', '-1', '1e3', '1.', '.5', '1.0000001', ' 5'])('refuses %j', (raw) => {
		expect(parseRate(raw)).toBeUndefined();
	});
});

describe('isHighestRate', () => {
	it('is true only for a figure above every other', () => {
		expect(isHighestRate('5', ['2', '1'])).toBe(true);
		expect(isHighestRate('2', ['2', '1'])).toBe(false);
		expect(isHighestRate('1', ['2', '1'])).toBe(false);
		expect(isHighestRate('2.5', ['2.49'])).toBe(true);
	});

	it('claims nothing about a figure it cannot read', () => {
		expect(isHighestRate('many', ['1'])).toBe(false);
		expect(isHighestRate('5', ['1', 'few'])).toBe(false);
	});
});

describe('pointsPerDay', () => {
	const balances = { debt: GSUSD(1000), poolDeposit: GSUSD(500), liquidity: GSUSD(2000), waiting: GSUSD(0) };

	it('is each balance times its rate, and nothing more', () => {
		// 1000 x 1 + 500 x 2 + 2000 x 5 = 12,000 a day.
		expect(pointsPerDay({ balances, program: LIQUIDITY_PROGRAM, referred: false })).toBe('12000.00');
	});

	it('leaves liquidity out while the API sends no liquidity rate', () => {
		expect(pointsPerDay({ balances, program: PROGRAM, referred: false })).toBe('2000.00');
	});

	it('adds the bonus of a wallet that confirmed a referral', () => {
		expect(pointsPerDay({ balances, program: LIQUIDITY_PROGRAM, referred: true })).toBe('12600.00');
	});

	it('counts USDC waiting below the price at its own rate, and not at all while the API sends none', () => {
		const waiting = { debt: '0', poolDeposit: '0', liquidity: '0', waiting: '2000000000000000000000' };
		expect(pointsPerDay({ balances: waiting, program: LIQUIDITY_PROGRAM, referred: false })).toBe('6000.00');
		expect(pointsPerDay({ balances: waiting, program: { ...LIQUIDITY_PROGRAM, waitingPointsPerDollarDay: null }, referred: false })).toBe('0.00');
	});

	it('follows changed rates, decimal rates included', () => {
		const program = { ...LIQUIDITY_PROGRAM, liquidityPointsPerDollarDay: '2.5', referredBonusBps: 250 };
		// 1000 + 1000 + 5000 = 7,000, plus 2.5%.
		expect(pointsPerDay({ balances, program, referred: true })).toBe('7175.00');
	});

	it('rounds down to two fraction digits', () => {
		const small = { debt: '1234567890123456789', poolDeposit: '0', liquidity: '0', waiting: '0' };
		expect(pointsPerDay({ balances: small, program: PROGRAM, referred: false })).toBe('1.23');
	});

	it('is a plain zero for a wallet with no balance', () => {
		const none = { debt: '0', poolDeposit: '0', liquidity: '0', waiting: '0' };
		expect(pointsPerDay({ balances: none, program: LIQUIDITY_PROGRAM, referred: true })).toBe('0.00');
	});

	it('gives no figure when a balance, a rate or the referral bonus cannot be read', () => {
		const input = { balances, program: LIQUIDITY_PROGRAM, referred: false };
		expect(pointsPerDay({ ...input, balances: { ...balances, debt: 'n/a' } })).toBeUndefined();
		expect(pointsPerDay({ ...input, program: { ...LIQUIDITY_PROGRAM, poolPointsPerGsusdDay: 'two' } })).toBeUndefined();
		expect(pointsPerDay({ ...input, program: { ...LIQUIDITY_PROGRAM, referredBonusBps: Number.NaN } })).toBeUndefined();
		expect(pointsPerDay({ ...input, program: { ...LIQUIDITY_PROGRAM, referredBonusBps: -1 } })).toBeUndefined();
	});

	it('does not read a liquidity balance it does not count', () => {
		const unread = { ...balances, liquidity: 'n/a' };
		expect(pointsPerDay({ balances: unread, program: PROGRAM, referred: false })).toBe('2000.00');
	});
});
