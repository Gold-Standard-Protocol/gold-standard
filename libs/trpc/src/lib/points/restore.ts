import { z } from 'zod';
import { zeroAddress } from 'viem';
import type { Address, Hex } from 'viem';
import { describeError } from '../config/redact';
import type { LedgerChainClient } from '../ledger/chainClient';
import type { LedgerConfig } from '../ledger/env';
import type { LedgerStore } from '../ledger/store';
import {
  MAX_REFERRAL_BINDINGS,
  REFERRAL_MAX_AGE_SECONDS,
  REFERRAL_MAX_FUTURE_SKEW_SECONDS,
  REFERRAL_MAX_SIGNATURE_BYTES,
} from './limits';
import { checkReferralSignature } from './referral';
import { UNLIMITED_BUDGET } from './windowBudget';

/**
 * Restores referral bindings from the API journal (docs/POINTS.md section 6). A journal can
 * hold lines of another deployment, or lines someone with log access has edited, so nothing
 * in a line is taken on trust: it is parsed against a schema, it must name this chain and
 * vault, its signature is verified against the message rebuilt from its own fields, and it
 * is written through the same atomic step as a live binding, which never replaces an
 * existing binding and keeps the cap.
 */

export const JOURNAL_EVENT = 'points.referral.bound';
const JOURNAL_PREFIX = `{"event":"${JOURNAL_EVENT}"`;

const lowercaseAddress = z.string().regex(/^0x[0-9a-f]{40}$/);
const unixSeconds = z.number().int().min(1_600_000_000).max(4_102_444_800);

const journalLineSchema = z.strictObject({
  event: z.literal(JOURNAL_EVENT),
  chainId: z.number().int(),
  vault: lowercaseAddress,
  wallet: lowercaseAddress,
  referrer: lowercaseAddress,
  boundAt: unixSeconds,
  issuedAt: unixSeconds,
  signature: z.string().regex(new RegExp(`^0x(?:[0-9a-fA-F]{2}){65,${REFERRAL_MAX_SIGNATURE_BYTES}}$`)),
});

type JournalLine = z.infer<typeof journalLineSchema>;

export type RestoreSkip =
  | 'unreadable'
  | 'other-deployment'
  | 'invalid-referral'
  | 'bound-at-out-of-range'
  /** Bound at or after the program end, which the API refuses: it could never earn anything. */
  | 'after-program-end'
  | 'bad-signature'
  | 'cycle'
  | 'full';

export interface RestoreReport {
  /** Journal lines of accepted bindings that were looked at. */
  lines: number;
  restored: number;
  /** Wallets that already had a binding; it was left as it is. */
  existing: number;
  skipped: Record<RestoreSkip, number>;
}

export interface RestoreDeps {
  config: LedgerConfig;
  store: Pick<LedgerStore, 'bind'>;
  client: Pick<LedgerChainClient, 'verifyMessage'>;
  /** Receives one line per skipped journal line, naming the wallet and the reason. */
  log: (line: string) => void;
}

const parseLine = (text: string): JournalLine | undefined => {
  try {
    const parsed = journalLineSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
};

/**
 * The signature covers the issue time and not the binding time, so the binding time is held
 * to the range the API could have written for that issue time. An edited line can therefore
 * move a binding by a day at most, and never to before the wallet signed.
 */
const boundAtInRange = (line: JournalLine): boolean =>
  line.boundAt >= line.issuedAt - REFERRAL_MAX_FUTURE_SKEW_SECONDS &&
  line.boundAt <= line.issuedAt + REFERRAL_MAX_AGE_SECONDS + REFERRAL_MAX_FUTURE_SKEW_SECONDS;

type LineOutcome = 'restored' | 'existing' | RestoreSkip;

const restoreLine = async (deps: RestoreDeps, text: string): Promise<{ outcome: LineOutcome; wallet?: string }> => {
  const line = parseLine(text);
  if (line === undefined) return { outcome: 'unreadable' };
  const { config } = deps;
  const { wallet } = line;
  if (line.chainId !== config.chainId || line.vault !== config.vault.toLowerCase()) {
    return { outcome: 'other-deployment', wallet };
  }
  if (wallet === line.referrer || line.referrer === zeroAddress) return { outcome: 'invalid-referral', wallet };
  if (!boundAtInRange(line)) return { outcome: 'bound-at-out-of-range', wallet };
  if (config.pointsEndTimestamp !== undefined && line.boundAt >= config.pointsEndTimestamp) {
    return { outcome: 'after-program-end', wallet };
  }
  const signature = await checkReferralSignature(deps.client, UNLIMITED_BUDGET, {
    wallet: wallet as Address,
    referrer: line.referrer as Address,
    chainId: line.chainId,
    vault: config.vault,
    issuedAt: line.issuedAt,
    signature: line.signature as Hex,
  });
  if (signature !== 'signed') return { outcome: 'bad-signature', wallet };
  const stored = await deps.store.bind(
    wallet,
    { referrer: line.referrer as Address, boundAt: line.boundAt },
    MAX_REFERRAL_BINDINGS
  );
  if (stored.outcome === 'bound') return { outcome: 'restored', wallet };
  if (stored.outcome === 'exists') return { outcome: 'existing', wallet };
  return { outcome: stored.outcome, wallet };
};

const emptyReport = (): RestoreReport => ({
  lines: 0,
  restored: 0,
  existing: 0,
  skipped: {
    unreadable: 0,
    'other-deployment': 0,
    'invalid-referral': 0,
    'bound-at-out-of-range': 0,
    'after-program-end': 0,
    'bad-signature': 0,
    cycle: 0,
    full: 0,
  },
});

/**
 * Reads journal text line by line and restores every binding that proves itself. Lines that
 * are not binding lines are ignored. Throws only when Redis or the RPC endpoint fails, with
 * a redacted description; what was restored before the failure stays, and a second run is
 * safe because an existing binding is never replaced.
 */
export const restoreReferrals = async (
  lines: Iterable<string> | AsyncIterable<string>,
  deps: RestoreDeps
): Promise<RestoreReport> => {
  const report = emptyReport();
  for await (const raw of lines) {
    const text = raw.trim();
    if (!text.startsWith(JOURNAL_PREFIX)) continue;
    report.lines += 1;
    let result: Awaited<ReturnType<typeof restoreLine>>;
    try {
      result = await restoreLine(deps, text);
    } catch (error) {
      throw new Error(`The restore stopped at binding line ${report.lines}: ${describeError(error)}`);
    }
    if (result.outcome === 'restored') report.restored += 1;
    else if (result.outcome === 'existing') report.existing += 1;
    else {
      report.skipped[result.outcome] += 1;
      deps.log(`Skipped binding line ${report.lines} (${result.wallet ?? 'no readable wallet'}): ${result.outcome}`);
    }
  }
  return report;
};
