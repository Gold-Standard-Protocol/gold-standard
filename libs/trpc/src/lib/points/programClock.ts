/**
 * The seconds of the program that have passed up to `timestamp`. Zero at and before the
 * program `start`. With a program `end` the count stops there: every later time gives the
 * same value, so no interval earns anything for time after the end. Accrual over [t0, t1]
 * at a constant balance is balance * weight * (programSeconds(t1) - programSeconds(t0)),
 * which is additive, so a score does not depend on how the interval is cut.
 */
export const programSeconds = (timestamp: number, start: number, end?: number): bigint => {
  const capped = end === undefined ? timestamp : Math.min(timestamp, end);
  return capped > start ? BigInt(capped) - BigInt(start) : 0n;
};
