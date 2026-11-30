import {
  buyLimitUsd6,
  candidateSizes,
  chooseTrade,
  mintFor,
  mintableGsusd,
  profitUsd6,
  sellLimitUsd6,
} from './strategy';
import type { Candidate, Costs } from './strategy';

const GSUSD = 10n ** 18n;
const USDC = 10n ** 6n;
const costs: Costs = { swapGasUsd6: 100_000n, mintGasUsd6: 200_000n, approveGasUsd6: 30_000n, originationFeeBps: 5n };

const sell = (gsusd: bigint, usdc: bigint, mint = 0n): Candidate => ({ side: 'sell', amountIn: gsusd, amountOut: usdc, mint });
const buy = (usdc: bigint, gsusd: bigint): Candidate => ({ side: 'buy', amountIn: usdc, amountOut: gsusd, mint: 0n });

describe('profitUsd6', () => {
  it('counts a sale as the dollars received over the GSUSD given, less gas', () => {
    // 100 GSUSD sold for 100.60 USDC, 0.13 of gas.
    expect(profitUsd6(sell(100n * GSUSD, 100_600_000n), costs)).toBe(470_000n);
  });

  it('charges the mint its gas and the origination fee', () => {
    const mint = mintFor(100n * GSUSD, 5n);
    // 0.13 + 0.20 of gas and 0.05% of the amount minted (0.050025).
    expect(profitUsd6(sell(100n * GSUSD, 100_600_000n, mint), costs)).toBe(600_000n - 330_000n - 50_025n);
  });

  it('counts a purchase as the GSUSD received over the dollars paid, less gas', () => {
    expect(profitUsd6(buy(100n * USDC, 100_700_000n * 10n ** 12n), costs)).toBe(570_000n);
  });

  it('is negative at one for one', () => {
    expect(profitUsd6(sell(100n * GSUSD, 100n * USDC), costs)).toBe(-130_000n);
    expect(profitUsd6(buy(100n * USDC, 100n * GSUSD), costs)).toBe(-130_000n);
  });
});

describe('mintFor', () => {
  it('mints enough that the amount short arrives after the fee', () => {
    const minted = mintFor(100n * GSUSD, 5n);
    expect(minted - (minted * 5n) / 10_000n).toBeGreaterThanOrEqual(100n * GSUSD);
    expect(minted).toBeLessThan(100_060_000n * 10n ** 12n);
    expect(mintFor(0n, 5n)).toBe(0n);
    expect(mintFor(100n * GSUSD, 0n)).toBe(100n * GSUSD);
  });
});

describe('chooseTrade', () => {
  it('trades nothing when no size clears the minimum profit', () => {
    expect(chooseTrade([sell(100n * GSUSD, 100_400_000n), buy(100n * USDC, 100n * GSUSD)], costs, 500_000n, 1_000n)).toBeUndefined();
  });

  it('takes the size that earns most, not the largest', () => {
    const chosen = chooseTrade(
      [sell(25n * GSUSD, 25_200_000n), sell(50n * GSUSD, 50_900_000n), sell(100n * GSUSD, 100_700_000n)],
      costs,
      500_000n,
      1_000n
    );
    expect(chosen?.amountIn).toBe(50n * GSUSD);
    expect(chosen?.profitUsd6).toBe(770_000n);
    expect(chosen?.volumeUsd6).toBe(50n * USDC);
  });

  it('lets the swap slip by the tolerance while that still clears the minimum profit', () => {
    const chosen = chooseTrade([sell(100n * GSUSD, 102_000_000n)], costs, 500_000n, 1_000n);
    expect(chosen?.minOut).toBe(102_000_000n - 102_000n);
  });

  it('never lets the swap return less than what clears the minimum profit', () => {
    // Expected 0.52 of profit against a minimum of 0.50: the tolerance would give it all away.
    const sale = chooseTrade([sell(100n * GSUSD, 100_650_000n)], costs, 500_000n, 1_000n);
    expect(sale?.minOut).toBe(100n * USDC + 500_000n + 130_000n);
    const purchase = chooseTrade([buy(100n * USDC, 100_650_000n * 10n ** 12n)], costs, 500_000n, 1_000n);
    expect(purchase?.minOut).toBe((100n * USDC + 630_000n) * 10n ** 12n);
  });

  it('skips a size the pool could not quote', () => {
    expect(chooseTrade([sell(100n * GSUSD, 0n)], costs, 0n, 1_000n)).toBeUndefined();
  });
});

