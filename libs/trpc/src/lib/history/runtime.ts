import { getIndexerConfig } from '../indexer/config';
import { createLedgerRedis } from '../ledger/redis';
import { onShutdown } from '../shutdown';
import type { HistoryRuntime } from './reader';
import { createHistoryStore, historyKeyScope } from './store';

let runtime: HistoryRuntime | undefined;

/**
 * The history store and the settings it was built from, shared by the index job and the router.
 * Built on first use, and only when the indexer is configured: otherwise this opens nothing.
 */
export const getHistoryRuntime = (): HistoryRuntime | undefined => {
  if (runtime !== undefined) return runtime;
  const config = getIndexerConfig();
  if (config === undefined) return undefined;
  const redis = createLedgerRedis('Vault history Redis');
  onShutdown(async () => {
    redis.disconnect();
  });
  const scope = historyKeyScope({
    chainId: config.chainId,
    vault: config.goldVaultAddress,
    reserve: config.goldReserveAddress,
    deployBlock: config.deployBlock,
  });
  runtime = { config, store: createHistoryStore(redis, scope) };
  return runtime;
};
