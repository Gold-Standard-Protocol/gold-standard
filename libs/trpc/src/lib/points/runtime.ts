import { createLedgerChainClient } from '../ledger/chainClient';
import type { LedgerChainClient } from '../ledger/chainClient';
import type { LedgerConfig } from '../ledger/env';
import { getLedgerRuntime } from '../ledger/runtime';
import type { LedgerStore } from '../ledger/store';
import { REFERRAL_CHAIN_VERIFICATION_WINDOW_MS, REFERRAL_CHAIN_VERIFICATIONS_PER_MINUTE } from './limits';
import { createWindowBudget } from './windowBudget';
import type { WindowBudget } from './windowBudget';

/** What the points router needs once the ledger is on. */
export interface PointsRuntime {
  config: LedgerConfig;
  store: LedgerStore;
  /** Asked only to verify a contract wallet's signature of a referral message. */
  client: Pick<LedgerChainClient, 'verifyMessage'>;
  /** Signature checks through the RPC endpoint, shared by every bind request of this process. */
  chainVerifications: WindowBudget;
}

let runtime: PointsRuntime | undefined;

/**
 * The points router's store and chain client, built on first use and only when the usage
 * ledger is on: while it is off this returns undefined and opens nothing. The store is the
 * ledger router's own, so the two surfaces share one Redis client. Creating the chain
 * client opens no connection; it is used when a referral signature has to be checked on
 * the chain.
 */
export const getPointsRuntime = (): PointsRuntime | undefined => {
  if (runtime !== undefined) return runtime;
  const ledger = getLedgerRuntime();
  if (ledger === undefined) return undefined;
  runtime = {
    config: ledger.config,
    store: ledger.store,
    client: createLedgerChainClient(ledger.config),
    chainVerifications: createWindowBudget(REFERRAL_CHAIN_VERIFICATIONS_PER_MINUTE, REFERRAL_CHAIN_VERIFICATION_WINDOW_MS),
  };
  return runtime;
};
