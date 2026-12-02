import { useState } from 'react';
import type { Address } from 'viem';
import { TARGET_CHAIN_ID, explorerAddressUrl } from '@goldstandard/constants';
import type { PointsLeaderboardResponse } from '@goldstandard/trpc';
import { Button } from '@goldstandard/ui';
import { POINTS_COPY } from '../content/points';
import { shortAddress } from '../lib/format';
import { formatPoints, formatUtc } from './formatPoints';
import { LoadingBars, PointsCard, Sentence } from './PointsCard';
import type { QueryView } from './usePoints';

const COPY = POINTS_COPY.leaderboard;

type OkLeaderboard = Extract<PointsLeaderboardResponse, { status: 'ok' }>;

const TABLE_ID = 'points-leaderboard-table';

interface LeaderboardTableProps {
	leaderboard: QueryView<PointsLeaderboardResponse>;
	/** The connected wallet, whose row is marked. */
	address: Address | undefined;
}

/** The rows a board opens with: enough to see who leads without making the page a hundred rows long. */
export const ROWS_AT_FIRST = 10;

/**
 * The rows on screen: every row once the visitor asked for them, otherwise the first ten
 * and, below them, the connected wallet's own row when it ranks lower than that.
 */
function visibleEntries(board: OkLeaderboard, own: string | undefined, expanded: boolean): OkLeaderboard['entries'] {
	if (expanded || board.entries.length <= ROWS_AT_FIRST) return board.entries;
	const first = board.entries.slice(0, ROWS_AT_FIRST);
	const ownRow = own === undefined ? undefined : board.entries.slice(ROWS_AT_FIRST).find((entry) => entry.address.toLowerCase() === own);
	return ownRow ? [...first, ownRow] : first;
}

function Rows({ board, address }: { board: OkLeaderboard; address: Address | undefined }) {
	const own = address?.toLowerCase();
	const [expanded, setExpanded] = useState(false);
	const entries = visibleEntries(board, own, expanded);
	const collapsible = board.entries.length > ROWS_AT_FIRST;
	return (
		<div className="space-y-3">
			{/* A long figure scrolls inside this box and never widens the page, so the box takes
			    keyboard focus and carries a name, as the docs tables do (WCAG 2.1.1). */}
			<div
				className="-mx-1 overflow-x-auto rounded-sm px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
				role="region"
				aria-label={COPY.caption}
				tabIndex={0}
			>
				<table id={TABLE_ID} className="w-full border-collapse text-left text-sm">
					<caption className="sr-only">{COPY.caption}</caption>
					<thead>
						<tr className="border-b border-border">
							<th scope="col" className="label-mono w-14 py-2.5 pr-3 text-xs font-medium text-muted-foreground">
								{COPY.rank}
							</th>
							<th scope="col" className="label-mono py-2.5 pr-3 text-xs font-medium text-muted-foreground">
								{COPY.wallet}
							</th>
							<th scope="col" className="label-mono py-2.5 text-right text-xs font-medium text-muted-foreground">
								{COPY.points}
							</th>
						</tr>
					</thead>
					<tbody className="divide-y divide-border">
						{entries.map((entry) => {
							const isOwn = own !== undefined && entry.address.toLowerCase() === own;
							return (
								<tr key={entry.address} className={isOwn ? 'bg-accent' : undefined} data-own={isOwn || undefined}>
									{/* Muted ink is 4.38:1 on the highlight, so the marked row sets its rank in full ink. */}
									<td className={`nums py-3 pl-1 pr-3 ${isOwn ? 'text-foreground' : 'text-muted-foreground'}`}>{entry.rank}</td>
									<th scope="row" className="py-0.5 pr-3 font-normal">
										{/* A 44px target in its own right: the row is as tall as the link. */}
										<a
											href={explorerAddressUrl(TARGET_CHAIN_ID, entry.address)}
											target="_blank"
											rel="noopener noreferrer"
											className="nums inline-flex min-h-11 items-center whitespace-nowrap rounded-sm text-foreground underline decoration-input underline-offset-4 hover:decoration-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
										>
											{shortAddress(entry.address)}
											<span className="sr-only">{COPY.explorerHint}</span>
										</a>
										{isOwn && <span className="label-mono ml-2 text-xs font-medium text-primary">{COPY.you}</span>}
									</th>
									<td className="nums whitespace-nowrap py-3 pr-1 text-right font-medium text-foreground">
										{formatPoints(entry.points)}
									</td>
								</tr>
							);
						})}
					</tbody>
				</table>
			</div>
			{collapsible && (
				<Button
					variant="outline"
					className="w-full sm:w-auto"
					aria-expanded={expanded}
					aria-controls={TABLE_ID}
					onClick={() => setExpanded((open) => !open)}
					data-testid="leaderboard-toggle"
				>
					{expanded ? COPY.showFirst(ROWS_AT_FIRST) : COPY.showAll(board.entries.length)}
				</Button>
			)}
		</div>
	);
}

/** The wallets the API ranks first by total points, each linked to the block explorer, with the connected wallet's row marked in words. */
export function LeaderboardTable({ leaderboard, address }: LeaderboardTableProps) {
	const { data } = leaderboard;
	if (!data) {
		if (leaderboard.isError) {
			return (
				<PointsCard title={COPY.title}>
					<Sentence>{POINTS_COPY.states.unreachable}</Sentence>
				</PointsCard>
			);
		}
		return (
			<PointsCard title={COPY.title}>
				<LoadingBars
					label={COPY.loading}
					className="space-y-2.5"
					bars={['h-10 w-full rounded-lg', 'h-10 w-full rounded-lg', 'h-10 w-full rounded-lg']}
				/>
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

	if (data.status === 'unavailable') {
		return (
			<PointsCard title={COPY.title}>
				<Sentence>{POINTS_COPY.states.unavailable}</Sentence>
			</PointsCard>
		);
	}

	return (
		<PointsCard title={COPY.title}>
			{data.ended && (
				<p className="text-pretty text-sm leading-relaxed text-foreground" data-testid="leaderboard-ended">
					{data.final ? COPY.final : COPY.confirming}
				</p>
			)}
			{data.incomplete && <p className="text-pretty text-sm leading-relaxed text-warning">{COPY.incomplete}</p>}
			{data.entries.length === 0 ? (
				<Sentence>{data.ended ? COPY.emptyEnded : COPY.empty}</Sentence>
			) : (
				<>
					<Rows board={data} address={address} />
					<p className="text-pretty text-xs leading-relaxed text-muted-foreground">
						{COPY.shown(data.entries.length, data.participants)}{' '}
						{COPY.asOf(data.asOfBlock, formatUtc(data.asOfTimestamp))} {COPY.ties}
					</p>
				</>
			)}
		</PointsCard>
	);
}
