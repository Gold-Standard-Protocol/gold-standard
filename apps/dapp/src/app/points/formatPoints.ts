/**
 * Groups the thousands of a points figure for reading ("1234567.80" to "1,234,567.80"). The
 * API sends points as decimal strings with two fraction digits and the dapp does no
 * arithmetic on them. Anything that is not a plain decimal is returned unchanged.
 */
export function formatPoints(raw: string): string {
	const match = /^(\d+)(\.\d+)?$/.exec(raw);
	if (!match) return raw;
	return match[1].replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (match[2] ?? '');
}

/** True for a points figure that is zero ("0", "0.00"), so an empty state can say so in words. */
export function isZeroPoints(raw: string): boolean {
	return /^0+(\.0+)?$/.test(raw);
}

/** A wei amount the API sent as a decimal string, or undefined when it is not one. */
export function parseWei(raw: string): bigint | undefined {
	return /^\d{1,78}$/.test(raw) ? BigInt(raw) : undefined;
}

/** A share in basis points as a percentage figure without the sign: 1000 to "10", 250 to "2.5". */
export function formatShare(bps: number): string {
	return String(Number((bps / 100).toFixed(2)));
}

const UTC_DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const UTC_TIME = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC' });

/** A unix time in seconds as "14 Nov 2026, 12:00 UTC": the schedule is the same instant for every visitor. */
export function formatUtc(timestampSeconds: number): string {
	const date = new Date(timestampSeconds * 1000);
	return `${UTC_DATE.format(date)}, ${UTC_TIME.format(date)} UTC`;
}

const WALL_CLOCK = { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const;

export interface LocalMoment {
	/** The instant in the visitor's own time zone, with the zone named: "14 Feb 2027, 13:00 CET". */
	local: string;
	/** The same instant in UTC, or undefined when the visitor's zone is at UTC then and `local` already says it. */
	utc: string | undefined;
}

/**
 * A unix time in seconds as the visitor's own date and time, with the UTC form beside it.
 * Only the time zone is the visitor's. The words and the order are the page's own, as in
 * formatUtc: the page is English, and a date in the browser's language (other digits, another
 * script, right to left) does not read inside its sentences. The zone defaults to the
 * browser's; specs pass one.
 */
export function formatLocal(timestampSeconds: number, timeZone?: string): LocalMoment {
	const date = new Date(timestampSeconds * 1000);
	const inZone = (zone: string | undefined, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat =>
		new Intl.DateTimeFormat('en-GB', { ...options, timeZone: zone });
	// The same wall clock in the visitor's zone as in UTC means the zone is at UTC at that instant.
	if (inZone(timeZone, WALL_CLOCK).format(date) === inZone('UTC', WALL_CLOCK).format(date)) {
		return { local: formatUtc(timestampSeconds), utc: undefined };
	}
	const day = inZone(timeZone, { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
	const time = inZone(timeZone, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date);
	const zoneName = inZone(timeZone, { timeZoneName: 'short' })
		.formatToParts(date)
		.find((part) => part.type === 'timeZoneName')?.value;
	return { local: [`${day}, ${time}`, zoneName].filter(Boolean).join(' '), utc: formatUtc(timestampSeconds) };
}
