import type { PointsLeaderboardResponse, PointsProgram } from '@goldstandard/trpc';

export const hasStarted = (program: PointsProgram, nowSeconds: number): boolean => nowSeconds >= program.startTimestamp;

/** What the page knows of a season with an end, from the leaderboard answer. */
export interface SeasonView {
	/** Unix seconds. */
	endTimestamp: number;
	/** The API's clock says the season is over. */
	ended: boolean;
	/** The standings as of the end are published and will not change. */
	final: boolean;
}

/** Undefined while there is no answer, while the program is off and for a program with no end. */
export function seasonOf(leaderboard: PointsLeaderboardResponse | undefined): SeasonView | undefined {
	if (!leaderboard || leaderboard.status === 'disabled' || leaderboard.program.endTimestamp === null) return undefined;
	return {
		endTimestamp: leaderboard.program.endTimestamp,
		ended: leaderboard.ended,
		final: leaderboard.status === 'ok' && leaderboard.final,
	};
}

/**
 * True while points accrue: the program is on, it has started and it has not ended. Whether
 * it has ended is the API's word; the start is compared with the clock the page was given.
 */
export function isAccruing(leaderboard: PointsLeaderboardResponse | undefined, nowSeconds: number): boolean {
	if (!leaderboard || leaderboard.status === 'disabled' || leaderboard.ended) return false;
	return hasStarted(leaderboard.program, nowSeconds);
}
