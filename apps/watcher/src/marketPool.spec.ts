import { formatPricePpm, gsusdPricePpm, rangeRoomPpm } from './marketPool';

describe('gsusdPricePpm', () => {
  // slot0 of the mainnet GSUSD/USDC pool on 2026-11-30: GSUSD is token0 with 18 decimals.
  const LIVE = 79224306130848112672356n;

  it('reads the mainnet pool at a hair under one dollar', () => {
    expect(gsusdPricePpm(LIVE, true, 18, 6)).toBe(999_902n);
  });

  it('turns the price over when GSUSD is token1', () => {
    // The same market with the tokens the other way round: sqrt(1e12) in Q96.
    const inverse = (1n << 96n) * 1_000_000n;
    expect(gsusdPricePpm(inverse, false, 18, 6)).toBe(1_000_000n);
    expect(gsusdPricePpm((inverse * 1005n) / 1000n, false, 18, 6)).toBeLessThan(1_000_000n);
  });

  it('refuses a pool that was never given a price', () => {
    expect(() => gsusdPricePpm(0n, true, 18, 6)).toThrow('no price');
  });
});

describe('rangeRoomPpm', () => {
  it('is full at the middle and empty at the edges and beyond', () => {
    expect(rangeRoomPpm(1_000_000n, 990_000n, 1_010_000n)).toBe(1_000_000n);
    expect(rangeRoomPpm(990_000n, 990_000n, 1_010_000n)).toBe(0n);
    expect(rangeRoomPpm(1_010_000n, 990_000n, 1_010_000n)).toBe(0n);
    expect(rangeRoomPpm(985_000n, 990_000n, 1_010_000n)).toBe(0n);
    expect(rangeRoomPpm(1_020_000n, 990_000n, 1_010_000n)).toBe(0n);
  });

  it('measures toward the nearer edge on either side', () => {
    expect(rangeRoomPpm(994_000n, 990_000n, 1_010_000n)).toBe(400_000n);
    expect(rangeRoomPpm(1_006_000n, 990_000n, 1_010_000n)).toBe(400_000n);
  });

  it('refuses a range without width', () => {
    expect(() => rangeRoomPpm(1_000_000n, 1_000_000n, 1_000_000n)).toThrow('no width');
  });
});

describe('formatPricePpm', () => {
  it('prints four places', () => {
    expect(formatPricePpm(999_902n)).toBe('0.9999');
    expect(formatPricePpm(1_006_000n)).toBe('1.0060');
  });
});