describe('sizes and limits', () => {
  it('asks about a quarter, a half and the whole, dropping sizes too small to matter', () => {
    expect(candidateSizes(100n * USDC, 5n * USDC)).toEqual([25n * USDC, 50n * USDC, 100n * USDC]);
    expect(candidateSizes(12n * USDC, 5n * USDC)).toEqual([6n * USDC, 12n * USDC]);
    expect(candidateSizes(4n * USDC, 5n * USDC)).toEqual([]);
  });

  const caps = { maxTradeUsd6: 100n * USDC, dayRemainingUsd6: 300n * USDC, smallestTradeUsd6: 5n * USDC };

  it('limits a sale to the GSUSD held plus what a mint would deliver', () => {
    expect(sellLimitUsd6({ gsusd: 40n * GSUSD, usdc: 0n, mintable: 0n, debt: 0n }, caps, 5n)).toBe(40n * USDC);
    expect(sellLimitUsd6({ gsusd: 40n * GSUSD, usdc: 0n, mintable: 20n * GSUSD, debt: 0n }, caps, 5n)).toBe(59_990_000n);
    expect(sellLimitUsd6({ gsusd: 500n * GSUSD, usdc: 0n, mintable: 0n, debt: 0n }, caps, 5n)).toBe(100n * USDC);
  });

  it('limits a purchase to the USDC held and to what is left of the day', () => {
    const owing = { gsusd: 0n, mintable: 0n, debt: 1_000n * GSUSD };
    expect(buyLimitUsd6({ ...owing, usdc: 70n * USDC }, caps)).toBe(70n * USDC);
    expect(buyLimitUsd6({ ...owing, usdc: 900n * USDC }, { ...caps, dayRemainingUsd6: 30n * USDC })).toBe(30n * USDC);
  });

  it('buys only GSUSD that settles vault debt the wallet does not already cover', () => {
    const rich = { usdc: 900n * USDC, mintable: 0n };
    expect(buyLimitUsd6({ ...rich, gsusd: 0n, debt: 0n }, caps)).toBe(0n);
    expect(buyLimitUsd6({ ...rich, gsusd: 1_000n * GSUSD, debt: 1_000n * GSUSD }, caps)).toBe(0n);
    expect(buyLimitUsd6({ ...rich, gsusd: 1_200n * GSUSD, debt: 1_000n * GSUSD }, caps)).toBe(0n);
    expect(buyLimitUsd6({ ...rich, gsusd: 960n * GSUSD, debt: 1_000n * GSUSD }, caps)).toBe(40n * USDC);
  });
});

describe('mintableGsusd', () => {
  it('is the debt that would bring the vault down to the ratio floor, less the debt it has', () => {
    // 1,000 GSUSD owed at 300%: 3,000 of gold. At a 200% floor that carries 1,500.
    expect(mintableGsusd(1_000n * GSUSD, 3_000_000n, 2_000_000n)).toBe(500n * GSUSD);
  });

  it('is nothing at or below the floor, and for a vault that owes nothing', () => {
    expect(mintableGsusd(1_000n * GSUSD, 2_000_000n, 2_000_000n)).toBe(0n);
    expect(mintableGsusd(1_000n * GSUSD, 1_500_000n, 2_000_000n)).toBe(0n);
    expect(mintableGsusd(0n, 0n, 2_000_000n)).toBe(0n);
  });
});
