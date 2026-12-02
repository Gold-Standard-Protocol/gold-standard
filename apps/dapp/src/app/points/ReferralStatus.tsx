import { useEffect, useRef } from 'react';
import type { Address } from 'viem';
import { Button } from '@goldstandard/ui';
import type { PointsAccountResponse } from '@goldstandard/trpc';
import { POINTS_COPY } from '../content/points';
import { shortAddress } from '../lib/format';
import { describePhase, isBusy, isSettled, type BindMessage, type BindPhase } from './bindPhase';
import { formatUtc } from './formatPoints';
import { Sentence } from './PointsCard';

const COPY = POINTS_COPY.referral;

type OkAccount = Extract<PointsAccountResponse, { status: 'ok' }>;

const OUTCOME_TONE: Readonly<Record<BindMessage['tone'], string>> = {
	success: 'text-pretty text-sm font-medium leading-relaxed text-success',
	progress: 'text-pretty text-sm leading-relaxed text-muted-foreground',
	problem: 'text-pretty text-sm leading-relaxed text-destructive',
};

interface ReferralStatusProps {
	address: Address | undefined;
	/** The wallet's account once the API answered `ok`; undefined while it is loading or not available. */
	account: OkAccount | undefined;
	/** The referrer the visitor arrived with, if any. */
	storedReferrer: Address | undefined;
	/** The referrer of an earlier link that the stored one took the place of, if any. */
	replacedReferrer?: Address;
	/** Why the account is not readable yet, said when there is no other state to show. */
	pendingReason?: string;
	phase: BindPhase;
	/** The API's word that the program has ended: the prompt gives way to a sentence. */
	ended?: boolean;
	onConfirm: (referrer: Address) => void;
	onDismiss: () => void;
}

const sameAddress = (a: string | null | undefined, b: string | null | undefined): boolean =>
	typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase();

function Dismiss({ onDismiss, disabled }: { onDismiss: () => void; disabled?: boolean }) {
	return (
		<Button variant="outline" onClick={onDismiss} disabled={disabled}>
			{COPY.dismiss}
		</Button>
	);
}

interface PromptProps {
	referrer: Address;
	replaced: Address | undefined;
	phase: BindPhase;
	onConfirm: (referrer: Address) => void;
	onDismiss: () => void;
}

/**
 * The one-time prompt. The binding is permanent, so the referrer is shown in full, as the
 * wallet's own signing dialog shows it, and not shortened: two addresses can share their
 * first and last characters.
 */
function Prompt({ referrer, replaced, phase, onConfirm, onDismiss }: PromptProps) {
	const busy = isBusy(phase);
	return (
		<div className="rounded-lg border border-border bg-muted/40 p-4">
			<p className="text-pretty text-sm leading-relaxed text-foreground">{COPY.arrivedFrom}</p>
			<p className="nums mt-1 break-all text-sm font-medium text-foreground" data-testid="referral-prompt-referrer">
				{referrer}
			</p>
			{replaced && <p className="mt-3 text-pretty text-sm leading-relaxed text-foreground">{COPY.replaced(shortAddress(replaced))}</p>}
			<p className="mt-3 text-pretty text-sm leading-relaxed text-muted-foreground">
				{COPY.permanent} {COPY.noGas}
			</p>
			<div className="mt-4 flex flex-col gap-2 min-[420px]:flex-row">
				<Button onClick={() => onConfirm(referrer)} disabled={busy} loading={busy}>
					{COPY.sign}
				</Button>
				<Dismiss onDismiss={onDismiss} disabled={busy} />
			</div>
		</div>
	);
}

/** What stands between the visitor and a prompt, in words, or undefined when the prompt can show. */
function blocker(props: ReferralStatusProps): 'ended' | 'connect' | 'waiting' | 'own' | 'bound' | undefined {
	const { address, account, storedReferrer, ended } = props;
	// A wallet that confirmed a referral while the program ran keeps its own sentence below.
	if (ended) {
		if (account && account.referral.referrer !== null) return 'bound';
		// The visitor's own link could never be confirmed, so the end is not the reason given.
		return address && sameAddress(storedReferrer, address) ? 'own' : 'ended';
	}
	if (!address) return 'connect';
	if (sameAddress(storedReferrer, address)) return 'own';
	if (!account) return 'waiting';
	return account.referral.referrer === null ? undefined : 'bound';
}

