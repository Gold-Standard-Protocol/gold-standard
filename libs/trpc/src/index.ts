import {
  initPriceUpdateWorker,
  schedulePriceUpdate,
} from './lib/bullmq/queue';
import { ledgerRouter } from './lib/routers/ledger';
import { pointsRouter } from './lib/routers/points';
import { pricesRouter } from './lib/routers/prices';
import { tokensRouter } from './lib/routers/tokens';
import { vaultsRouter } from './lib/routers/vaults';
import { router } from './lib/trpc';

export const appRouter = router({
  tokensRouter,
  pricesRouter,
  vaultsRouter,
  ledgerRouter,
  pointsRouter,
});

// The reset wipes the queue, so the worker starts only once the schedule is in place:
// a worker that had already picked up a soon-to-be-wiped job logged a missing key.
schedulePriceUpdate().finally(initPriceUpdateWorker);

export type AppRouter = typeof appRouter;
export * from './lib/trpc';
export { runShutdownTasks } from './lib/shutdown';
export { createLedgerRecordHandlers, LEDGER_RECORD_CSV_PATH, LEDGER_RECORD_JSON_PATH } from './lib/ledger/http';
export type { LedgerRecordHandlers } from './lib/ledger/http';
export { createSupplyHandler, SUPPLY_CIRCULATING_PATH, SUPPLY_TOTAL_PATH } from './lib/supply/http';
export type { SupplyHandler, SupplyReader } from './lib/supply/http';
export { createSupplyReader } from './lib/supply/chain';
export type { RecordSummary as LedgerRecordSummary } from './lib/ledger/record';
export type {
  AccountResponse as LedgerAccountResponse,
  LedgerTerms,
  StatusResponse as LedgerStatusResponse,
} from './lib/routers/ledger';
export {
  BIND_REFERRAL_PATH,
  REFERRAL_BIND_PER_CLIENT_PER_HOUR,
  REFERRAL_BIND_PER_SITE_PER_HOUR,
} from './lib/points/limits';
export type { VaultHistoryResponse } from './lib/history/reader';
/** The points program has no switch of its own: it is on whenever the usage ledger is. */
export { isLedgerOn as isPointsProgramOn } from './lib/ledger/env';
export type {
  AccountResponse as PointsAccountResponse,
  BindResult as PointsBindResult,
  LeaderboardResponse as PointsLeaderboardResponse,
  PointsProgram,
} from './lib/routers/points';
