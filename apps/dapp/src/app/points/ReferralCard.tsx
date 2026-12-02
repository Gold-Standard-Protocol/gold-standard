import type { Address } from 'viem';
import type { PointsAccountResponse } from '@goldstandard/trpc';
import { POINTS_COPY } from '../content/points';
import type { BindPhase } from './bindPhase';
import { PointsCard, Sentence } from './PointsCard';
import { ReferralLink } from './ReferralLink';
import { ReferralStatus } from './ReferralStatus';
import type { QueryView } from './usePoints';

const COPY = POINTS_COPY.referral;

interface ReferralCardProps {
	address: Address | undefined;
	account: QueryView<PointsAccountResponse>;
	/** The referrer the visitor arrived with, if any. */
	storedReferrer: Address | undefined;
	/** The referrer of an earlier link that the stored one took the place of, if any. */
	replacedReferrer?: Address;
	phase: BindPhase;
	onConfirm: (referrer: Address) => void;
	onDismiss: () => void;
	/** The origin the link is built on; the page passes its own. */
	origin: string;
	/** The API's word that the program has ended: no link is offered and no referral can be confirmed. */
	ended?: boolean;
}

/** Why the wallet's referral cannot be read yet. */
function pendingReasonOf(account: QueryView<PointsAccountResponse>): string {
	const { data } = account;
	if (!data) return account.isError ? POINTS_COPY.states.unreachable : COPY.loading;
	if (data.status === 'disabled') return POINTS_COPY.states.off;
	return POINTS_COPY.states.unavailable;
}

/** The wallet's own link, how many wallets confirmed it, and the referral this wallet confirmed. */
export function ReferralCard({
	address,
	account,
	storedReferrer,
	replacedReferrer,
	phase,
	onConfirm,
	onDismiss,
	origin,
	ended = false,
}: ReferralCardProps) {
	const ok = account.data?.status === 'ok' ? account.data : undefined;
	const pendingReason = pendingReasonOf(account);
	return (
		<PointsCard title={COPY.title}>
			<section aria-labelledby="referral-link-label">
				<h3 id="referral-link-label" className="label-mono mb-2 text-xs text-primary">
					{COPY.linkLabel}
				</h3>
				{/* A link nobody can confirm any more is not offered; the sentence says why. */}
				{ended ? <Sentence>{COPY.linkEnded}</Sentence> : <ReferralLink address={address} origin={origin} />}
				{ok && (
					<p className="mt-3 text-pretty text-sm leading-relaxed text-muted-foreground" data-testid="referred-wallets">
						{COPY.referred(ok.referral.referredWallets)}
					</p>
				)}
			</section>

			<section aria-labelledby="referral-status-label" className="border-t border-border pt-5">
				<h3 id="referral-status-label" className="label-mono mb-2 text-xs text-primary">
					{COPY.statusLabel}
				</h3>
				<ReferralStatus
					address={address}
					account={ok}
					storedReferrer={storedReferrer}
					replacedReferrer={replacedReferrer}
					pendingReason={pendingReason}
					phase={phase}
					ended={ended}
					onConfirm={onConfirm}
					onDismiss={onDismiss}
				/>
			</section>
		</PointsCard>
	);
}
