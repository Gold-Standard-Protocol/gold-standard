import { lazy, type ReactElement } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import LandingPage from './landing/LandingPage';
import { POINTS_ENABLED } from './points/pointsFlag';

// Code-split the wallet-heavy and content routes so the landing page ships a
// small initial bundle. Each becomes its own lazily fetched chunk.
const VaultDashboard = lazy(() => import('./VaultDashboard'));
const LiquidationPage = lazy(() => import('./LiquidationPage'));
const StabilityPoolPage = lazy(() => import('./StabilityPoolPage'));
const SwapPage = lazy(() => import('./SwapPage'));
const TransparencyPage = lazy(() => import('./transparency/TransparencyPage'));
const DocsPage = lazy(() => import('./docs/DocsPage'));
const TermsPage = lazy(() => import('./terms/TermsPage'));
const AboutPage = lazy(() => import('./about/AboutPage'));
const NotFoundPage = lazy(() => import('./NotFoundPage'));
// Only a build with VITE_LEDGER_ENABLED=true has the points page (the variable keeps the name
// of the ledger page it took the place of). POINTS_ENABLED is a build time constant, so
// without the flag this import is removed and no chunk is emitted (the build itself refuses
// to finish if one is, see refusePointsCodeInOffBuilds in vite.config.mts), and the path
// falls to the not found page at the end of the table.
const PointsPage = POINTS_ENABLED ? lazy(() => import('./points/PointsPage')) : null;

export interface AppRoute {
	path: string;
	element: ReactElement;
}

/**
 * Another name for a page. The query and the fragment go along: a shared link may carry a
 * referral (?ref=) or a choice (?receive=usdc) that must survive the redirect.
 */
export function Moved({ to }: { to: string }) {
	const { search, hash } = useLocation();
	return <Navigate to={{ pathname: to, search, hash }} replace />;
}

/** The menu calls these pages Borrow, Earn and Reserves, so their addresses are guessed by those names. */
const NAMED_AS_IN_THE_MENU: readonly AppRoute[] = [
	{ path: '/borrow', element: <Moved to="/vault" /> },
	{ path: '/earn', element: <Moved to="/pool" /> },
	{ path: '/reserves', element: <Moved to="/transparency" /> },
];

/** The route table of a build, in matching order. The last entry answers every unknown path. */
export function appRoutes(): readonly AppRoute[] {
	return [
		{ path: '/', element: <LandingPage /> },
		{ path: '/vault', element: <VaultDashboard /> },
		{ path: '/vault/liquidate', element: <LiquidationPage /> },
		{ path: '/pool', element: <StabilityPoolPage /> },
		{ path: '/swap', element: <SwapPage /> },
		// The ledger page gave way to the points page, which carries its record: old links follow.
		...(PointsPage
			? [
					{ path: '/points', element: <PointsPage /> },
					{ path: '/ledger', element: <Moved to="/points" /> },
				]
			: []),
		{ path: '/redeem', element: <Moved to="/swap" /> },
		...NAMED_AS_IN_THE_MENU,
		{ path: '/transparency', element: <TransparencyPage /> },
		{ path: '/docs', element: <Navigate to="/docs/introduction" replace /> },
		{ path: '/docs/:slug', element: <DocsPage /> },
		{ path: '/about', element: <AboutPage /> },
		{ path: '/terms', element: <TermsPage /> },
		{ path: '*', element: <NotFoundPage /> },
	];
}
