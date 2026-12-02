import { describe, expect, it } from 'vitest';
import {
	PENDING_MAX_AGE_SECONDS,
	PENDING_STORAGE_KEY,
	REF_MAX_AGE_MS,
	REF_STORAGE_KEY,
	clearPending,
	clearRef,
	parseRef,
	readPendingIssuedAt,
	readRef,
	readStoredRef,
	searchWithoutRef,
	storePending,
	storeRef,
} from './refCapture';

const WALLET = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const REFERRER = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';
const NOW = 1_800_000_000_000;

function memoryStorage(initial: Record<string, string> = {}) {
	const items = new Map(Object.entries(initial));
	return {
		items,
		getItem: (key: string) => items.get(key) ?? null,
		setItem: (key: string, value: string) => void items.set(key, value),
		removeItem: (key: string) => void items.delete(key),
	};
}

const blocked = {
	getItem: (): string | null => {
		throw new Error('SecurityError');
	},
	setItem: (): void => {
		throw new Error('QuotaExceededError');
	},
	removeItem: (): void => {
		throw new Error('SecurityError');
	},
};

describe('parseRef', () => {
	it('reads a checksummed or lowercase address and returns it checksummed', () => {
		expect(parseRef(`?ref=${REFERRER}`)).toBe(REFERRER);
		expect(parseRef(`?ref=${REFERRER.toLowerCase()}`)).toBe(REFERRER);
		expect(parseRef(`?utm=x&ref=${REFERRER}&other=1`)).toBe(REFERRER);
	});

	it.each([
		['no parameter', ''],
		['an empty value', '?ref='],
		['a short value', '?ref=0x1234'],
		['a name', '?ref=vitalik.eth'],
		['a broken checksum', `?ref=${REFERRER.replace('3C44', '3c44')}`],
		['the zero address', '?ref=0x0000000000000000000000000000000000000000'],
		['markup', '?ref=<script>alert(1)</script>'],
		['an address with a suffix', `?ref=${REFERRER}00`],
	])('ignores %s', (_name, search) => {
		expect(parseRef(search)).toBeUndefined();
	});
});

describe('storeRef and readRef', () => {
	it('remembers the referrer for thirty days and not longer', () => {
		const storage = memoryStorage();
		expect(storeRef(REFERRER, NOW, storage)).toEqual({ referrer: REFERRER });
		expect(readRef(NOW, storage)).toBe(REFERRER);
		expect(readRef(NOW + REF_MAX_AGE_MS, storage)).toBe(REFERRER);
		expect(readRef(NOW + REF_MAX_AGE_MS + 1, storage)).toBeUndefined();
	});

	it.each([
		['text that is not JSON', 'not json'],
		['a bare string', JSON.stringify(REFERRER)],
		['null', 'null'],
		['a value that is not an address', JSON.stringify({ referrer: 'javascript:alert(1)', storedAt: NOW })],
		['the zero address', JSON.stringify({ referrer: '0x0000000000000000000000000000000000000000', storedAt: NOW })],
		['no time', JSON.stringify({ referrer: REFERRER })],
		['a time that is not a number', JSON.stringify({ referrer: REFERRER, storedAt: 'yesterday' })],
		['a time far in the future', JSON.stringify({ referrer: REFERRER, storedAt: NOW + 2 * REF_MAX_AGE_MS })],
	])('never trusts a stored value: %s', (_name, raw) => {
		expect(readRef(NOW, memoryStorage({ [REF_STORAGE_KEY]: raw }))).toBeUndefined();
	});

	it('survives a browser that blocks storage', () => {
		// Nothing is kept, and the caller still gets the referrer to hold for the visit.
		expect(storeRef(REFERRER, NOW, blocked)).toEqual({ referrer: REFERRER });
		expect(readRef(NOW, blocked)).toBeUndefined();
		expect(() => clearRef(blocked)).not.toThrow();
	});

	it('uses the browser storage by default', () => {
		window.localStorage.clear();
		expect(storeRef(REFERRER, NOW)).toEqual({ referrer: REFERRER });
		expect(window.localStorage.getItem(REF_STORAGE_KEY)).toContain(REFERRER);
		expect(readRef(NOW)).toBe(REFERRER);
		clearRef();
		expect(readRef(NOW)).toBeUndefined();
	});

	it('lets the newest link win and remembers the referrer it replaced', () => {
		const storage = memoryStorage();
		storeRef(REFERRER, NOW, storage);
		expect(storeRef(WALLET, NOW + 1, storage)).toEqual({ referrer: WALLET, replaced: REFERRER });
		expect(readStoredRef(NOW + 2, storage)).toEqual({ referrer: WALLET, replaced: REFERRER });
		expect(readRef(NOW + 2, storage)).toBe(WALLET);
	});

	it('keeps saying what was replaced when the same link is opened again, and nothing when nothing was', () => {
		const storage = memoryStorage();
		storeRef(REFERRER, NOW, storage);
		expect(storeRef(REFERRER, NOW + 1, storage)).toEqual({ referrer: REFERRER });
		storeRef(WALLET, NOW + 2, storage);
		expect(storeRef(WALLET, NOW + 3, storage)).toEqual({ referrer: WALLET, replaced: REFERRER });
	});

	it('does not count an expired or malformed earlier link as replaced', () => {
		const expired = memoryStorage();
		storeRef(REFERRER, NOW, expired);
		expect(storeRef(WALLET, NOW + REF_MAX_AGE_MS + 1, expired)).toEqual({ referrer: WALLET });
		const malformed = memoryStorage({ [REF_STORAGE_KEY]: JSON.stringify({ referrer: WALLET, replaced: 'javascript:alert(1)', storedAt: NOW }) });
		expect(readStoredRef(NOW, malformed)).toEqual({ referrer: WALLET });
	});

	it('clears the referrer and any unfinished request with it', () => {
		const storage = memoryStorage();
		storeRef(REFERRER, NOW, storage);
		storePending({ wallet: WALLET, referrer: REFERRER, issuedAt: 1_800_000_000 }, storage);
		clearRef(storage);
		expect(storage.items.size).toBe(0);
	});
});

