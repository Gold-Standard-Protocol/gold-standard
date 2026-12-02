import type { Hash } from 'viem';
import type { PlannedCall } from './planCalls';

/**
 * How a plan reaches the chain. `batch`: the wallet takes every call at once and carries them
 * out as one transaction, all or nothing (EIP-5792). `steps`: one transaction per call, each
 * sent once the one before it has confirmed.
 */
export type PlanMode = 'batch' | 'steps';

/**
 * Where a run stands.
 *  - `checking`: asking the chain whether the next call would be accepted (steps only).
 *  - `wallet`: the wallet holds a request.
 *  - `confirming`: sent, waiting for the block.
 *  - `proposed`: a Safe holds the batch; nothing is on-chain until its owners sign.
 *  - `done`: every call confirmed.
 *  - `failed`: stopped; `failure` says why, and `completed` what had already confirmed.
 */
export type PlanPhase = 'idle' | 'checking' | 'wallet' | 'confirming' | 'proposed' | 'done' | 'failed';

/**
 * Why a run stopped.
 *  - `check`: the chain would refuse the next call, so the wallet was never asked.
 *  - `wallet`: the wallet refused the request or could not send it.
 *  - `reverted`: the transaction was mined and failed.
 *  - `replaced`: the wallet cancelled the transaction or sent another in its place.
 */
export type PlanFailureKind = 'check' | 'wallet' | 'reverted' | 'replaced';

export interface PlanFailure {
	kind: PlanFailureKind;
	error: Error | null;
}

export interface PlanState {
	phase: PlanPhase;
	mode: PlanMode;
	/** The calls of this run, frozen at its start: a later quote never changes a run under way. */
	calls: readonly PlannedCall[];
	/** How many of `calls` have confirmed. In a batch it is none or all of them. */
	completed: number;
	/** The transactions mined so far, in order. A batch has one. */
	hashes: readonly Hash[];
	/** True while a wait cannot read the chain: the transaction was sent and may well be mined. */
	unread: boolean;
	failure?: PlanFailure;
}

export const IDLE_PLAN: PlanState = { phase: 'idle', mode: 'steps', calls: [], completed: 0, hashes: [], unread: false };

/** What a wait learned about a sent transaction. */
export type StepOutcome = 'success' | 'reverted' | 'replaced';

export interface BatchStatus {
	status: 'pending' | 'success' | 'failure';
	/** The transaction that carried the batch, once there is one. */
	hash?: Hash;
}

/** Everything a run touches outside itself, so the order of events can be tested without a wallet. */
export interface PlanDeps {
	/** Rejects with the refusal when the chain would not accept the call right now. */
	check(call: PlannedCall): Promise<void>;
	/** Asks the wallet to send one call; resolves with its hash. */
	send(call: PlannedCall): Promise<Hash>;
	/** Resolves once the transaction is mined. Rejects only when the chain could not be read. */
	wait(hash: Hash): Promise<StepOutcome>;
	/** Asks the wallet to send every call as one batch; resolves with the batch's id. */
	sendBatch(calls: readonly PlannedCall[]): Promise<string>;
	/** Rejects only when the wallet could not be asked. */
	batchStatus(id: string): Promise<BatchStatus>;
	/** True when the wallet is a Safe: a sent batch is a proposal its owners still have to sign. */
	proposes: boolean;
	/** Called after each confirmation, so the page re-reads what the transaction moved. */
	onConfirmed(): void;
	pause(ms: number): Promise<void>;
}

export interface PlanRun {
	deps: PlanDeps;
	/** Receives every state the run passes through. */
	emit(state: PlanState): void;
	/** False once the run has been abandoned (a reset, another account): it then stops quietly. */
	isCurrent(): boolean;
}

/** How long a wait rests before asking again after it failed to read the chain. */
export const UNREAD_RETRY_MS = 5_000;
/** How often a sent batch is asked about. */
export const BATCH_POLL_MS = 3_000;
/** A Safe's owners may take days; asking every few seconds for that long is pure cost. */
export const PROPOSAL_POLL_MS = 15_000;

