import { describeTrade, formatUsd6 } from './format';

describe('format', () => {
  it('prints dollars and cents, rounded down', () => {
    expect(formatUsd6(50_400_000n)).toBe('50.40');
    expect(formatUsd6(9_999n)).toBe('0.00');
    expect(formatUsd6(-1_239_999n)).toBe('-1.23');
  });

  it('says what a trade does', () => {
    const base = { profitUsd6: 0n, volumeUsd6: 0n, minOut: 0n };
    expect(describeTrade({ ...base, side: 'sell', amountIn: 50n * 10n ** 18n, amountOut: 50_400_000n, mint: 0n })).toBe(
      'sell 50.00 GSUSD for 50.40 USDC'
    );
    expect(describeTrade({ ...base, side: 'sell', amountIn: 50n * 10n ** 18n, amountOut: 50_400_000n, mint: 20_010_000n * 10n ** 12n })).toBe(
      'sell 50.00 GSUSD for 50.40 USDC, minting 20.01 GSUSD first'
    );
    expect(describeTrade({ ...base, side: 'buy', amountIn: 50_000_000n, amountOut: 50_300_000n * 10n ** 12n, mint: 0n })).toBe(
      'buy 50.30 GSUSD with 50.00 USDC'
    );
  });
});
