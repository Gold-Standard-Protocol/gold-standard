import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import { createLedgerChainClient } from '../ledger/chainClient';
import { getLedgerConfig } from '../ledger/env';
import { ledgerKeys } from '../ledger/keys';
import { createLedgerRedis } from '../ledger/redis';
import { createLedgerStore } from '../ledger/store';
import { restoreReferrals } from './restore';
import type { RestoreReport } from './restore';

/**
 * The operator's restore run: journal text on `input`, the API's own environment for the
 * deployment, Redis and the RPC endpoint. Undefined when the usage ledger is not
 * configured in this environment, in which case nothing was opened.
 */
export const runReferralRestore = async (
  input: Readable,
  log: (line: string) => void
): Promise<RestoreReport | undefined> => {
  const config = getLedgerConfig();
  if (config === undefined) return undefined;
  const redis = createLedgerRedis('Points restore Redis');
  try {
    return await restoreReferrals(createInterface({ input, crlfDelay: Infinity }), {
      config,
      store: createLedgerStore(redis, ledgerKeys(config.chainId, config.vault)),
      client: createLedgerChainClient(config),
      log,
    });
  } finally {
    redis.disconnect();
  }
};

export type { RestoreReport } from './restore';