const asError = (value: unknown): Error => (value instanceof Error ? value : new Error(String(value)));

/**
 * Sends a plan one transaction at a time, starting at `from`.
 *
 * Each call is checked against the chain before the wallet is asked, so a call that would
 * revert costs nothing and says why. A call is sent only after the one before it has
 * confirmed, because each depends on what the last one changed: the purchase needs the
 * approval, the deposit needs the GSUSD the purchase bought.
 *
 * A wait that cannot read the chain is repeated for as long as the run lives and never
 * reported as a failure. Giving up there and letting the user resume would send the same
 * call again, and for the purchase that means buying twice.
 */
export async function runSteps(calls: readonly PlannedCall[], from: number, initial: readonly Hash[], run: PlanRun): Promise<void> {
	const { deps, emit, isCurrent } = run;
	let state: PlanState = { phase: 'checking', mode: 'steps', calls, completed: from, hashes: initial, unread: false };
	const set = (next: Partial<PlanState>): boolean => {
		if (!isCurrent()) return false;
		state = { ...state, failure: undefined, ...next };
		emit(state);
		return true;
	};

	for (let index = from; index < calls.length; index += 1) {
		const call = calls[index];
		if (!set({ phase: 'checking', unread: false })) return;
		try {
			await deps.check(call);
		} catch (error) {
			set({ phase: 'failed', failure: { kind: 'check', error: asError(error) } });
			return;
		}
		if (!set({ phase: 'wallet' })) return;
		let hash: Hash;
		try {
			hash = await deps.send(call);
		} catch (error) {
			set({ phase: 'failed', failure: { kind: 'wallet', error: asError(error) } });
			return;
		}
		if (!set({ phase: 'confirming', hashes: [...state.hashes, hash] })) return;
		let outcome: StepOutcome | undefined;
		while (outcome === undefined) {
			try {
				outcome = await deps.wait(hash);
			} catch {
				if (!set({ unread: true })) return;
				await deps.pause(UNREAD_RETRY_MS);
				if (!isCurrent()) return;
			}
		}
		if (outcome !== 'success') {
			set({ phase: 'failed', unread: false, failure: { kind: outcome, error: null } });
			return;
		}
		if (!set({ completed: index + 1, unread: false })) return;
		deps.onConfirmed();
	}
	set({ phase: 'done' });
}

/**
 * Sends a plan as one batch. The wallet carries out every call or none of them, so nothing
 * is half done whatever happens: a refusal or a failed batch leaves the wallet as it was,
 * less the fee of a failed transaction.
 */
export async function runBatch(calls: readonly PlannedCall[], run: PlanRun): Promise<void> {
	const { deps, emit, isCurrent } = run;
	let state: PlanState = { phase: 'wallet', mode: 'batch', calls, completed: 0, hashes: [], unread: false };
	const set = (next: Partial<PlanState>): boolean => {
		if (!isCurrent()) return false;
		state = { ...state, failure: undefined, ...next };
		emit(state);
		return true;
	};

	if (!set({})) return;
	let id: string;
	try {
		id = await deps.sendBatch(calls);
	} catch (error) {
		set({ phase: 'failed', failure: { kind: 'wallet', error: asError(error) } });
		return;
	}
	const waiting: PlanPhase = deps.proposes ? 'proposed' : 'confirming';
	if (!set({ phase: waiting })) return;
	const interval = deps.proposes ? PROPOSAL_POLL_MS : BATCH_POLL_MS;
	for (;;) {
		let status: BatchStatus | undefined;
		try {
			status = await deps.batchStatus(id);
		} catch {
			if (!set({ unread: true })) return;
		}
		if (status && status.status !== 'pending') {
			const hashes = status.hash ? [status.hash] : [];
			if (status.status === 'failure') {
				set({ phase: 'failed', unread: false, hashes, failure: { kind: 'reverted', error: null } });
				return;
			}
			if (!set({ phase: 'done', unread: false, hashes, completed: calls.length })) return;
			deps.onConfirmed();
			return;
		}
		if (status && state.unread && !set({ unread: false })) return;
		await deps.pause(interval);
		if (!isCurrent()) return;
	}
}
