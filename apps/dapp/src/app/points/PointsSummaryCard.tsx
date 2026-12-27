import type { Address } from 'viem';
import type { PointsAccountResponse, PointsProgram } from '@goldstandard/trpc';
import { ConnectButton } from '../components/ConnectButton';
import { POINTS_COPY } from '../content/points';
import { formatTokenAmount } from '../lib/format';
import { pointsPerDay } from './earning';
import { formatPoints, formatUtc, isZeroPoints, parseWei } from './formatPoints';
import { LoadingBars, PointsCard, Sentence } from './PointsCard';
import type { QueryView } from './usePoints';

const COPY = POINTS_COPY.summary;

type OkAccount = Extract<PointsAccountResponse, { status: 'ok' }>;

/**
 * What the card needs to say what the wallet earns per day: the rates of the program, or why
 * there is no daily figure. `none` covers the times nothing accrues: before
 * the start, after the end and while the program is off.
 */
export type EarningView =
	| { kind: 'known'; program: PointsProgram }
	| { kind: 'loading' }
	| { kind: 'none' };

const NO_EARNING: EarningView = { kind: 'none' };

interface PointsSummaryCardProps {
	address: Address | undefined;
	account: QueryView<PointsAccountResponse>;
	/** Set while the program has not started: the sentence that says when it does. */
	startsOn?: string;
	/** The API's word that the program has ended. */
	ended?: boolean;
	/** True while the API scores liquidity as a third source; nothing about it is shown otherwise. */
	liquidity?: boolean;
	/** True while the API scores USDC waiting below the price as a source of its own. */
	waiting?: boolean;
	/** The rates of the program, for the daily figure. */
	earning?: EarningView;
}

/** What the wallet earns per day now, or the sentence that says why there is no figure. */
function Earning({ account, earning }: { account: OkAccount; earning: EarningView }) {
	if (earning.kind === 'none') return null;
	if (earning.kind === 'loading') {
		return <LoadingBars label={COPY.earningLoading} bars={['h-9 w-40']} />;
	}
	const perDay = pointsPerDay({
		balances: account.balances,
		program: earning.program,
		referred: account.referral.referrer !== null,
	});
	if (perDay === undefined) return <Sentence>{COPY.earningUnread}</Sentence>;
	if (isZeroPoints(perDay)) return <Sentence>{COPY.earningNothing}</Sentence>;
	return (
		<div>
			<p className="label-mono text-xs text-muted-foreground" id="points-earning-label">
				{COPY.earning}
			</p>
			<p className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1" aria-labelledby="points-earning-label" data-testid="points-earning">
				<span className="nums break-all font-serif text-2xl font-semibold leading-none text-primary sm:text-3xl">{formatPoints(perDay)}</span>
				<span className="text-sm font-medium text-muted-foreground">{COPY.perDay}</span>
			</p>
			<p className="mt-2 text-pretty text-xs leading-relaxed text-muted-foreground">{COPY.earningBasis}</p>
		</div>
	);
}

function Row({ label, value }: { label: string; value: string }) {
	return (
		<div className="flex items-baseline justify-between gap-4 py-2.5">
			<dt className="text-sm text-muted-foreground">{label}</dt>
			<dd className="nums text-sm font-medium text-foreground">{formatPoints(value)}</dd>
		</div>
	);
}

function Balance({ label, wei, unit = 'GSUSD', wide = false }: { label: string; wei: string; unit?: string; wide?: boolean }) {
	const amount = parseWei(wei);
	return (
		<div className={`rounded-lg border border-border bg-muted/40 px-4 py-3${wide ? ' min-[420px]:col-span-2' : ''}`}>
			<dt className="label-mono text-xs text-muted-foreground">{label}</dt>
			<dd className="mt-1.5 flex flex-wrap items-baseline gap-x-1.5">
				{amount === undefined ? (
					<span className="text-sm text-muted-foreground">{COPY.unreadBalance}</span>
				) : (
					<>
						<span className="nums font-serif text-xl font-semibold leading-none text-foreground">
							{formatTokenAmount(amount, 18, 2)}
						</span>
						<span className="text-xs font-medium text-muted-foreground">{unit}</span>
					</>
				)}
			</dd>
		</div>
	);
}

