import { POOL_BAND } from '../content/site';
import { isHighestRate, waitingRateOf } from '../points/earning';
import { useLeaderboard } from '../points/usePoints';

/**
 * The points line of the pool band: the rate liquidity in range earns, as the API states it.
 * Until the API has answered, and while it scores no liquidity, there is no line, because a
 * rate the page has not read is not a rate it can state. Rendered only by a build that has
 * the points page, so a build without it carries neither this query nor this copy.
 */
export function PoolBandPointsLine() {
  const { data } = useLeaderboard();
  if (!data || data.status === 'disabled' || data.ended) return null;
  const { liquidityPointsPerDollarDay: rate, poolPointsPerGsusdDay, borrowPointsPerGsusdDay } = data.program;
  if (rate === null) return null;
  const waiting = waitingRateOf(data.program);
  const highest = isHighestRate(rate, [poolPointsPerGsusdDay, borrowPointsPerGsusdDay, ...(waiting === undefined ? [] : [waiting])]);
  return (
    <p className="mt-3 max-w-xl text-pretty leading-relaxed text-background/80" data-testid="pool-band-points">
      {POOL_BAND.pointsLine(rate, highest)}
    </p>
  );
}
