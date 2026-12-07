import { lazy, type ReactElement } from 'react';
import { Navigate } from 'react-router-dom';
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
// Only a build with VITE_LEDGER_ENABLED=true has the points page (the variable keeps the name
// of the ledger page it took the place of). POINTS_ENABLED is a build time constant, so
// without the flag this import is removed and no chunk is emitted (the build itself refuses
// to finish if one is, see refusePointsCodeInOffBuilds in vite.config.mts), and the path
// falls to the redirect at the end of the table.
const PointsPage = POINTS_ENABLED ? lazy(() => import('./points/PointsPage')) : null;

export interface AppRoute {
	path: string;
	element: ReactElement;
}

/** The route table of a build, in matching order. The last entry sends every unknown path home. */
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
					{ path: '/ledger', element: <Navigate to="/points" replace /> },
				]
			: []),
		{ path: '/redeem', element: <Navigate to="/swap" replace /> },
		{ path: '/transparency', element: <TransparencyPage /> },
		{ path: '/docs', element: <Navigate to="/docs/introduction" replace /> },
		{ path: '/docs/:slug', element: <DocsPage /> },
		{ path: '/about', element: <AboutPage /> },
		{ path: '/terms', element: <TermsPage /> },
		{ path: '*', element: <Navigate to="/" replace /> },
	];
}
