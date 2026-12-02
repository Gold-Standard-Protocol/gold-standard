import { getAddress, isAddress, zeroAddress, type Address } from 'viem';

/**
 * The referrer a visitor arrived with, remembered in this browser until the wallet confirms
 * it or dismisses it. Nothing here is trusted: the value is validated as an address when it
 * is read from the link and again when it is read back from storage, and the API verifies
 * the signed message before any binding exists.
 */
export const REF_STORAGE_KEY = 'gs.points.ref';
export const REF_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** A signature request a wallet has not completed yet (a Safe still collecting owners). */
export const PENDING_STORAGE_KEY = 'gs.points.pending';
/** The API accepts a message for 24 hours; a request is reused for less, so it cannot arrive expired. */
export const PENDING_MAX_AGE_SECONDS = 20 * 60 * 60;

type RefStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** The browser's storage, or undefined where it is blocked (private windows, strict settings). */
function browserStorage(): RefStorage | undefined {
	try {
		return typeof window === 'undefined' ? undefined : window.localStorage;
	} catch {
		return undefined;
	}
}

/** A referrer address in checksummed form, or undefined for anything else, the zero address included. */
function toReferrer(value: unknown): Address | undefined {
	if (typeof value !== 'string' || !isAddress(value)) return undefined;
	const address = getAddress(value);
	return address === zeroAddress ? undefined : address;
}

/** The referrer named by a location search string ("?ref=0x..."), or undefined when it names none. */
export function parseRef(search: string): Address | undefined {
	return toReferrer(new URLSearchParams(search).get('ref'));
}

/** The remembered referrer and, when a newer link took the place of an earlier one, that earlier referrer. */
export interface StoredRef {
	referrer: Address;
	replaced?: Address;
}

/**
 * Remembers the referrer of the link the visitor just opened. The newest link wins: a
 * different referrer already remembered is replaced, and the record keeps its address so
 * that the prompt can say so before the wallet signs. Returns what is now remembered,
 * which lasts for this visit even where the browser refused to store it.
 */
export function storeRef(referrer: Address, now: number, storage: RefStorage | undefined = browserStorage()): StoredRef {
	const earlier = readStoredRef(now, storage);
	const replaced = earlier === undefined ? undefined : earlier.referrer === referrer ? earlier.replaced : earlier.referrer;
	const stored: StoredRef = replaced === undefined ? { referrer } : { referrer, replaced };
	try {
		storage?.setItem(REF_STORAGE_KEY, JSON.stringify({ ...stored, storedAt: now }));
	} catch {
		// Without storage the referrer still lasts for this visit, held by the page.
	}
	return stored;
}

/** What is remembered, or undefined when there is nothing, it is malformed or it is older than 30 days. */
export function readStoredRef(now: number, storage: RefStorage | undefined = browserStorage()): StoredRef | undefined {
	try {
		const raw = storage?.getItem(REF_STORAGE_KEY);
		if (!raw) return undefined;
		const parsed: unknown = JSON.parse(raw);
		if (typeof parsed !== 'object' || parsed === null) return undefined;
		const { referrer, storedAt, replaced } = parsed as { referrer?: unknown; storedAt?: unknown; replaced?: unknown };
		if (typeof storedAt !== 'number' || !Number.isFinite(storedAt)) return undefined;
		if (now - storedAt > REF_MAX_AGE_MS || storedAt > now + REF_MAX_AGE_MS) return undefined;
		const address = toReferrer(referrer);
		if (address === undefined) return undefined;
		const earlier = toReferrer(replaced);
		return earlier === undefined || earlier === address ? { referrer: address } : { referrer: address, replaced: earlier };
	} catch {
		return undefined;
	}
}

/** The remembered referrer alone. */
export function readRef(now: number, storage: RefStorage | undefined = browserStorage()): Address | undefined {
	return readStoredRef(now, storage)?.referrer;
}

export function clearRef(storage: RefStorage | undefined = browserStorage()): void {
	try {
		storage?.removeItem(REF_STORAGE_KEY);
		storage?.removeItem(PENDING_STORAGE_KEY);
	} catch {
		// Storage is blocked, so there is nothing stored to clear.
	}
}

export interface PendingRequest {
	wallet: Address;
	referrer: Address;
	/** Unix seconds written into the message the wallet was asked to sign. */
	issuedAt: number;
}

/** Remembers the message a wallet was asked to sign, so asking again asks for the same message. */
export function storePending(request: PendingRequest, storage: RefStorage | undefined = browserStorage()): void {
	try {
		storage?.setItem(PENDING_STORAGE_KEY, JSON.stringify(request));
	} catch {
		// Without storage the next request is a new message, which a wallet can still sign.
	}
}

/** The issue time of the unfinished request for this wallet and referrer, while it is still fresh. */
export function readPendingIssuedAt(
	wallet: Address,
	referrer: Address,
	nowSeconds: number,
	storage: RefStorage | undefined = browserStorage()
): number | undefined {
	try {
		const raw = storage?.getItem(PENDING_STORAGE_KEY);
		if (!raw) return undefined;
		const parsed: unknown = JSON.parse(raw);
		if (typeof parsed !== 'object' || parsed === null) return undefined;
		const pending = parsed as { wallet?: unknown; referrer?: unknown; issuedAt?: unknown };
		if (toReferrer(pending.wallet) !== wallet || toReferrer(pending.referrer) !== referrer) return undefined;
		const issuedAt = pending.issuedAt;
		if (typeof issuedAt !== 'number' || !Number.isInteger(issuedAt)) return undefined;
		return issuedAt <= nowSeconds && nowSeconds - issuedAt <= PENDING_MAX_AGE_SECONDS ? issuedAt : undefined;
	} catch {
		return undefined;
	}
}

export function clearPending(storage: RefStorage | undefined = browserStorage()): void {
	try {
		storage?.removeItem(PENDING_STORAGE_KEY);
	} catch {
		// Storage is blocked, so there is nothing stored to clear.
	}
}

/** The search string without its ref parameter, for removing the referrer from the address bar. */
export function searchWithoutRef(search: string): string {
	const params = new URLSearchParams(search);
	params.delete('ref');
	const rest = params.toString();
	return rest === '' ? '' : `?${rest}`;
}
