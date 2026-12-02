import { describe, expect, it, vi } from 'vitest';
import { formatLocal, formatPoints, formatShare, formatUtc, isZeroPoints, parseWei } from './formatPoints';

describe('formatPoints', () => {
	it('groups thousands and keeps the two fraction digits the API sent', () => {
		expect(formatPoints('3000.00')).toBe('3,000.00');
		expect(formatPoints('1234567.80')).toBe('1,234,567.80');
		expect(formatPoints('0.00')).toBe('0.00');
		expect(formatPoints('999.99')).toBe('999.99');
	});

	it('does no arithmetic, so a figure beyond double precision is unchanged', () => {
		expect(formatPoints('123456789012345678901234567890.12')).toBe('123,456,789,012,345,678,901,234,567,890.12');
	});

	it('returns anything that is not a plain decimal as it came', () => {
		expect(formatPoints('1e9')).toBe('1e9');
		expect(formatPoints('-5.00')).toBe('-5.00');
		expect(formatPoints('')).toBe('');
	});
});

describe('isZeroPoints', () => {
	it('recognises zero and nothing else', () => {
		expect(isZeroPoints('0.00')).toBe(true);
		expect(isZeroPoints('0')).toBe(true);
		expect(isZeroPoints('0.01')).toBe(false);
		expect(isZeroPoints('10.00')).toBe(false);
		expect(isZeroPoints('')).toBe(false);
	});
});

describe('parseWei', () => {
	it('reads a decimal string and refuses the rest', () => {
		expect(parseWei('1500000000000000000')).toBe(1_500_000_000_000_000_000n);
		expect(parseWei('0')).toBe(0n);
		expect(parseWei('-1')).toBeUndefined();
		expect(parseWei('0x10')).toBeUndefined();
		expect(parseWei('1.5')).toBeUndefined();
		expect(parseWei('')).toBeUndefined();
	});
});

describe('schedule figures', () => {
	it('writes a share as a percentage figure', () => {
		expect(formatShare(1_000)).toBe('10');
		expect(formatShare(500)).toBe('5');
		expect(formatShare(250)).toBe('2.5');
	});

	it('writes an instant in the visitor own zone, in the words and order of the page, with the UTC form beside it', () => {
		const end = 1_794_571_200 + 90 * 86_400;
		expect(formatLocal(end, 'Europe/Berlin')).toEqual({ local: '11 Feb 2027, 13:00 CET', utc: '11 Feb 2027, 12:00 UTC' });
		expect(formatLocal(end, 'America/New_York')).toEqual({ local: '11 Feb 2027, 07:00 GMT-5', utc: '11 Feb 2027, 12:00 UTC' });
		expect(formatLocal(end, 'Asia/Riyadh')).toEqual({ local: '11 Feb 2027, 15:00 GMT+3', utc: '11 Feb 2027, 12:00 UTC' });
		// A date line apart: the local date differs from the UTC date and both are said.
		expect(formatLocal(end, 'Pacific/Auckland')).toEqual({ local: '12 Feb 2027, 01:00 GMT+13', utc: '11 Feb 2027, 12:00 UTC' });
	});

	it('does not follow the language of the browser: the page is English and so is the date', () => {
		const end = 1_794_571_200 + 90 * 86_400;
		const native = Intl.DateTimeFormat;
		const asked: (string | string[] | undefined)[] = [];
		// A browser set to Arabic, German or Japanese formats with that language whenever no locale is named.
		const spy = vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(function (locales?: string | string[], options?: Intl.DateTimeFormatOptions) {
			asked.push(locales);
			return new native(locales ?? 'ar-SA', options);
		} as typeof Intl.DateTimeFormat);
		try {
			const { local } = formatLocal(end, 'Asia/Riyadh');
			expect(local).toBe('11 Feb 2027, 15:00 GMT+3');
			expect(local).toMatch(/^[\x20-\x7E]+$/);
			expect(asked.length).toBeGreaterThan(0);
			expect(asked.every((locale) => locale === 'en-GB')).toBe(true);
		} finally {
			spy.mockRestore();
		}
	});

	it('says the instant once for a visitor whose zone is at UTC then', () => {
		const end = 1_794_571_200 + 90 * 86_400;
		expect(formatLocal(end, 'UTC')).toEqual({ local: '11 Feb 2027, 12:00 UTC', utc: undefined });
		// London is at UTC in February and an hour ahead in July.
		expect(formatLocal(end, 'Europe/London')).toEqual({ local: '11 Feb 2027, 12:00 UTC', utc: undefined });
		expect(formatLocal(end + 150 * 86_400, 'Europe/London')).toEqual({ local: '11 Jul 2027, 13:00 BST', utc: '11 Jul 2027, 12:00 UTC' });
	});

	it('writes an instant in UTC, the same for every visitor', () => {
		expect(formatUtc(1_794_571_200)).toBe('13 Nov 2026, 12:00 UTC');
		expect(formatUtc(1_794_571_200 + 14 * 86_400 + 59)).toBe('27 Nov 2026, 12:00 UTC');
	});
});
