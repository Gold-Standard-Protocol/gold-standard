import { getLedgerConfig } from '../ledger/env';
import { ledgerKeys } from '../ledger/keys';
import { createLedgerRedis } from '../ledger/redis';
import { createLedgerStore } from '../ledger/store';
import { readStandings } from './standings';
import type { Standings } from './standings';

/**
 * The operator's export run: the API's own environment for the deployment and Redis. It
 * only reads. Undefined when the usage ledger is not configured in this environment, in
 * which case nothing was opened.
 */
export const runStandingsExport = async (): Promise<Standings | undefined> => {
  const config = getLedgerConfig();
  if (config === undefined) return undefined;
  const redis = createLedgerRedis('Points standings Redis');
  try {
    return await readStandings({ config, store: createLedgerStore(redis, ledgerKeys(config.chainId, config.vault)) });
  } finally {
    redis.disconnect();
  }
};

export { standingsToCsv } from './standings';
export type { Standings } from './standings';
