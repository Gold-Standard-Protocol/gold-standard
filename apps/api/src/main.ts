import {
  appRouter,
  BIND_REFERRAL_PATH,
  createLedgerRecordHandlers,
  createSupplyHandler,
  createSupplyReader,
  createTRPCExpressMiddleware,
  LEDGER_RECORD_CSV_PATH,
  LEDGER_RECORD_JSON_PATH,
  isPointsProgramOn,
  REFERRAL_BIND_PER_CLIENT_PER_HOUR,
  REFERRAL_BIND_PER_SITE_PER_HOUR,
  runShutdownTasks,
  SUPPLY_CIRCULATING_PATH,
  SUPPLY_TOTAL_PATH,
} from '@goldstandard/trpc';

import { createApp } from './app';
import { pointsApiSurface } from './pointsSurface';
import { readApiConfig, trustProxyExposureWarning } from './config';
import { listenApi, listeningUrl } from './listen';
import { createGracefulShutdown, exitOnListenFailure, installSignalHandlers } from './shutdown';

/** How long SIGTERM waits for requests in flight before exiting anyway. */
const DRAIN_TIMEOUT_MS = 10_000;

export { parseTrustProxyHops } from './config';

const start = (): void => {
  // PORT, API_HOST, TRUST_PROXY_HOPS, RATE_MAX_REQUESTS, DAPP_DIST and CORS_ORIGINS; a bad value stops here with its name.
  const config = readApiConfig(process.env);
  // Logged once per start: only a firewall can make this pair safe, and none is visible from here.
  const exposure = trustProxyExposureWarning(config);
  if (exposure !== undefined) console.warn(exposure);
  // With the ledger off the points program adds nothing to the shell: no bind limiter and the 1 KiB body cap everywhere.
  const points = pointsApiSurface(isPointsProgramOn(), {
    path: BIND_REFERRAL_PATH,
    perClientPerHour: REFERRAL_BIND_PER_CLIENT_PER_HOUR,
    perSitePerHour: REFERRAL_BIND_PER_SITE_PER_HOUR,
  });
  const { app } = createApp({
    trpc: createTRPCExpressMiddleware(appRouter, points.trpc),
    trustProxyHops: config.trustProxyHops,
    rateMaxRequests: config.rateMaxRequests,
    dappDist: config.dappDist,
    corsOrigins: config.corsOrigins,
    bindLimit: points.bindLimit,
    // With the ledger off both paths answer 404 and open nothing.
    ledgerRecord: { csvPath: LEDGER_RECORD_CSV_PATH, jsonPath: LEDGER_RECORD_JSON_PATH, ...createLedgerRecordHandlers() },
    // Total and circulating supply are one figure; without the indexer's chain settings both answer 404.
    supply: {
      paths: [SUPPLY_TOTAL_PATH, SUPPLY_CIRCULATING_PATH],
      handler: createSupplyHandler(createSupplyReader(process.env), {
        onReadFailure: (error) => console.warn(`Supply read failed: ${error instanceof Error ? error.name : 'unknown error'}`),
      }),
    },
  });
  const server = listenApi(app, config, () => {
    console.info(`Listening at ${listeningUrl(config)}`);
  });
  // A bind failure arrives here asynchronously, outside the try below. Logging it and
  // carrying on left a process alive with no listener that a supervisor saw as healthy.
  exitOnListenFailure({ server, port: config.port, tasks: runShutdownTasks, exit: (code) => process.exit(code) });
  // Drain before exiting. The indexer used to exit on SIGTERM
  // on its own, cutting off requests in flight; it now registers its cleanup instead.
  const shutdown = createGracefulShutdown({
    server,
    tasks: runShutdownTasks,
    exit: (code) => process.exit(code),
    timeoutMs: DRAIN_TIMEOUT_MS,
  });
  installSignalHandlers(shutdown);
};

try {
  start();
} catch (error) {
  console.error(`API configuration error: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

export type AppRouter = typeof appRouter;
