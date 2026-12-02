import { POINTS_MEMO_MS } from '../points/limits';
import { readAccount, readLeaderboard } from '../points/reader';
import type { AccountResponse, LeaderboardResponse } from '../points/reader';
import { bindReferral } from '../points/referral';
import type { BindResult } from '../points/referral';
import { getPointsRuntime } from '../points/runtime';
import { publicProcedure, router } from '../trpc';
import { bindReferralSchema, pointsAccountSchema, pointsLeaderboardSchema } from '../validators/points';

export type { AccountResponse, LeaderboardResponse, PointsProgram } from '../points/reader';
export type { BindResult } from '../points/referral';

/** Leaderboard answers shared per chain for POINTS_MEMO_MS; the schema admits two chain ids. */
const recentLeaderboards = new Map<number, { expiresAt: number; answer: Promise<LeaderboardResponse> }>();

const leaderboard = (chainId: number): Promise<LeaderboardResponse> => {
  const runtime = getPointsRuntime();
  if (runtime === undefined) return Promise.resolve({ status: 'disabled' });
  const now = Date.now();
  const recent = recentLeaderboards.get(chainId);
  if (recent !== undefined && recent.expiresAt > now) {
    return recent.answer;
  }
  // readLeaderboard never rejects, so concurrent callers can share the pending read.
  const answer = readLeaderboard(runtime, chainId, now);
  recentLeaderboards.set(chainId, { expiresAt: now + POINTS_MEMO_MS, answer });
  return answer;
};

/** Writes the journal line of an accepted referral binding, one JSON object per line. */
const journal = (line: string): void => {
  console.info(line);
};

/**
 * The points surface. The procedures always exist, so the dapp's types are stable, and
 * every one answers `disabled` while the usage ledger is off without touching Redis or the
 * RPC endpoint. The program has no switch of its own and no indexer of its own: its figures
 * are computed in the ledger's indexing pass, which routers/ledger.ts schedules.
 */
export const pointsRouter = router({
  leaderboard: publicProcedure
    .input(pointsLeaderboardSchema)
    .query(async ({ input }): Promise<LeaderboardResponse> => leaderboard(input.chainId)),

  account: publicProcedure.input(pointsAccountSchema).query(async ({ input }): Promise<AccountResponse> => {
    const runtime = getPointsRuntime();
    if (runtime === undefined) return { status: 'disabled' };
    return readAccount(runtime, input.chainId, input.address, Date.now());
  }),

  bindReferral: publicProcedure.input(bindReferralSchema).mutation(async ({ input }): Promise<BindResult> => {
    const runtime = getPointsRuntime();
    if (runtime === undefined) return { status: 'rejected', reason: 'disabled' };
    return bindReferral(input, {
      config: runtime.config,
      store: runtime.store,
      client: runtime.client,
      chainVerifications: runtime.chainVerifications,
      now: Date.now,
      log: journal,
    });
  }),
});
