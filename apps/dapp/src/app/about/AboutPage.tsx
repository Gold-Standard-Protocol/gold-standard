import { Link, NavLink } from 'react-router-dom';
import { GUSD_ADDRESSES, TARGET_CHAIN_ID, explorerAddressUrl } from '@goldstandard/constants';
import { buttonVariants, cn } from '@goldstandard/ui';
import { SectionHeader } from '../components/marketing/Section';
import { ABOUT } from '../content/about';
import { useBorrowRate } from '../lib/useBorrowRate';

/**
 * Who is behind the protocol and why it exists, in a signed note, followed by the
 * places a reader can check each thing the note says. Every word comes from content/about.ts.
 */
export default function AboutPage() {
	const rate = useBorrowRate();
	const token = GUSD_ADDRESSES[TARGET_CHAIN_ID];
	return (
		<div className="mx-auto w-full max-w-2xl animate-rise">
			<SectionHeader title={ABOUT.title} lead={ABOUT.lead} as="h1" variant="stack" align="left" />

			<div className="mt-10 border-l-2 border-primary pl-6 sm:pl-8" data-testid="about-note">
				{ABOUT.note(rate.text).map((paragraph) => (
					<p key={paragraph} className="mb-5 text-pretty font-serif text-lg leading-relaxed text-foreground">
						{paragraph}
					</p>
				))}
				<p className="mt-8 font-serif text-xl font-semibold tracking-tight text-foreground">{ABOUT.signature}</p>
			</div>

			<h2 className="mt-16 font-serif text-2xl font-semibold tracking-tight text-foreground">{ABOUT.checksTitle}</h2>
			<dl className="mt-6 border-t border-border">
				{token && (
					<div className="grid gap-x-8 gap-y-1 border-b border-border py-5 sm:grid-cols-[11rem_1fr]">
						<dt className="font-medium text-foreground">{ABOUT.token.title}</dt>
						<dd className="text-pretty leading-relaxed text-muted-foreground">
							{ABOUT.token.detail}{' '}
							<a
								href={explorerAddressUrl(TARGET_CHAIN_ID, token)}
								target="_blank"
								rel="noopener noreferrer"
								data-testid="about-token-address"
								className="tap-target nums break-all font-medium text-primary underline underline-offset-4 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
							>
								{token}
								<span className="sr-only">, opens Etherscan in a new tab</span>
							</a>
						</dd>
					</div>
				)}
				{ABOUT.checks.map((check) => (
					<div key={check.title} className="grid gap-x-8 gap-y-1 border-b border-border py-5 sm:grid-cols-[11rem_1fr]">
						<dt className="font-medium text-foreground">{check.title}</dt>
						<dd className="text-pretty leading-relaxed text-muted-foreground">
							{check.detail}{' '}
							<Link
								to={check.link.to}
								className="tap-target font-medium text-primary underline underline-offset-4 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
							>
								{check.link.label}
							</Link>
						</dd>
					</div>
				))}
			</dl>

			<h2 className="mt-16 font-serif text-2xl font-semibold tracking-tight text-foreground">{ABOUT.contactTitle}</h2>
			<ul className="mt-4 space-y-1 text-muted-foreground">
				{[ABOUT.contact.x, ABOUT.contact.telegram, ABOUT.contact.general, ABOUT.contact.security].map((entry) => (
					<li key={entry.href} className="flex min-h-11 flex-wrap items-center gap-x-2">
						<span>{entry.lead}</span>
						<a
							href={entry.href}
							{...(entry.href.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
							className="tap-target font-medium text-primary underline underline-offset-4 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							{entry.label}
							{entry.href.startsWith('http') && <span className="sr-only">, opens in a new tab</span>}
						</a>
					</li>
				))}
			</ul>

			<NavLink to={ABOUT.cta.to} className={cn(buttonVariants({ size: 'lg' }), 'mt-12 shadow-gold')}>
				{ABOUT.cta.label}
			</NavLink>
		</div>
	);
}
