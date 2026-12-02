import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { GSUSD_POOL_URL, TARGET_CHAIN_ID } from '@goldstandard/constants';
import { useLiquidityPool } from '@goldstandard/hooks';
import { Card, CardContent } from '@goldstandard/ui';
import { EARN_COPY } from '../../content/earn';
import { Reveal } from '../Reveal';
import { AddLiquidityForm } from './AddLiquidityForm';
import { LiquidityPositions } from './LiquidityPositions';

/** The anchor the "Add liquidity" links elsewhere on the site point at (LIQUIDITY_FORM_PATH). */
const ANCHOR = 'liquidity';

/**
 * The second way to earn, in a build that carries the liquidity widget: the form that adds
 * liquidity to the GSUSD pool, the wallet's positions in it, and a small link to the pool's
 * own page on Uniswap for everything the page does not do.
 */
export function LiquiditySection() {
	const copy = EARN_COPY.liquidityWidget;
	const reads = useLiquidityPool(TARGET_CHAIN_ID);
	const section = useRef<HTMLElement>(null);
	const { hash } = useLocation();

	// A link from another page lands on the form, not at the top of the Earn page.
	useEffect(() => {
		if (hash === `#${ANCHOR}`) section.current?.scrollIntoView({ block: 'start' });
	}, [hash]);

	return (
		<section id={ANCHOR} ref={section} className="mt-12 scroll-mt-24 border-t border-border pt-10">
			<h2 className="font-serif text-2xl font-semibold tracking-tight text-foreground">{copy.title}</h2>
			<p className="mt-2 text-pretty leading-relaxed text-muted-foreground">{copy.lead}</p>

			<Reveal className="mt-5">
				<Card>
					<CardContent className="p-5 sm:p-6">
						<h3 className="label-mono mb-4 text-xs text-primary">{copy.formTitle}</h3>
						<AddLiquidityForm reads={reads} />
					</CardContent>
				</Card>
			</Reveal>

			<Reveal className="mt-6">
				<Card>
					<CardContent className="p-5 sm:p-6">
						<h3 className="label-mono mb-4 text-xs text-primary">{copy.positionsTitle}</h3>
						<LiquidityPositions reads={reads} />
					</CardContent>
				</Card>
			</Reveal>

			{GSUSD_POOL_URL && (
				<a
					href={GSUSD_POOL_URL}
					target="_blank"
					rel="noopener noreferrer"
					className="mt-3 inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-4"
				>
					{copy.poolLink}
					<span className="sr-only">{copy.poolLinkHint}</span>
				</a>
			)}
		</section>
	);
}
