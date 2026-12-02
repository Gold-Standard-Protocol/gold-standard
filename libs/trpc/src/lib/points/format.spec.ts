import { formatParts, formatPoints } from './format';
import { programSeconds } from './programClock';
import {
  BORROW_POINTS_PER_GSUSD_DAY,
  GSUSD_UNIT,
  LIQUIDITY_POINTS_PER_DOLLAR_DAY,
  POOL_POINTS_PER_GSUSD_DAY,
  RAW_PER_POINT,
} from './programConfig';

describe('formatPoints', () => {
  it('formats zero', () => {
    expect(formatPoints(0n)).toBe('0.00');
  });

  it('keeps exactly two fraction digits and rounds down', () => {
    expect(formatPoints(RAW_PER_POINT)).toBe('1.00');
    expect(formatPoints(RAW_PER_POINT / 2n)).toBe('0.50');
    expect(formatPoints(RAW_PER_POINT / 100n)).toBe('0.01');
    expect(formatPoints(RAW_PER_POINT / 100n - 1n)).toBe('0.00');
    expect(formatPoints((RAW_PER_POINT * 1_999n) / 1_000n)).toBe('1.99');
    expect(formatPoints(RAW_PER_POINT * 7n + (RAW_PER_POINT * 5n) / 100n)).toBe('7.05');
  });

  it('formats large values without losing precision', () => {
    expect(formatPoints(RAW_PER_POINT * 123_456_789_012_345_678_901_234n + RAW_PER_POINT / 4n)).toBe(
      '123456789012345678901234.25'
    );
  });

  it('shows 1000.00, 2000.00 and 5000.00 for 1,000 of debt, pool deposit and liquidity over one day', () => {
    const start = 1_800_000_000;
    const oneDay = 1_000n * GSUSD_UNIT * programSeconds(start + 86_400, start);
    expect(formatPoints(oneDay * BORROW_POINTS_PER_GSUSD_DAY)).toBe('1000.00');
    expect(formatPoints(oneDay * POOL_POINTS_PER_GSUSD_DAY)).toBe('2000.00');
    expect(formatPoints(oneDay * LIQUIDITY_POINTS_PER_DOLLAR_DAY)).toBe('5000.00');
  });
});

describe('formatParts', () => {
  const points = (thousandths: bigint): bigint => (RAW_PER_POINT * thousandths) / 1_000n;
  const sum = (parts: readonly string[]): number => Math.round(parts.reduce((total, part) => total + Number(part) * 100, 0));

  it('shows parts that add up to the total as shown', () => {
    // 0.006 and 0.006: each floors to 0.00 while the total is 0.01.
    const shown = formatParts([points(6n), points(6n), 0n, 0n]);
    expect(shown.total).toBe('0.01');
    expect(shown.parts).toEqual(['0.01', '0.00', '0.00', '0.00']);
    expect(sum(shown.parts)).toBe(1);
  });

  it('gives the lost hundredths to the parts that lost the most', () => {
    // 1.009 + 2.002 + 3.008 + 4.009 = 10.028: floors add up to 10.00, the total shows 10.02.
    const shown = formatParts([points(1_009n), points(2_002n), points(3_008n), points(4_009n)]);
    expect(shown.total).toBe('10.02');
    expect(shown.parts).toEqual(['1.01', '2.00', '3.00', '4.01']);
  });

  it('changes nothing when the floors already add up', () => {
    const shown = formatParts([points(1_500n), points(2_250n), 0n, points(10n)]);
    expect(shown).toEqual({ parts: ['1.50', '2.25', '0.00', '0.01'], total: '3.76' });
  });

  it('never moves a part by more than a hundredth and always adds up, over many values', () => {
    let seed = 12_345n;
    const next = (): bigint => {
      seed = (seed * 6_364_136_223_846_793_005n + 1_442_695_040_888_963_407n) % 2n ** 64n;
      return (seed * RAW_PER_POINT * 50n) / 2n ** 64n;
    };
    for (let round = 0; round < 500; round += 1) {
      const raw = [next(), next(), next(), next()];
      const shown = formatParts(raw);
      expect(sum(shown.parts)).toBe(Math.round(Number(shown.total) * 100));
      expect(shown.total).toBe(formatPoints(raw.reduce((total, value) => total + value, 0n)));
      raw.forEach((value, index) => {
        const lift = Math.round(Number(shown.parts[index]) * 100) - Math.round(Number(formatPoints(value)) * 100);
        expect(lift === 0 || lift === 1).toBe(true);
      });
    }
  });
});
