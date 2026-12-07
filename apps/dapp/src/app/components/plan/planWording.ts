import { formatDeviationBps, PREMIUM_WARN_BPS, purchasePremiumBps } from '@goldstandard/hooks';
import type { PlanFailure, PlanMode, PlanState, PlanStep, PlannedCall } from '@goldstandard/hooks';
import { describeTxError, type TxErrorContext } from '../../lib/txError';

/** What a row of the step list says about its call. */
export type StepStatus = 'done' | 'checking' | 'wallet' | 'confirming' | 'failed' | 'waiting';

const STATUS_TEXT: Record<StepStatus, string> = {
	done: 'Confirmed',
	checking: 'Checking',
	wallet: 'Waiting for your wallet',
	confirming: 'Confirming',
	failed: 'Stopped here',
	waiting: 'To do',
};

export const stepStatusText = (status: StepStatus): string => STATUS_TEXT[status];

/**
 * Where call `index` stands in a run. In a batch every call shares one fate: all wait on
 * the wallet together, all confirm together. Pure and exported for tests.
 */
export function stepStatus(state: PlanState, index: number): StepStatus {
	if (state.phase === 'idle') return 'waiting';
	if (state.phase === 'done' || index < state.completed) return 'done';
	if (state.mode === 'batch') {
		if (state.phase === 'failed') return 'failed';
		return state.phase === 'wallet' ? 'wallet' : 'confirming';
	}
	if (index > state.completed) return 'waiting';
	if (state.phase === 'failed') return 'failed';
	if (state.phase === 'checking' || state.phase === 'wallet') return state.phase;
	return 'confirming';
}

/** One sentence on how the wallet will be asked, shown on the review before anything is sent. */
export function modeSentence(mode: PlanMode, count: number): string {
	if (count <= 1) return 'Your wallet will ask you to confirm once.';
	if (mode === 'batch') {
		return `Your wallet sends these ${count} steps as one transaction and asks you once. Either all of them happen or none do.`;
	}
	return `Your wallet will ask you ${count} times, once per step. Each step is sent as soon as the one before it confirms.`;
}

/** Which error wording a failed call takes: the action its step is. */
const STEP_ACTIONS: Partial<Record<PlanStep, TxErrorContext['action']>> = {
	buy: 'dex-swap',
	sell: 'dex-swap',
	deposit: 'deposit',
	mint: 'mint',
};

export interface FailureWording {
	/** The token the purchase is paid in: what a balance or allowance shortfall would be about. */
	paySymbol: string;
	/** The token in play at a step that moves another one: GSUSD at the sale of a loan taken in USDC. */
	stepSymbols?: Readonly<Partial<Record<PlanStep, string>>>;
}

/**
 * Why call `call` was refused, in the words the rest of the app uses for the same refusal.
 * Pure and exported for tests.
 */
export function describeCallError(error: unknown, call: PlannedCall | undefined, wording: FailureWording): string | undefined {
	if (!call) return describeTxError(error);
	return describeTxError(error, { action: STEP_ACTIONS[call.step], tokenSymbol: wording.stepSymbols?.[call.step] ?? wording.paySymbol });
}

/** Why a run stopped. A mined failure and a cancelled transaction carry no error to decode. */
export function describeFailure(failure: PlanFailure | undefined, call: PlannedCall | undefined, wording: FailureWording): string {
	if (!failure) return 'This step did not complete.';
	if (failure.kind === 'reverted') return 'The transaction was sent but failed on-chain, so this step did not happen.';
	if (failure.kind === 'replaced') {
		return 'Your wallet cancelled this transaction or sent another in its place, so this step did not happen.';
	}
	return describeCallError(failure.error, call, wording) ?? 'This step did not complete.';
}

/**
 * What a run in steps leaves behind when it stops part way: the plan's own sentence for the
 * last step that confirmed, when it has one, and otherwise only that the earlier steps stay
 * done. A plan whose steps each move something (a deposit, then a mint) names what moved and
 * what did not. Pure and exported for tests.
 */
export function stoppedAfterSentence(
	calls: readonly PlannedCall[],
	completed: number,
	stoppedAfter: Readonly<Partial<Record<PlanStep, string>>> | undefined
): string {
	const last = calls[completed - 1]?.step;
	const own = last === undefined ? undefined : stoppedAfter?.[last];
	if (own) return own;
	return `The ${completed === 1 ? 'step' : `${completed} steps`} before it confirmed and ${completed === 1 ? 'stays' : 'stay'} done.`;
}

/**
 * What to say when buying this GSUSD costs noticeably more than a dollar each, or undefined
 * when it does not or the cost is not known yet. Pure and exported for tests.
 */
export function premiumWarning(
	cost: bigint | undefined,
	payDecimals: number | undefined,
	gsusdOut: bigint | undefined,
	paySymbol: string,
	/** What the reader can do about it, which depends on whether the amount is theirs to choose. */
	advice = 'A smaller amount costs less per GSUSD.'
): string | undefined {
	if (cost === undefined || payDecimals === undefined || gsusdOut === undefined) return undefined;
	const premium = purchasePremiumBps(cost, payDecimals, gsusdOut);
	if (premium < PREMIUM_WARN_BPS) return undefined;
	return `At this size each GSUSD costs about ${formatDeviationBps(premium)} more than one ${paySymbol}: the purchase moves the market's price. ${advice}`;
}
