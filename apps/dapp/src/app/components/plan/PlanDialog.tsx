import { type FC, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { EXPLORER_BASE_URL, TARGET_CHAIN_ID } from '@goldstandard/constants';
import type { CallPlan, PlanCheck, PlanStep, PlannedCall } from '@goldstandard/hooks';
import {
	Button,
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	Spinner,
} from '@goldstandard/ui';
import { captureFocus, focusReturnTarget, type ReturnFocus } from '../Dialog';
import { formatEnteredAmount } from '../../lib/format';
import {
	describeCallError,
	describeFailure,
	modeSentence,
	stepStatus,
	stepStatusText,
	stoppedAfterSentence,
	type FailureWording,
	type StepStatus,
} from './planWording';

/** One line of the review under the headline: what it costs, the most it may cost. */
export interface PlanLine {
	label: string;
	value: string;
}

/** What the dialog says about a plan before it is confirmed. Frozen when the run starts, so a later quote never rewrites a run under way. */
export interface PlanSummary {
	/** "deposit", "close": the noun of "Review deposit" and "Confirm deposit". */
	noun: string;
	/** The small label over the headline figure: "Depositing", and "Deposited" once it is done. */
	verb: string;
	doneVerb: string;
	/** Shown on the review when the figures deserve a second look: a purchase well above a dollar per GSUSD. */
	warning?: string;
	/** The headline figure as exact decimal text, and its unit. */
	amount: string;
	unit: string;
	lines: readonly PlanLine[];
	/** A standing sentence under the lines: where a leftover stays, what a margin is for. */
	note?: string;
	/** The sentence each step is listed as. */
	stepLabels: Readonly<Partial<Record<PlanStep, string>>>;
	/** Said once every step has confirmed. */
	done: string;
	/**
	 * Said when a run in steps stops after the step it is keyed by has confirmed: what that
	 * leaves done and what did not happen. Without one the dialog says only that the earlier
	 * steps stay done.
	 */
	stoppedAfter?: Readonly<Partial<Record<PlanStep, string>>>;
}

interface PlanDialogProps {
	/** The plan as it stands now; the review lists it and Confirm sends it. Empty while it cannot be built. */
	calls: readonly PlannedCall[];
	summary: PlanSummary;
	plan: CallPlan;
	check: PlanCheck;
	wording: FailureWording;
	/** Called when the user closes a finished run or a proposal: the moment to clear the form. */
	onClosed?: () => void;
	/** The trigger. `open` opens the review; `blocked` is why the plan cannot be sent, when the chain already says so. */
	children(props: { open(): void; blocked: string | undefined }): ReactNode;
}

interface Snapshot {
	calls: readonly PlannedCall[];
	summary: PlanSummary;
}

const STATUS_CLASS: Record<StepStatus, string> = {
	done: 'text-foreground',
	checking: 'text-foreground',
	wallet: 'text-foreground',
	confirming: 'text-foreground',
	failed: 'text-destructive',
	waiting: 'text-muted-foreground',
};

const isBusy = (status: StepStatus) => status === 'checking' || status === 'wallet' || status === 'confirming';

/**
 * The review, the progress and the outcome of a plan of several contract calls, in one dialog.
 *
 * It stays open from the review to the end: the list of steps the user agreed to is the same
 * list that then shows which have confirmed, so nothing has to be remembered from one
 * screen to the next while a wallet asks several times.
 */
export const PlanDialog: FC<PlanDialogProps> = ({ calls, summary, plan, check, wording, onClosed, children }) => {
	const [open, setOpen] = useState(false);
	const [snapshot, setSnapshot] = useState<Snapshot>();
	const headingId = useId();
	const { state } = plan;
	const idle = state.phase === 'idle';
	// Before a run the page's own plan is shown; from the click on, the one that was sent.
	const shown: Snapshot = !idle && snapshot ? snapshot : { calls, summary };
	const total = shown.calls.length;
	const failedCall = state.phase === 'failed' ? state.calls[state.mode === 'batch' ? 0 : state.completed] : undefined;

	// The chain's own verdict on the whole plan, when the node could give one.
	const blocked =
		check.status === 'fails' ? describeCallError(check.error, calls[check.index], wording) ?? 'This plan would fail.' : undefined;
	const ready = calls.length > 0 && check.status !== 'fails' && check.status !== 'checking';

	// A synchronous lock: two clicks inside one frame would both see an idle plan.
	const starting = useRef(false);
	useEffect(() => {
		if (idle) starting.current = false;
	}, [idle]);
	const confirm = () => {
		if (starting.current || !ready) return;
		starting.current = true;
		setSnapshot({ calls, summary });
		plan.start(calls);
	};

	// While the wallet holds a request the dialog stays: a prompt answered after the dialog had
	// gone would send the next step with nothing on screen saying so.
	const dismissable = state.phase !== 'wallet' && state.phase !== 'checking';
	// The trigger is whatever the host renders, so Radix has no trigger of its own to return
	// focus to. The control that opened the review is remembered instead; by the time a
	// finished plan closes it may be disabled or gone, and focus then falls back to the
	// amount field, as it does for every other receipt.
	const returnFocus = useRef<ReturnFocus | null>(null);
	const handleOpenChange = (next: boolean) => {
		if (next) {
			returnFocus.current = captureFocus();
			setOpen(true);
			return;
		}
		if (!dismissable) return;
		setOpen(false);
		// A proposal clears the form too: the plan is with the Safe now.
		if (state.phase === 'done' || state.phase === 'proposed') onClosed?.();
		plan.reset();
		setSnapshot(undefined);
	};

	const title = (() => {
		switch (state.phase) {
			case 'idle':
				return `Review ${shown.summary.noun}`;
			case 'done':
				return 'Confirmed';
			case 'proposed':
				return 'Proposed to your Safe';
			case 'failed':
				return state.mode === 'batch' || total <= 1 ? 'Not carried out' : `Stopped at step ${state.completed + 1} of ${total}`;
			default:
				return state.mode === 'batch' || total <= 1 ? 'Waiting for confirmation' : `Step ${state.completed + 1} of ${total}`;
		}
	})();

	const description = (() => {
		switch (state.phase) {
			case 'idle':
				return 'Check these figures and the steps below, then confirm.';
			case 'done':
				return `${shown.summary.done} The figures on this page refresh over the next few seconds.`;
			case 'proposed':
				return 'Nothing has changed on-chain yet. Every step executes together once the owners have signed.';
			case 'failed': {
				const reason = describeFailure(state.failure, failedCall, wording);
				if (state.mode === 'batch') {
					return plan.canSendInSteps && total > 1
						? `${reason} None of the steps happened. Your wallet can also be asked once per step instead.`
						: `${reason} None of the steps happened.`;
				}
				return state.completed > 0
					? `${reason} ${stoppedAfterSentence(shown.calls, state.completed, shown.summary.stoppedAfter)}`
					: reason;
			}
			case 'checking':
				return 'Checking that the chain will accept this step.';
			case 'wallet':
				return 'Confirm in your wallet. Reject there to stop.';
			default:
				return state.unread
					? 'Chain read failed, retrying. The transaction was sent and may still succeed.'
					: 'Sent. Waiting for it to be included in a block.';
		}
	})();

	const running = state.phase === 'checking' || state.phase === 'wallet' || state.phase === 'confirming';
	const explorer = EXPLORER_BASE_URL[TARGET_CHAIN_ID];
	// In steps each call has its own transaction; a batch has one for all of them.
	const hashFor = (index: number) => (state.mode === 'batch' ? undefined : state.hashes[index]);
	const batchHash = state.mode === 'batch' ? state.hashes[0] : undefined;

	return (
		<Dialog open={open} onOpenChange={handleOpenChange}>
			{children({ open: () => handleOpenChange(true), blocked })}
			{/* A plan lists up to five steps under its figures: on a short screen the dialog scrolls inside itself. */}
			<DialogContent
				className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
				onCloseAutoFocus={(event) => {
					event.preventDefault();
					const record = returnFocus.current;
					returnFocus.current = null;
					focusReturnTarget(record);
				}}
			>
				<DialogHeader>
					{/* One node for every state: a live region that is replaced rather than updated is not announced. */}
					<div role="status" aria-live="polite" aria-atomic="true" aria-labelledby={headingId} className="space-y-1.5">
						<div className={running ? 'flex items-center gap-2.5' : undefined}>
							{running && <Spinner className="h-[1.125rem] w-[1.125rem]" />}
							<DialogTitle>
								<span id={headingId}>{title}</span>
							</DialogTitle>
						</div>
						<DialogDescription>{description}</DialogDescription>
					</div>
				</DialogHeader>

				<div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-muted/40 px-3 py-6">
					<span className="label-mono text-xs text-primary">
						{state.phase === 'done' ? shown.summary.doneVerb : shown.summary.verb}
					</span>
					<span className="nums text-center font-serif text-4xl font-semibold text-foreground">
						{formatEnteredAmount(shown.summary.amount)}{' '}
						<span className="text-2xl text-muted-foreground">{shown.summary.unit}</span>
					</span>
				</div>

				{shown.summary.lines.length > 0 && (
					<dl className="space-y-1.5 text-sm">
						{shown.summary.lines.map((line) => (
							<div key={line.label} className="flex items-baseline justify-between gap-4">
								<dt className="text-muted-foreground">{line.label}</dt>
								<dd className="nums text-right font-medium text-foreground">{line.value}</dd>
							</div>
						))}
					</dl>
				)}

				<div>
					<h3 className="label-mono mb-2.5 text-xs text-muted-foreground">Steps</h3>
					<ol className="space-y-2.5">
						{shown.calls.map((call, index) => {
							const status = stepStatus(state, index);
							const hash = hashFor(index);
							return (
								<li key={`${call.step}-${index}`} className="flex gap-3">
									<span className="nums w-5 shrink-0 font-serif text-base font-semibold leading-snug text-primary" aria-hidden>
										{index + 1}
									</span>
									<div className="min-w-0 flex-1">
										<p className="text-sm leading-snug text-foreground">{shown.summary.stepLabels[call.step] ?? call.functionName}</p>
										{!idle && (
											<p className={`mt-0.5 flex items-center gap-1.5 text-xs ${STATUS_CLASS[status]}`}>
												{isBusy(status) && <Spinner className="h-3 w-3" />}
												<span>{stepStatusText(status)}</span>
												{hash && (
													<a
														className="font-medium text-primary underline underline-offset-4"
														href={`${explorer}/tx/${hash}`}
														target="_blank"
														rel="noreferrer noopener"
													>
														View on Etherscan
														<span className="sr-only"> (step {index + 1}, opens in a new tab)</span>
													</a>
												)}
											</p>
										)}
									</div>
								</li>
							);
						})}
					</ol>
				</div>

				{idle && (
					<p className="text-xs leading-relaxed text-muted-foreground">
						{modeSentence(plan.mode, total)}
						{shown.summary.note ? ` ${shown.summary.note}` : ''}
					</p>
				)}

				{idle && shown.summary.warning && (
					<p className="rounded-lg border border-warning/20 bg-warning-soft px-3 py-2 text-xs leading-relaxed text-warning">
						{shown.summary.warning}
					</p>
				)}

				{idle && blocked && (
					<p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm leading-relaxed text-destructive">
						{blocked}
					</p>
				)}

				{batchHash && state.phase !== 'proposed' && (
					<a
						className="inline-flex items-center gap-1.5 text-sm font-medium text-primary underline underline-offset-4"
						href={`${explorer}/tx/${batchHash}`}
						target="_blank"
						rel="noreferrer noopener"
					>
						View on Etherscan
						<span className="nums text-xs text-muted-foreground">
							{batchHash.slice(0, 10)}…{batchHash.slice(-6)}
						</span>
					</a>
				)}

				{state.phase === 'confirming' && state.mode === 'steps' && state.completed + 1 < total && (
					<p className="text-xs leading-relaxed text-muted-foreground">
						Keep this open: the next step is sent when this one confirms. Closing now stops after this step.
					</p>
				)}

				<DialogFooter className="gap-2 sm:space-x-0">
					{idle && (
						<Button
							size="lg"
							fullWidth
							disabled={!ready}
							aria-busy={check.status === 'checking'}
							onClick={confirm}
						>
							{check.status === 'checking' ? 'Checking' : `Confirm ${shown.summary.noun}`}
						</Button>
					)}
					{state.phase === 'failed' && state.mode === 'steps' && (
						<Button size="lg" fullWidth onClick={plan.resume}>
							{total <= 1 ? 'Try again' : `Try step ${state.completed + 1} again`}
						</Button>
					)}
					{plan.canSendInSteps && total > 1 && (
						<Button size="lg" fullWidth onClick={plan.sendInSteps}>
							Send one step at a time
						</Button>
					)}
					{(state.phase === 'done' || state.phase === 'proposed' || state.phase === 'failed') && (
						<Button
							size="lg"
							fullWidth
							variant={state.phase === 'failed' && (state.mode === 'steps' || (plan.canSendInSteps && total > 1)) ? 'outline' : 'default'}
							onClick={() => handleOpenChange(false)}
						>
							Close
						</Button>
					)}
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
};
