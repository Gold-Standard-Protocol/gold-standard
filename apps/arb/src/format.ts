import type { Trade } from './strategy';
import { gsusdToUsd6 } from './strategy';

/** usd6 as dollars and cents, rounded down: 50400000 reads 50.40. A negative amount keeps its sign. */
export const formatUsd6 = (usd6: bigint): string => {
  const cents = (usd6 < 0n ? -usd6 : usd6) / 10_000n;
  return `${usd6 < 0n ? '-' : ''}${cents / 100n}.${(cents % 100n).toString().padStart(2, '0')}`;
};

/** What a trade does, in one sentence. */
export const describeTrade = (trade: Trade): string => {
  const minted = trade.mint > 0n ? `, minting ${formatUsd6(gsusdToUsd6(trade.mint))} GSUSD first` : '';
  return trade.side === 'sell'
    ? `sell ${formatUsd6(gsusdToUsd6(trade.amountIn))} GSUSD for ${formatUsd6(trade.amountOut)} USDC${minted}`
    : `buy ${formatUsd6(gsusdToUsd6(trade.amountOut))} GSUSD with ${formatUsd6(trade.amountIn)} USDC`;
};