describe('the unfinished signature request', () => {
	const issuedAt = 1_800_000_000;

	it('is reused for the same wallet and referrer while it is fresh', () => {
		const storage = memoryStorage();
		storePending({ wallet: WALLET, referrer: REFERRER, issuedAt }, storage);
		expect(readPendingIssuedAt(WALLET, REFERRER, issuedAt + 60, storage)).toBe(issuedAt);
		expect(readPendingIssuedAt(WALLET, REFERRER, issuedAt + PENDING_MAX_AGE_SECONDS, storage)).toBe(issuedAt);
	});

	it('is not reused once it could arrive expired, for another wallet or for another referrer', () => {
		const storage = memoryStorage();
		storePending({ wallet: WALLET, referrer: REFERRER, issuedAt }, storage);
		expect(readPendingIssuedAt(WALLET, REFERRER, issuedAt + PENDING_MAX_AGE_SECONDS + 1, storage)).toBeUndefined();
		expect(readPendingIssuedAt(REFERRER, REFERRER, issuedAt + 60, storage)).toBeUndefined();
		expect(readPendingIssuedAt(WALLET, WALLET, issuedAt + 60, storage)).toBeUndefined();
		expect(readPendingIssuedAt(WALLET, REFERRER, issuedAt - 1, storage)).toBeUndefined();
	});

	it('ignores a malformed record and a blocked storage', () => {
		for (const raw of ['{', 'null', JSON.stringify({ wallet: WALLET, referrer: REFERRER, issuedAt: '1' }), JSON.stringify({ wallet: 1 })]) {
			expect(readPendingIssuedAt(WALLET, REFERRER, issuedAt, memoryStorage({ [PENDING_STORAGE_KEY]: raw }))).toBeUndefined();
		}
		expect(readPendingIssuedAt(WALLET, REFERRER, issuedAt, blocked)).toBeUndefined();
		expect(() => storePending({ wallet: WALLET, referrer: REFERRER, issuedAt }, blocked)).not.toThrow();
		expect(() => clearPending(blocked)).not.toThrow();
	});

	it('is forgotten once cleared', () => {
		const storage = memoryStorage();
		storePending({ wallet: WALLET, referrer: REFERRER, issuedAt }, storage);
		clearPending(storage);
		expect(readPendingIssuedAt(WALLET, REFERRER, issuedAt, storage)).toBeUndefined();
	});
});

describe('searchWithoutRef', () => {
	it('removes the referrer and keeps the rest', () => {
		expect(searchWithoutRef(`?ref=${REFERRER}`)).toBe('');
		expect(searchWithoutRef(`?a=1&ref=${REFERRER}&b=2`)).toBe('?a=1&b=2');
		expect(searchWithoutRef('')).toBe('');
	});
});
