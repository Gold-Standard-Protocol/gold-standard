/** Operating limits of the points program's referral store, bind endpoint and readers. */

/** Most referral bindings stored. */
export const MAX_REFERRAL_BINDINGS = 50_000;
/** From this many stored bindings every run logs a warning. */
export const REFERRAL_WARN_AT = 40_000;
/**
 * From this many stored bindings a run removes the unconfirmed ones: bindings of wallets
 * with no ledger record that are older than the grace period below. Below it nothing is
 * ever removed.
 */
export const REFERRAL_PRUNE_AT = 45_000;
/** How long a wallet has to borrow or deposit before its binding can be removed under pressure. */
export const REFERRAL_UNCONFIRMED_GRACE_SECONDS = 3_600;
/** How old a signed referral message may be: multisig collection can take hours. */
export const REFERRAL_MAX_AGE_SECONDS = 86_400;
/** How far ahead of the API clock a signer's clock may be. */
export const REFERRAL_MAX_FUTURE_SKEW_SECONDS = 300;
/** Longest signature accepted: twenty Safe owner signatures. */
export const REFERRAL_MAX_SIGNATURE_BYTES = 1_300;
export const REFERRAL_BIND_PER_CLIENT_PER_HOUR = 10;
/** One IPv6 /48 holds 65,536 clients; it gets sixteen clients' worth, as the general limiter gives it. */
export const REFERRAL_BIND_PER_SITE_PER_HOUR = 160;
/** Signature checks through the RPC endpoint (contract wallets), per API process. */
export const REFERRAL_CHAIN_VERIFICATIONS_PER_MINUTE = 60;
export const REFERRAL_CHAIN_VERIFICATION_WINDOW_MS = 60_000;
/** How long one leaderboard answer is shared between callers. */
export const POINTS_MEMO_MS = 5_000;
/** The tRPC path of the bind mutation, for the API's dedicated limiter. */
export const BIND_REFERRAL_PATH = 'pointsRouter.bindReferral';
