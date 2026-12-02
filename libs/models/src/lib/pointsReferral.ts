import { getAddress } from 'viem';

export interface ReferralMessageFields {
  /** The referred wallet, which signs the message. */
  wallet: string;
  referrer: string;
  chainId: number;
  /** The GoldVault of the deployment, so a signature cannot be replayed on another one. */
  vault: string;
  /** Unix seconds at which the wallet was asked to sign. */
  issuedAt: number;
}

/**
 * The exact text a referred wallet signs with personal_sign to confirm its referrer. The
 * dapp builds it to ask for the signature and the API builds it again to verify, so both
 * must use this one function. Addresses are checksummed whatever case they arrive in.
 */
export const buildReferralMessage = (fields: ReferralMessageFields): string =>
  [
    'Gold Standard points referral',
    '',
    'I confirm that I was referred by:',
    getAddress(fields.referrer),
    '',
    `Wallet: ${getAddress(fields.wallet)}`,
    `Chain ID: ${fields.chainId}`,
    `Vault: ${getAddress(fields.vault)}`,
    `Issued at: ${fields.issuedAt}`,
    '',
    'Signing this message costs no gas and sends no transaction. Points are a record of participation. They have no monetary value and cannot be redeemed.',
  ].join('\n');
