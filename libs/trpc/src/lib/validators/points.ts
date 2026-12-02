import { z } from 'zod';
import { getAddress } from 'viem';
import type { Hex } from 'viem';

const chainId = z.union([z.literal(1), z.literal(11155111)]);

/** Any case is accepted and the checksummed form is what the procedures see. */
const address = z
  .string()
  .regex(/^0x[0-9a-fA-F]{40}$/)
  .transform((value) => getAddress(value.toLowerCase()));

export const pointsLeaderboardSchema = z.object({ chainId });

export const pointsAccountSchema = z.object({ chainId, address });

export const bindReferralSchema = z.object({
  chainId,
  wallet: address,
  referrer: address,
  issuedAt: z.number().int().min(1_600_000_000).max(4_102_444_800),
  // 65 bytes for an ordinary wallet, up to 1,300 for twenty Safe owner signatures.
  signature: z
    .string()
    .regex(/^0x(?:[0-9a-fA-F]{2}){65,1300}$/)
    .transform((value) => value as Hex),
});

export type PointsLeaderboardInput = z.infer<typeof pointsLeaderboardSchema>;
export type PointsAccountInput = z.infer<typeof pointsAccountSchema>;
export type BindReferralSchemaInput = z.infer<typeof bindReferralSchema>;
