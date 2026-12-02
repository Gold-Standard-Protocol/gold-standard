import type { LedgerRecordSummary, LedgerStatusResponse } from '@goldstandard/trpc';
import { buttonVariants, cn } from '@goldstandard/ui';
import { POINTS_COPY } from '../content/points';
import { formatUtc } from './formatPoints';
import { LoadingBars, PointsCard, Sentence } from './PointsCard';
import type { QueryView } from './usePoints';

const COPY = POINTS_COPY.record;

interface RecordCardProps {
	status: QueryView<LedgerStatusResponse>;
	/** Where the whole record is downloaded, on the API's origin. */
	downloadUrl: string;
}

/** The sentence the card shows in place of its content while there is no answer or the record is off. */
function standIn(status: QueryView<LedgerStatusResponse>): string | undefined {
	if (!status.data) return status.isError ? COPY.unreachable : undefined;
	return status.data.status === 'disabled' ? COPY.off : undefined;
}

/** The block the downloadable file is as of and its hash, set so that a long hash wraps instead of overflowing. */
function FileFacts({ record }: { record: LedgerRecordSummary }) {
	return (
		<div className="space-y-1.5 text-pretty text-xs leading-relaxed text-muted-foreground" data-testid="record-file">
			<p>{COPY.fileAsOf(record.asOfBlock, formatUtc(record.asOfTimestamp))}</p>
			<p>
				{COPY.hashLabel}: <span className="break-all font-mono text-foreground">{record.sha256}</span>
			</p>
		</div>
	);
}

/**
 * The published record the points are computed from: that it is one file, the link to
 * download it, the block and the hash of that file, and where the way to recompute it is
 * written down. With no answer from the API there is no link: the card says why.
 */
export function RecordCard({ status, downloadUrl }: RecordCardProps) {
	const sentence = standIn(status);
	const { data } = status;
	if (sentence || !data || data.status === 'disabled') {
		return (
			<PointsCard title={COPY.title}>
				{sentence ? <Sentence>{sentence}</Sentence> : <LoadingBars label={COPY.loading} className="space-y-2.5" bars={['h-5 w-full', 'h-5 w-3/5']} />}
			</PointsCard>
		);
	}
	return (
		<PointsCard title={COPY.title}>
			<div className="space-y-1.5 text-pretty text-sm leading-relaxed text-foreground">
				<p>{COPY.body}</p>
				<p>{COPY.verify}</p>
			</div>
			{data.status === 'ok' ? (
				<>
					<div className="space-y-3">
						{/* The classes sit on the link itself, so that the whole 44px box is the target. */}
						<a
							href={downloadUrl}
							download
							data-testid="record-download"
							className={cn(buttonVariants({ variant: 'outline' }), 'h-auto min-h-11 w-full whitespace-normal py-2 text-center sm:w-auto')}
						>
							{COPY.download}
						</a>
						{data.record ? <FileFacts record={data.record} /> : <Sentence>{COPY.preparing}</Sentence>}
					</div>
					<div className="space-y-1.5 text-pretty text-sm leading-relaxed text-muted-foreground">
						<p data-testid="record-count">{COPY.count(data.addresses, data.asOfBlock, formatUtc(data.asOfTimestamp))}</p>
						{data.incomplete && <p data-testid="record-incomplete">{COPY.incomplete}</p>}
					</div>
				</>
			) : (
				<Sentence>{COPY.unavailable}</Sentence>
			)}
			{/* The ledger's own clause, shown wherever the ledger is. */}
			<p className="text-pretty text-xs leading-relaxed text-muted-foreground" data-testid="record-clause">
				{COPY.clause}
			</p>
		</PointsCard>
	);
}
