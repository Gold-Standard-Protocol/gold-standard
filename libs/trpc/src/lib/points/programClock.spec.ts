import { programSeconds } from './programClock';

const START = 1_800_000_000;
const DAY = 86_400;
const elapsed = (secondsAfterStart: number): bigint => programSeconds(START + secondsAfterStart, START);

describe('programSeconds', () => {
  it('is zero at the start and at any time before it', () => {
    expect(elapsed(0)).toBe(0n);
    expect(elapsed(-1)).toBe(0n);
    expect(elapsed(-10 * DAY)).toBe(0n);
    expect(programSeconds(0, START)).toBe(0n);
  });

  it('counts every second after the start once, for as long as the program runs', () => {
    expect(elapsed(1)).toBe(1n);
    expect(elapsed(DAY)).toBe(BigInt(DAY));
    expect(elapsed(84 * DAY + 1)).toBe(BigInt(84 * DAY + 1));
    expect(elapsed(3_650 * DAY)).toBe(BigInt(3_650 * DAY));
  });

  it('is additive over any split of an interval', () => {
    const points = [-5, 0, 1, 14 * DAY - 1, 14 * DAY, 20 * DAY + 7, 50 * DAY, 400 * DAY];
    for (const a of points) {
      for (const b of points.filter((value) => value >= a)) {
        for (const c of points.filter((value) => value >= b)) {
          expect(elapsed(c) - elapsed(a)).toBe(elapsed(b) - elapsed(a) + (elapsed(c) - elapsed(b)));
        }
      }
    }
  });

  it('never decreases', () => {
    let previous = -1n;
    for (let offset = -DAY; offset <= 90 * DAY; offset += DAY / 2 + 17) {
      const value = elapsed(offset);
      expect(value >= previous).toBe(true);
      previous = value;
    }
  });
});

describe('programSeconds with a program end', () => {
  const capped = (secondsAfterStart: number, endAfterStart: number): bigint =>
    programSeconds(START + secondsAfterStart, START, START + endAfterStart);

  const ENDS: [string, number][] = [
    ['one second after the start', 1],
    ['a week and a few seconds in', 7 * DAY + 11],
    ['exactly on a day boundary', 42 * DAY],
    ['far into the program', 200 * DAY + 77],
  ];

  it.each(ENDS)('counts up to an end %s and nothing after it', (_name, end) => {
    expect(capped(end - 1, end)).toBe(BigInt(end - 1));
    expect(capped(end, end)).toBe(BigInt(end));
    expect(capped(end + 1, end)).toBe(BigInt(end));
    expect(capped(end + 3_650 * DAY, end)).toBe(BigInt(end));
    // Before the end the end changes nothing at all.
    for (const offset of [-DAY, 0, 1, Math.floor(end / 2), end - 1]) {
      expect(capped(offset, end)).toBe(elapsed(offset));
    }
  });

  it.each(ENDS)('credits an interval that straddles an end %s for the part before it only', (_name, end) => {
    const from = Math.max(0, end - 3 * DAY);
    const to = end + 3 * DAY;
    expect(capped(to, end) - capped(from, end)).toBe(BigInt(end - from));
    // Entirely after the end: nothing.
    expect(capped(to, end) - capped(end, end)).toBe(0n);
    expect(capped(to + DAY, end) - capped(to, end)).toBe(0n);
  });

  it('stays additive over any split, across the end as well', () => {
    const end = 20 * DAY + 5;
    const points = [-5, 0, 14 * DAY, end - 1, end, end + 1, 42 * DAY, 400 * DAY];
    for (const a of points) {
      for (const b of points.filter((value) => value >= a)) {
        for (const c of points.filter((value) => value >= b)) {
          expect(capped(c, end) - capped(a, end)).toBe(capped(b, end) - capped(a, end) + (capped(c, end) - capped(b, end)));
        }
      }
    }
  });

  it('is exactly the endless count when no end is given', () => {
    for (let offset = -DAY; offset <= 400 * DAY; offset += 3 * DAY + 13) {
      expect(programSeconds(START + offset, START, undefined)).toBe(elapsed(offset));
    }
  });

  it('counts nothing when the end is at or before the start', () => {
    expect(programSeconds(START + DAY, START, START)).toBe(0n);
    expect(programSeconds(START + DAY, START, START - DAY)).toBe(0n);
  });
});
