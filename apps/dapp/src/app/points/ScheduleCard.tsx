import { NavLink } from 'react-router-dom';
import { GSUSD_POOL_URL, LIQUIDITY_FORM_PATH, LIQUIDITY_WIDGET_ENABLED } from '@goldstandard/constants';
import type { PointsLeaderboardResponse, PointsProgram } from '@goldstandard/trpc';
import { buttonVariants, cn } from '@goldstandard/ui';
import { POINTS_COPY } from '../content/points';
import { isHighestRate, waitingRateOf } from './earning';
import { formatShare, formatUtc } from './formatPoints';
import { LoadingBars, PointsCard, Sentence } from './PointsCard';
import { hasStarted } from './schedule';
import type { QueryView } from './usePoints';

const COPY = POINTS_COPY.schedule;

interface ScheduleCardProps {
	leaderboard: QueryView<PointsLeaderboardResponse>;
	nowSeconds: number;
}

/** One source: its name, the figure the API sent and the unit of that figure. */
function Rate({ source, where, points, unit, lead = false, note }: { source: string; where?: string; points: string; unit: string; lead?: boolean; note?: string }) {
	return (
		<div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
			<dt className="min-w-0 text-sm text-foreground">
				<span className={lead ? 'font-semibold' : 'font-medium'}>{source}</span>
				{where && <span className="block text-xs leading-relaxed text-muted-foreground">{where}</span>}
				{note && <span className="block text-xs leading-relaxed text-muted-foreground">{note}</span>}
			</dt>
			<dd className="flex items-baseline gap-x-1.5">
				{/* The one figure set in gold: the rate the page leads with. */}
				<span className={`nums font-serif font-semibold leading-none ${lead ? 'text-3xl text-primary' : 'text-xl text-foreground'}`}>{points}</span>
				<span className="text-xs font-medium text-muted-foreground">{unit}</span>
			</dd>
		</div>
	);
}

/**
 * The rate of each source, highest first as the API orders nothing: liquidity leads only
 * while the API sends a liquidity rate, and is called the highest only when its figure is.
 */
function Rates({ program, ended }: { program: PointsProgram; ended: boolean }) {
	const liquidityRate = program.liquidityPointsPerDollarDay;
	const waitingRate = waitingRateOf(program);
	const perSecond =
		liquidityRate === null ? (ended ? COPY.perSecondEnded : COPY.perSecond) : ended ? COPY.perSecondAllEnded : COPY.perSecondAll;
	const highest = liquidityRate !== null && isHighestRate(liquidityRate, [program.poolPointsPerGsusdDay, program.borrowPointsPerGsusdDay, ...(waitingRate === undefined ? [] : [waitingRate])]);
	const liquidityRule = waitingRate === undefined ? (ended ? COPY.liquidityRuleEnded : COPY.liquidityRule) : ended ? COPY.waitingRuleEnded : COPY.waitingRule;
	return (
		<div>
			<dl className="divide-y divide-border border-y border-border" data-testid="schedule-rates">
				{liquidityRate !== null && (
					<div data-testid="schedule-liquidity-rate">
						<Rate
							source={COPY.liquiditySource}
							where={COPY.liquidityWhere}
							points={liquidityRate}
							unit={COPY.perDollarDay(liquidityRate)}
							note={highest ? COPY.highest : undefined}
							lead
						/>
					</div>
				)}
				{waitingRate !== undefined && (
					<div data-testid="schedule-waiting-rate">
						<Rate source={COPY.waitingSource} where={COPY.waitingWhere} points={waitingRate} unit={COPY.perDollarDay(waitingRate)} />
					</div>
				)}
				<Rate source={COPY.poolSource} points={program.poolPointsPerGsusdDay} unit={COPY.perGsusdDay(program.poolPointsPerGsusdDay)} />
				<Rate source={COPY.borrowSource} points={program.borrowPointsPerGsusdDay} unit={COPY.perGsusdDay(program.borrowPointsPerGsusdDay)} />
			</dl>
			<div className="mt-3 space-y-1.5 text-pretty text-xs leading-relaxed text-muted-foreground">
				{liquidityRate !== null && <p>{liquidityRule}</p>}
				<p>{perSecond}</p>
			</div>
			{liquidityRate !== null && !ended && <AddLiquidityLinks />}
		</div>
	);
}

/**
 * Where liquidity is added. A build with the liquidity widget sends the reader to the form on
 * the Earn page and keeps a small link to the pool's page on Uniswap; any other build links
 * to that page alone, when its chain has a pool.
 */
function AddLiquidityLinks() {
	if (!LIQUIDITY_WIDGET_ENABLED) {
		if (!GSUSD_POOL_URL) return null;
		return (
			<a
				href={GSUSD_POOL_URL}
				target="_blank"
				rel="noopener noreferrer"
				data-testid="schedule-add-liquidity"
				className={cn(buttonVariants(), 'mt-4 min-h-11 w-full sm:w-auto')}
			>
				{COPY.addLiquidity}
				<span className="sr-only">{COPY.addLiquidityHint}</span>
			</a>
		);
	}
	return (
		<div className="mt-4 flex flex-col items-start gap-x-4 gap-y-1 sm:flex-row sm:items-center">
			<NavLink to={LIQUIDITY_FORM_PATH} data-testid="schedule-add-liquidity" className={cn(buttonVariants(), 'min-h-11 w-full sm:w-auto')}>
				{COPY.addLiquidity}
			</NavLink>
			{GSUSD_POOL_URL && (
				<a
					href={GSUSD_POOL_URL}
					target="_blank"
					rel="noopener noreferrer"
					data-testid="schedule-open-pool"
					className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-4"
				>
					{COPY.openPool}
					<span className="sr-only">{COPY.openPoolHint}</span>
				</a>
			)}
		</div>
	);
}

function Terms({ program, nowSeconds, ended }: { program: PointsProgram; nowSeconds: number; ended: boolean }) {
	return (
		<>
			<Rates program={program} ended={ended} />

			{!ended && !hasStarted(program, nowSeconds) && (
				<p className="text-pretty text-sm leading-relaxed text-muted-foreground" data-testid="schedule-starts-on">
					{POINTS_COPY.states.startsOn(formatUtc(program.startTimestamp))}
				</p>
			)}

			<div className="border-t border-border pt-5">
				<h3 className="label-mono mb-2 text-xs text-primary">{COPY.referralTitle}</h3>
				<p className="text-pretty text-sm leading-relaxed text-muted-foreground">
					{(ended ? COPY.referralTermsEnded : COPY.referralTerms)(formatShare(program.referrerShareBps), formatShare(program.referredBonusBps))}
				</p>
			</div>
		</>
	);
}

/** The rates and the referral terms, and before the start the date it falls on. Every number comes from the API. */
export function ScheduleCard({ leaderboard, nowSeconds }: ScheduleCardProps) {
	const { data } = leaderboard;
	if (!data) {
		return (
			<PointsCard title={COPY.title}>
				{leaderboard.isError ? (
					<Sentence>{POINTS_COPY.states.unreachable}</Sentence>
				) : (
					<LoadingBars label={COPY.loading} className="space-y-2.5" bars={['h-5 w-full', 'h-5 w-4/5', 'h-24 w-full']} />
				)}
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

	// The rates are configuration, so they are shown even while the scores are recalculated.
	// Once the program has ended the card states what applied, in the past tense.
	return (
		<PointsCard title={data.ended ? COPY.titleEnded : COPY.title}>
			<Terms program={data.program} nowSeconds={nowSeconds} ended={data.ended} />
		</PointsCard>
	);
}
