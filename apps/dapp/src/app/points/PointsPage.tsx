import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { Address } from 'viem';
import { useConnection } from 'wagmi';
import { SectionHeader } from '../components/marketing/Section';
import { Reveal } from '../components/Reveal';
import { POINTS_COPY } from '../content/points';
import { ledgerRecordUrl } from '../lib/deployment';
import { formatLocal, formatUtc } from './formatPoints';
import { LeaderboardTable } from './LeaderboardTable';
import { PointsSummaryCard, type EarningView } from './PointsSummaryCard';
import { RecordCard } from './RecordCard';
import { clearRef, parseRef, readStoredRef, searchWithoutRef, storeRef, type StoredRef } from './refCapture';
import { ReferralCard } from './ReferralCard';
import { ScheduleCard } from './ScheduleCard';
import { hasStarted, isAccruing, seasonOf, type SeasonView } from './schedule';
import { useBindReferral } from './useBindReferral';
import { useAccountPoints, useLeaderboard, useRecordStatus } from './usePoints';

/** What the page knows before its first effect: the link in the address bar, else what the browser remembers. */
function initialRef(search: string): StoredRef | undefined {
	const remembered = readStoredRef(Date.now());
	const fromLink = parseRef(search);
	if (!fromLink) return remembered;
	return remembered && remembered.referrer === fromLink ? remembered : { referrer: fromLink };
}

/**
 * The referrer the visitor arrived with: taken from ?ref= once, remembered in this browser
 * and removed from the address bar. An invalid value is ignored. The newest link wins, and
 * `replaced` names the earlier referrer it took the place of. Where storage is blocked the
 * referrer still lasts for this visit, held in state.
 */
function useStoredReferrer(): { referrer: Address | undefined; replaced: Address | undefined; forget: () => void } {
	const location = useLocation();
	const navigate = useNavigate();
	const [stored, setStored] = useState<StoredRef | undefined>(() => initialRef(location.search));

	useEffect(() => {
		if (!new URLSearchParams(location.search).has('ref')) return;
		const fromLink = parseRef(location.search);
		if (fromLink) setStored(storeRef(fromLink, Date.now()));
		navigate({ pathname: location.pathname, search: searchWithoutRef(location.search), hash: location.hash }, { replace: true });
	}, [location.hash, location.pathname, location.search, navigate]);

	const forget = useCallback(() => {
		clearRef();
		setStored(undefined);
	}, []);

	return { referrer: stored?.referrer, replaced: stored?.replaced, forget };
}

/** The wallet's connected address, once the connection is settled. */
function useWalletAddress(): Address | undefined {
	const connection = useConnection();
	return connection.isConnected ? connection.address : undefined;
}

/** When the program ends, or that it has: the visitor's own date and time, with UTC beside it. */
function seasonSentence(season: SeasonView): string {
	const { local, utc } = formatLocal(season.endTimestamp);
	return season.ended ? POINTS_COPY.states.programEnded(local, utc) : POINTS_COPY.states.programEnds(local, utc);
}

/**
 * The points page, in the order a liquidity provider reads it: the wallet's own points and
 * what it earns per day, the rates, the leaderboard, referrals, and last the published record
 * every point is computed from. The notice of what points are is part of the page itself and
 * is always shown.
 */
export default function PointsPage() {
	const address = useWalletAddress();
	const leaderboard = useLeaderboard();
	const account = useAccountPoints(address);
	const record = useRecordStatus();
	const { referrer, replaced, forget } = useStoredReferrer();
	const { phase, confirm, reset } = useBindReferral(address, forget);

	const dismiss = useCallback(() => {
		forget();
		reset();
	}, [forget, reset]);

	// The stored link names the referrer this wallet already confirmed: nothing is left to do with it.
	const boundTo = account.data?.status === 'ok' ? account.data.referral.referrer : null;
	useEffect(() => {
		if (referrer && boundTo && referrer.toLowerCase() === boundTo.toLowerCase()) forget();
	}, [boundTo, forget, referrer]);

	const nowSeconds = Math.floor(Date.now() / 1000);
	const program = leaderboard.data && leaderboard.data.status !== 'disabled' ? leaderboard.data.program : undefined;
	const startsOn = program && !hasStarted(program, nowSeconds) ? POINTS_COPY.states.startsOn(formatUtc(program.startTimestamp)) : undefined;
	// Whether the program has ended is the API's word; the page compares no clock for it.
	const season = seasonOf(leaderboard.data);
	const ended = season?.ended === true;
	// Liquidity is a source only while the API sends its rate; until then the page says nothing about it.
	const liquidity = typeof program?.liquidityPointsPerDollarDay === 'string';
	// The daily figure is shown only while points accrue: not before the start and not after the end.
	const earning: EarningView =
		program && isAccruing(leaderboard.data, nowSeconds)
			? { kind: 'known', program }
			: !leaderboard.data && !leaderboard.isError
				? { kind: 'loading' }
				: { kind: 'none' };

	// Decided once per visit: the card must not jump down the page when the link is confirmed or dismissed.
	const [arrivedWithLink] = useState(referrer !== undefined);
	const referral = (
		<ReferralCard
			address={address}
			account={account}
			storedReferrer={referrer}
			replacedReferrer={replaced}
			phase={phase}
			onConfirm={(target) => void confirm(target)}
			onDismiss={dismiss}
			origin={window.location.origin}
			ended={ended}
		/>
	);

	return (
		<div className="mx-auto w-full max-w-2xl animate-rise">
			<div className="mb-6">
				<SectionHeader title={POINTS_COPY.title} lead={liquidity ? POINTS_COPY.leadWithLiquidity : POINTS_COPY.lead} as="h1" variant="stack" align="left" />
			</div>

			<section
				aria-labelledby="points-notice-title"
				className="mb-6 rounded-lg border border-border bg-muted/40 px-4 py-3"
				data-testid="points-notice"
			>
				<h2 id="points-notice-title" className="label-mono text-xs text-muted-foreground">
					{POINTS_COPY.noticeTitle}
				</h2>
				<p className="mt-1.5 text-pretty text-sm font-medium leading-relaxed text-foreground">{ended ? POINTS_COPY.noticeEnded : POINTS_COPY.notice}</p>
			</section>

			{season && (
				<p className="mb-6 text-pretty text-sm leading-relaxed text-foreground" data-testid="points-program-end">
					{seasonSentence(season)}
				</p>
			)}

			<Reveal className="mb-6">
				<PointsSummaryCard address={address} account={account} startsOn={startsOn} ended={ended} liquidity={liquidity} earning={earning} />
			</Reveal>

			{/* A visitor who arrived with a referral link finds the prompt here, not below a long table. */}
			{arrivedWithLink && <Reveal className="mb-6">{referral}</Reveal>}

			<Reveal className="mb-6">
				<ScheduleCard leaderboard={leaderboard} nowSeconds={nowSeconds} />
			</Reveal>

			<Reveal className="mb-6">
				<LeaderboardTable leaderboard={leaderboard} address={address} />
			</Reveal>

			{!arrivedWithLink && <Reveal className="mb-6">{referral}</Reveal>}

			<Reveal>
				<RecordCard status={record} downloadUrl={ledgerRecordUrl(import.meta.env)} />
			</Reveal>
		</div>
	);
}
