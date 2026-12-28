import { getAddress } from 'viem';
import { z } from 'zod';

// The API serves whichever chains the indexer maintains. A chain with no
// indexed data returns an empty owner list rather than an error, so accepting
// both supported chain ids here is honest: the response reflects exactly what
// the indexer knows.
const chainId = z.union([z.literal(1), z.literal(11155111)]);

export const vaultOwnersSchema = z.object({ chainId });

/** Any case is accepted and the checksummed form is what the procedure sees. */
export const vaultHistorySchema = z.object({
  chainId,
  address: z
    .string()
    .regex(/^0x[0-9a-fA-F]{40}$/)
    .transform((value) => getAddress(value.toLowerCase())),
});

export type VaultOwnersInput = z.infer<typeof vaultOwnersSchema>;
