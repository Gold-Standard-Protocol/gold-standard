import { RAW_PER_POINT } from './programConfig';

const HUNDREDTHS = 100n;

const toHundredths = (raw: bigint): bigint => (raw * HUNDREDTHS) / RAW_PER_POINT;

const showHundredths = (hundredths: bigint): string => {
  const fraction = (hundredths % HUNDREDTHS).toString().padStart(2, '0');
  return `${hundredths / HUNDREDTHS}.${fraction}`;
};

/** Raw units as points with exactly two fraction digits, rounded down. */
export const formatPoints = (raw: bigint): string => showHundredths(toHundredths(raw));

/**
 * The parts of a total, shown so that they add up to the total as shown. The total is
 * rounded down. Each part is rounded down too, and the hundredths that rounding lost go, one
 * each, to the parts that lost the most (the earlier part on a tie). No part moves by more
 * than a hundredth of a point.
 */
export const formatParts = (rawParts: readonly bigint[]): { parts: string[]; total: string } => {
  const total = toHundredths(rawParts.reduce((sum, raw) => sum + raw, 0n));
  const floors = rawParts.map(toHundredths);
  const lost = rawParts.map((raw, index) => raw * HUNDREDTHS - floors[index] * RAW_PER_POINT);
  const byLoss = rawParts
    .map((_, index) => index)
    .sort((left, right) => (lost[left] === lost[right] ? left - right : lost[left] > lost[right] ? -1 : 1));
  const missing = Number(total - floors.reduce((sum, value) => sum + value, 0n));
  const raised = new Set(byLoss.slice(0, missing));
  return {
    parts: floors.map((value, index) => showHundredths(raised.has(index) ? value + 1n : value)),
    total: showHundredths(total),
  };
};
