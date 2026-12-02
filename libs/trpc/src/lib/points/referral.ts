import { TRPCError } from '@trpc/server';
import { buildReferralMessage } from '@goldstandard/models';
import { isAddressEqual, recoverMessageAddress, zeroAddress } from 'viem';
import type { Address, Hex } from 'viem';
import { describeError } from '../config/redact';
import type { LedgerChainClient } from '../ledger/chainClient';
import type { LedgerConfig } from '../ledger/env';
import type { LedgerStore } from '../ledger/store';
import {
  MAX_REFERRAL_BINDINGS,
  REFERRAL_MAX_AGE_SECONDS,
  REFERRAL_MAX_FUTURE_SKEW_SECONDS,
} from './limits';
import type { WindowBudget } from './windowBudget';

export interface BindReferralInput {
  chainId: number;
  /** The referred wallet, checksummed. */
  wallet: Address;
  referrer: Address;
  /** Unix seconds in the signed message. */
  issuedAt: number;
  signature: Hex;
}

export type BindRejection =
  | 'disabled'
  | 'wrong-chain'
  /** The program has ended: no points accrue any more, so a binding could do nothing. */
  | 'ended'
  | 'self-referral'
  | 'invalid-referrer'
  | 'expired'
  | 'bad-signature'
  | 'cycle'
  | 'capacity'
  /** The budget of signature checks through the RPC endpoint is spent for this minute. */
  | 'busy';

export type BindResult =
  | { status: 'bound'; referrer: string; boundAt: number }
  | { status: 'already-bound'; referrer: string; boundAt: number }
  | { status: 'rejected'; reason: BindRejection };

export interface BindReferralDeps {
  /** Undefined while the ledger, and with it the program, is off. */
  config: LedgerConfig | undefined;
  store: Pick<LedgerStore, 'readBinding' | 'readMeta' | 'bind'>;
  client: Pick<LedgerChainClient, 'verifyMessage'>;
  /**
   * The process-wide allowance of signature checks through the RPC endpoint. Only a
   * request that reaches that call takes from it, so requests that end earlier (a wallet
   * already bound, an expired message, an ordinary wallet's signature) cannot spend it.
   */
  chainVerifications: WindowBudget;
  /** Milliseconds, as Date.now. */
  now: () => number;
  /** Receives the one journal line of an accepted binding. */
  log: (line: string) => void;
}

const rejected = (reason: BindRejection): BindResult => ({ status: 'rejected', reason });

export interface SignedReferral {
  wallet: Address;
  referrer: Address;
  chainId: number;
  vault: Address;
  issuedAt: number;
  signature: Hex;
}

export type SignatureCheck = 'signed' | 'not-signed' | 'busy';

/** A 65 byte signature of an ordinary wallet verifies here, with no RPC call. */
const signedLocally = async (wallet: Address, message: string, signature: Hex): Promise<boolean> => {
  try {
    return isAddressEqual(await recoverMessageAddress({ message, signature }), wallet);
  } catch {
    return false;
  }
};

/**
 * Whether the wallet signed the referral message: locally first, then through the chain
 * for a contract wallet such as a Safe (ERC-1271). The chain client answers false for a
 * signature that does not verify and throws only when the endpoint could not be asked.
 * `busy` when the chain would have to be asked and the allowance for that is spent.
 */
export const checkReferralSignature = async (
  client: Pick<LedgerChainClient, 'verifyMessage'>,
  chainVerifications: WindowBudget,
  signed: SignedReferral
): Promise<SignatureCheck> => {
  const { signature, ...fields } = signed;
  const message = buildReferralMessage(fields);
  if (await signedLocally(signed.wallet, message, signature)) return 'signed';
  if (!chainVerifications.take()) return 'busy';
  return (await client.verifyMessage({ address: signed.wallet, message, signature })) ? 'signed' : 'not-signed';
};

const bind = async (deps: BindReferralDeps, config: LedgerConfig, input: BindReferralInput): Promise<BindResult> => {
  const wallet = input.wallet.toLowerCase();
  const referrer = input.referrer.toLowerCase();
  const nowSeconds = Math.floor(deps.now() / 1000);
  if (input.chainId !== config.chainId) return rejected('wrong-chain');
  if (config.pointsEndTimestamp !== undefined && nowSeconds >= config.pointsEndTimestamp) return rejected('ended');
  if (wallet === referrer) return rejected('self-referral');
  if (referrer === zeroAddress) return rejected('invalid-referrer');
  if (
    input.issuedAt < nowSeconds - REFERRAL_MAX_AGE_SECONDS ||
    input.issuedAt > nowSeconds + REFERRAL_MAX_FUTURE_SKEW_SECONDS
  ) {
    return rejected('expired');
  }
  // A binding is public and cannot change, so an existing one is answered before any signature work.
  const existing = await deps.store.readBinding(wallet);
  if (existing !== undefined) {
    return { status: 'already-bound', referrer: existing.referrer, boundAt: existing.boundAt };
  }
  const signature = await checkReferralSignature(deps.client, deps.chainVerifications, {
    wallet: input.wallet,
    referrer: input.referrer,
    chainId: input.chainId,
    vault: config.vault,
    issuedAt: input.issuedAt,
    signature: input.signature,
  });
  if (signature === 'busy') return rejected('busy');
  if (signature === 'not-signed') return rejected('bad-signature');
  // Ahead of everything the indexer has settled, so a rebuild reproduces the same split.
  const meta = await deps.store.readMeta();
  const boundAt = meta === undefined ? nowSeconds : Math.max(nowSeconds, meta.asOfTimestamp + 1);
  // A binding that would begin at the end could never earn anything.
  if (config.pointsEndTimestamp !== undefined && boundAt >= config.pointsEndTimestamp) return rejected('ended');
  const stored = await deps.store.bind(wallet, { referrer: referrer as Address, boundAt }, MAX_REFERRAL_BINDINGS);
  if (stored.outcome === 'exists') {
    return { status: 'already-bound', referrer: stored.binding.referrer, boundAt: stored.binding.boundAt };
  }
  // The store refuses a pair that refers each other in the same step that writes, so two
  // requests arriving together cannot both pass.
  if (stored.outcome === 'cycle') return rejected('cycle');
  if (stored.outcome === 'full') return rejected('capacity');
  // Self-proving: with the signature, a lost store can be restored from the journal. Every
  // value is validated hex or an integer, so the line cannot be forged through the input.
  deps.log(
    JSON.stringify({
      event: 'points.referral.bound',
      chainId: config.chainId,
      vault: config.vault.toLowerCase(),
      wallet,
      referrer,
      boundAt,
      issuedAt: input.issuedAt,
      signature: input.signature,
    })
  );
  return { status: 'bound', referrer, boundAt };
};

/**
 * Binds a wallet to its referrer on the strength of one signed message. Expected outcomes
 * are values. Only an infrastructure failure (Redis, the RPC transport) throws, as an
 * INTERNAL_SERVER_ERROR whose cause is a redacted description, never the raw error.
 */
export const bindReferral = async (input: BindReferralInput, deps: BindReferralDeps): Promise<BindResult> => {
  if (deps.config === undefined) return rejected('disabled');
  try {
    return await bind(deps, deps.config, input);
  } catch (error) {
    throw new TRPCError({
      code: 'INTERNAL_SERVER_ERROR',
      message: 'The referral could not be processed',
      cause: new Error(describeError(error)),
    });
  }
};
