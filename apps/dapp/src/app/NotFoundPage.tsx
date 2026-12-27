import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { SectionHeader } from './components/marketing/Section';
import { PRIMARY_NAV } from './content/site';

const TITLE = 'Page not found · Gold Standard';

/**
 * An address with no page behind it. It used to open the home page without a word, which
 * left a reader of a mistyped or outdated link looking for something that was not there.
 */
export default function NotFoundPage() {
	const { pathname } = useLocation();

	useEffect(() => {
		document.title = TITLE;
		// Every path answers 200 from a static host, so the page itself says it is not one to index.
		const robots = document.createElement('meta');
		robots.name = 'robots';
		robots.content = 'noindex';
		document.head.appendChild(robots);
		return () => robots.remove();
	}, []);

	return (
		<div className="mx-auto w-full max-w-xl animate-rise">
			<SectionHeader
				title="Page not found"
				lead={
					<>
						There is no page at <span className="break-all font-mono text-[0.95em] text-foreground">{pathname}</span>. The address may be mistyped, or the page may have moved.
					</>
				}
				as="h1"
				variant="stack"
				align="left"
			/>
			<nav aria-label="Pages" className="mt-6 divide-y divide-border border-y border-border">
				{PRIMARY_NAV.map(({ to, label }) => (
					<Link
						key={to}
						to={to}
						className="flex min-h-11 items-center py-2 text-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
					>
						{label}
					</Link>
				))}
			</nav>
		</div>
	);
}
