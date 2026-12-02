import type { Address } from 'viem';
import { Button } from '@goldstandard/ui';
import { POINTS_COPY } from '../content/points';
import { Sentence } from './PointsCard';
import { useCopyText } from './useCopyText';

const COPY = POINTS_COPY.referral;

/** The link another wallet opens to name this wallet as its referrer. */
export const referralLink = (origin: string, address: Address): string => `${origin}/points?ref=${address}`;

interface ReferralLinkProps {
	address: Address | undefined;
	origin: string;
}

/** The connected wallet's link as selectable text, with a copy control that says what happened. */
export function ReferralLink({ address, origin }: ReferralLinkProps) {
	const { state, copy } = useCopyText();
	if (!address) return <Sentence>{COPY.linkConnect}</Sentence>;

	const link = referralLink(origin, address);
	return (
		<div className="space-y-3">
			<div className="flex flex-col gap-3 sm:flex-row sm:items-stretch">
				{/* Selectable in one click or tap, for a browser that refuses the clipboard. */}
				<p
					className="nums min-w-0 flex-1 select-all break-all rounded-md border border-input bg-card px-3 py-2.5 text-sm leading-relaxed text-foreground"
					data-testid="referral-link"
				>
					{link}
				</p>
				<Button variant="outline" className="shrink-0 sm:h-auto sm:min-w-[7.5rem]" onClick={() => void copy(link)}>
					{state === 'copied' ? COPY.copied : COPY.copy}
				</Button>
			</div>
			{/* Always mounted, so a screen reader hears the change of state. */}
			<p aria-live="polite" className="sr-only">
				{state === 'copied' ? COPY.copied : ''}
			</p>
			{state === 'failed' && (
				<p role="alert" className="text-pretty text-sm leading-relaxed text-destructive">
					{COPY.copyFailed}
				</p>
			)}
		</div>
	);
}
