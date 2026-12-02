/**
 * The points page is part of a build only when VITE_LEDGER_ENABLED is exactly "true". The
 * variable keeps the name of the ledger page that the points page took the place of, so that
 * no deployment setting changes. Any other value, unset included, leaves the page out: no
 * nav entry, no route, no points query and no points code in the bundle.
 */
export const pointsEnabled = (env: Readonly<Record<string, unknown>>): boolean => env['VITE_LEDGER_ENABLED'] === 'true';

/**
 * Written as the literal member expression so that the bundler replaces it with the value
 * at build time. A build with the flag off then sees `false` here, and everything behind
 * `POINTS_ENABLED ? ... : ...` (the page's dynamic import, its nav entry, its title) is
 * removed as dead code. Passing the whole `import.meta.env` object to a function keeps the
 * check for run time and ships the page chunk in every build.
 */
export const POINTS_ENABLED: boolean = import.meta.env.VITE_LEDGER_ENABLED === 'true';
