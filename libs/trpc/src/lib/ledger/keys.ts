import { KEY_NAMESPACE } from '../config/redisConfig';

export interface LedgerKeys {
  /** String: the JSON meta record. */
  meta: string;
  /** Hash: lowercase address to its compact account record. */
  accounts: string;
  /** Hash: token id to its liquidity position record. */
  positions: string;
  /** Hash: lowercase referrer to its points income record. Recomputable. */
  refincome: string;
  /** String: the JSON points leaderboard. Recomputable. */
  leaderboard: string;
  /**
   * Hash: lowercase wallet to its referral binding. The only state that cannot be
   * recomputed from the chain: it has no TTL and a reset keeps it.
   */
  referrals: string;
}

/**
 * Keys scoped by namespace, chain and vault, like the owner index: deployments that share a
 * Redis, and a redeploy on the same chain, never read each other's state. Everything under
 * them is recomputable from the chain, except the referral bindings.
 */
export const ledgerKeys = (chainId: number, vault: string): LedgerKeys => {
  const scope = `${KEY_NAMESPACE}:ledger:v1:${chainId}:${vault.toLowerCase()}`;
  return {
    meta: `${scope}:meta`,
    accounts: `${scope}:accounts`,
    positions: `${scope}:positions`,
    refincome: `${scope}:refincome`,
    leaderboard: `${scope}:leaderboard`,
    referrals: `${scope}:referrals`,
  };
};
