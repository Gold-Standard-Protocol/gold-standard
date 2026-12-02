import { z } from 'zod';
import type { Address } from 'viem';
import type { Binding } from '../ledger/account';
import { LEADERBOARD_SIZE } from './programConfig';
import type { LeaderboardDoc, RefIncome } from './totals';

/**
 * The JSON shapes the points program keeps in Redis beside the ledger's own. Bigints travel
 * as decimal strings. A stored value that fails its schema is never used: decode answers
 * undefined and the reader then reports the index unavailable.
 */

const MAX_DIGITS = 120;
const decimal = z.string().regex(/^\d+$/).max(MAX_DIGITS);
const lowercaseAddress = z.string().regex(/^0x[0-9a-f]{40}$/);
const seconds = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const count = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

const bindingSchema = z.strictObject({ r: lowercaseAddress, t: seconds });
const refIncomeSchema = z.strictObject({ raw: decimal, n: count });

const leaderboardSchema = z.strictObject({
  asOfBlock: decimal,
  asOfTimestamp: seconds,
  participants: count,
  entries: z.array(z.strictObject({ a: lowercaseAddress, raw: decimal })).max(LEADERBOARD_SIZE),
});

const parseJson = (raw: string | null | undefined): unknown => {
  if (raw === null || raw === undefined) return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
};

const decodeWith = <Stored, Value>(
  schema: z.ZodType<Stored>,
  build: (stored: Stored) => Value
): ((raw: string | null | undefined) => Value | undefined) =>
  (raw) => {
    const parsed = schema.safeParse(parseJson(raw));
    return parsed.success ? build(parsed.data) : undefined;
  };

export const encodeBinding = (binding: Binding): string =>
  JSON.stringify({ r: binding.referrer.toLowerCase(), t: binding.boundAt });

export const decodeBinding = decodeWith(
  bindingSchema,
  (stored): Binding => ({ referrer: stored.r as Address, boundAt: stored.t })
);

export const encodeRefIncome = (income: RefIncome): string =>
  JSON.stringify({ raw: income.raw.toString(), n: income.n });

export const decodeRefIncome = decodeWith(
  refIncomeSchema,
  (stored): RefIncome => ({ raw: BigInt(stored.raw), n: stored.n })
);

export const encodeLeaderboard = (doc: LeaderboardDoc): string =>
  JSON.stringify({
    asOfBlock: doc.asOfBlock.toString(),
    asOfTimestamp: doc.asOfTimestamp,
    participants: doc.participants,
    entries: doc.entries.map((entry) => ({ a: entry.a, raw: entry.raw.toString() })),
  });

export const decodeLeaderboard = decodeWith(
  leaderboardSchema,
  (stored): LeaderboardDoc => ({
    asOfBlock: BigInt(stored.asOfBlock),
    asOfTimestamp: stored.asOfTimestamp,
    participants: stored.participants,
    entries: stored.entries.map((entry) => ({ a: entry.a, raw: BigInt(entry.raw) })),
  })
);