function Arrival(props: ReferralStatusProps & { referrer: Address }) {
	const { referrer, replacedReferrer, phase, onConfirm, onDismiss } = props;
	const short = shortAddress(referrer);
	switch (blocker(props)) {
		case 'ended':
			return (
				<div className="space-y-3">
					<Sentence>
						{COPY.arrivedEndedFrom} <span className="whitespace-nowrap">{short}</span>. {COPY.arrivedEndedReason}
					</Sentence>
					<Dismiss onDismiss={onDismiss} />
				</div>
			);
		case 'connect':
			return (
				<Sentence>
					{COPY.arrived(short)} {COPY.arrivedConnect}
				</Sentence>
			);
		case 'own':
			return (
				<div className="space-y-3">
					<Sentence>{COPY.ownLink}</Sentence>
					<Dismiss onDismiss={onDismiss} />
				</div>
			);
		case 'waiting':
			return (
				<Sentence>
					{COPY.arrived(short)} {COPY.arrivedWaiting}
				</Sentence>
			);
		case 'bound':
			return null;
		default:
			return <Prompt referrer={referrer} replaced={replacedReferrer} phase={phase} onConfirm={onConfirm} onDismiss={onDismiss} />;
	}
}

/** The binding the API holds for the wallet, said in a sentence. */
function Binding({ account, superseded, onDismiss }: { account: OkAccount; superseded: boolean; onDismiss: () => void }) {
	const { referrer, boundAt } = account.referral;
	if (referrer === null) return null;
	const short = shortAddress(referrer);
	// The visitor arrived with another link after this wallet had confirmed one.
	if (superseded) {
		return (
			<div className="space-y-3">
				<Sentence>{COPY.alreadyBound(short)}</Sentence>
				<Dismiss onDismiss={onDismiss} />
			</div>
		);
	}
	return <Sentence>{boundAt === null ? COPY.confirmedNoDate(short) : COPY.confirmed(short, formatUtc(boundAt))}</Sentence>;
}

/**
 * The referral a wallet has confirmed, or the one-time prompt to confirm the link the visitor
 * arrived with. Progress and success are announced politely, a refusal or failure as an alert.
 */
export function ReferralStatus(props: ReferralStatusProps) {
	const { address, account, storedReferrer, pendingReason, phase, ended, onDismiss } = props;
	const message = describePhase(phase);
	const bound = account !== undefined && account.referral.referrer !== null;
	const superseded = bound && storedReferrer !== undefined && !sameAddress(storedReferrer, account.referral.referrer);
	const settled = isSettled(phase);
	const quiet = storedReferrer === undefined && !settled;

	// The prompt leaves the page once the wallet has a binding, whether this request made it or
	// the API already held one; focus goes to the outcome instead of falling back to the top of
	// the document. The focused element is the one that carries the sentence in both cases:
	// focus on an empty box showed no ring and announced nothing.
	const inOutcome = message !== undefined && (message.tone !== 'problem' || settled);
	const outcome = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (settled) outcome.current?.focus();
	}, [settled]);

	return (
		<div className="space-y-3">
			{storedReferrer && <Arrival {...props} referrer={storedReferrer} />}
			{/* While this visit's own outcome is on screen, it is the one statement of the binding. */}
			{bound && !settled && <Binding account={account} superseded={superseded} onDismiss={onDismiss} />}
			{quiet && !address && <Sentence>{COPY.statusConnect}</Sentence>}
			{quiet && address && !account && pendingReason && <Sentence>{pendingReason}</Sentence>}
			{quiet && address && account && !bound && <Sentence>{ended ? COPY.noneEnded : COPY.none}</Sentence>}

			<div ref={outcome} tabIndex={-1} role="status" aria-live="polite" className="rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
				{message && inOutcome && <p className={OUTCOME_TONE[message.tone]}>{message.text}</p>}
			</div>
			{message && !inOutcome && (
				<p role="alert" className={OUTCOME_TONE.problem}>
					{message.text}
				</p>
			)}
		</div>
	);
}