function Figures({ account, startsOn, ended, liquidity, waiting, earning }: { account: OkAccount; startsOn?: string; ended: boolean; liquidity: boolean; waiting: boolean; earning: EarningView }) {
	const none = ended ? COPY.noneEnded : liquidity ? COPY.noneWithLiquidity : COPY.none;
	const { points, balances } = account;
	// Final only once the API says so: between the end and that moment the figures can still move.
	const final = ended && account.final;
	return (
		<>
			{startsOn && <Sentence>{startsOn}</Sentence>}
			{ended && (
				<p className="text-pretty text-sm leading-relaxed text-foreground" data-testid="points-ended">
					{final ? COPY.endedFinal : COPY.endedConfirming}
				</p>
			)}
			<div>
				<p className="label-mono text-xs text-muted-foreground" id="points-total-label">
					{final ? COPY.finalTotal : COPY.total}
				</p>
				<p
					className="nums mt-2 break-all font-serif text-4xl font-semibold leading-none text-foreground sm:text-5xl"
					aria-labelledby="points-total-label"
					data-testid="points-total"
				>
					{formatPoints(points.total)}
				</p>
			</div>

			{/* Nothing accrues after the end, so a daily figure is shown only while the program runs. */}
			{!ended && <Earning account={account} earning={earning} />}

			{isZeroPoints(points.total) ? (
				<Sentence>{none}</Sentence>
			) : (
				<dl className="divide-y divide-border border-y border-border">
					{liquidity && <Row label={COPY.liquidity} value={points.liquidity} />}
					{waiting && <Row label={COPY.waiting} value={points.waiting} />}
					<Row label={COPY.pool} value={points.pool} />
					<Row label={COPY.borrow} value={points.borrow} />
					<Row label={COPY.referralBonus} value={points.referralBonus} />
					<Row label={COPY.referralIncome} value={points.referralIncome} />
				</dl>
			)}

			<div>
				<dl className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
					{liquidity && <Balance label={COPY.liquidityCounted} wei={balances.liquidity} unit={COPY.liquidityUnit} wide />}
					{waiting && <Balance label={COPY.waitingCounted} wei={balances.waiting} unit={COPY.liquidityUnit} wide />}
					<Balance label={COPY.poolCounted} wei={balances.poolDeposit} />
					<Balance label={COPY.debtCounted} wei={balances.debt} />
				</dl>
				<p className="mt-3 text-pretty text-xs leading-relaxed text-muted-foreground">
					{COPY.asOf(account.asOfBlock, formatUtc(account.asOfTimestamp))}
				</p>
			</div>
		</>
	);
}

/** The connected wallet's total, what it earns per day now, its breakdown by source and the balances the index counted. */
export function PointsSummaryCard({ address, account, startsOn, ended = false, liquidity = false, waiting = false, earning = NO_EARNING }: PointsSummaryCardProps) {
	if (!address) {
		return (
			<PointsCard title={COPY.title}>
				<Sentence>{COPY.connect}</Sentence>
				<ConnectButton />
			</PointsCard>
		);
	}

	const { data } = account;
	if (!data) {
		// A failed request with no earlier answer; a request still in flight shows the skeleton.
		if (account.isError) {
			return (
				<PointsCard title={COPY.title}>
					<Sentence>{POINTS_COPY.states.unreachable}</Sentence>
				</PointsCard>
			);
		}
		return (
			<PointsCard title={COPY.title}>
				<LoadingBars label={COPY.loading} className="space-y-4" bars={['h-12 w-48', 'h-28 w-full']} />
			</PointsCard>
		);
	}

	if (data.status === 'disabled') {
		return (
			<PointsCard title={COPY.title}>
				<Sentence>{POINTS_COPY.states.off}</Sentence>
			</PointsCard>
		);
	}

	// Never zeros: while the index is rebuilt the figures are unknown, not empty.
	if (data.status === 'unavailable') {
		return (
			<PointsCard title={COPY.title}>
				<Sentence>{POINTS_COPY.states.unavailable}</Sentence>
			</PointsCard>
		);
	}

	return (
		<PointsCard title={COPY.title}>
			<Figures account={data} startsOn={startsOn} ended={ended} liquidity={liquidity} waiting={waiting} earning={earning} />
		</PointsCard>
	);
}
