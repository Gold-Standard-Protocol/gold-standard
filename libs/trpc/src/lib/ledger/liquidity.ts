import type { Address } from 'viem';
import { floorTickOfPrice, pegValue } from './liquidityMath';
import { MAX_TRACKED_LIQUIDITY_POSITIONS, MIN_TRACKED_LIQUIDITY_VALUE, WAITING_LOWEST_PRICE } from './limits';

/**
 * The liquidity dimension: positions of one configured Uniswap v3 pool, held through the
 * NonfungiblePositionManager. A position counts at its value at the peg (liquidityMath.ts),
 * in one of two figures or in neither: as liquidity in range while the pool's tick is inside
 * its range, and as waiting liquidity while it is the dollar token alone, below the price and
 * close to it (isWaiting). The record is the NFT owner's.
 */

/** The two addresses the operator configures. */
export interface LiquidityConfig {
  pool: Address;
  positionManager: Address;
}

/** The pool as the chain describes it, read once and checked against the deployment. */
export interface LiquiditySource extends LiquidityConfig {
  token0: Address;
  token1: Address;
  fee: number;
  decimals0: number;
  decimals1: number;
  /** Which side of the pool GSUSD is on: Uniswap orders a pair by address. */
  gsusdIsToken0: boolean;
}

export interface LiquidityPosition {
  /** Lowercase address of the NFT's owner. */
  owner: string;
  liquidity: bigint;
  tickLower: number;
  tickUpper: number;
  /** The position's value at the peg, dollars with 18 decimals. */
  value: bigint;
}

export interface LiquidityState {
  /** The pool's current tick; null before the pool is initialized. */
  tick: number | null;
  /** Keyed by the token id in decimal. Every position here is worth at least the tracking minimum. */
  positions: ReadonlyMap<string, LiquidityPosition>;
}

export const GENESIS_LIQUIDITY: LiquidityState = { tick: null, positions: new Map() };

/** Where liquidity of the dollar token alone counts as waiting, in the pool's own ticks. */
export interface WaitingRule {
  gsusdIsToken0: boolean;
  /**
   * The tick of WAITING_LOWEST_PRICE. A range may reach it and not go past it: the lowest
   * lower tick when GSUSD is token0, the highest upper tick when it is token1, where cheaper
   * GSUSD is a higher tick.
   */
  edge: number;
}

export const waitingRule = (source: Pick<LiquiditySource, 'decimals0' | 'decimals1' | 'gsusdIsToken0'>): WaitingRule => {
  const { numerator, denominator } = WAITING_LOWEST_PRICE;
  const unit0 = 10n ** BigInt(source.decimals0);
  const unit1 = 10n ** BigInt(source.decimals1);
  if (!source.gsusdIsToken0) {
    return { gsusdIsToken0: false, edge: floorTickOfPrice({ numerator: denominator * unit1, denominator: numerator * unit0 }) };
  }
  // The lowest tick at or above the price: one above the floor, since no tick is exactly at it.
  return { gsusdIsToken0: true, edge: floorTickOfPrice({ numerator: numerator * unit1, denominator: denominator * unit0 }) + 1 };
};

/** What the replay needs to know about the source; absent while the source is off. */
export interface LiquidityLimits {
  valueOf: (liquidity: bigint, tickLower: number, tickUpper: number) => bigint;
  minValue: bigint;
  maxPositions: number;
  waiting: WaitingRule;
}

export const liquidityLimits = (source: Pick<LiquiditySource, 'decimals0' | 'decimals1' | 'gsusdIsToken0'>): LiquidityLimits => ({
  valueOf: (liquidity, tickLower, tickUpper) => pegValue(source, liquidity, tickLower, tickUpper),
  minValue: MIN_TRACKED_LIQUIDITY_VALUE,
  maxPositions: MAX_TRACKED_LIQUIDITY_POSITIONS,
  waiting: waitingRule(source),
});

/** In range as the pool counts it: the lower tick is inside, the upper tick is not. */
export const isInRange = (tick: number | null, position: Pick<LiquidityPosition, 'tickLower' | 'tickUpper'>): boolean =>
  tick !== null && position.tickLower <= tick && tick < position.tickUpper;

/**
 * Waiting: the position holds the dollar token alone, below the price GSUSD trades at, and no
 * part of its range lies under WAITING_LOWEST_PRICE. It buys GSUSD as soon as the price comes
 * down to it, which is what a borrower who sells GSUSD for dollars relies on. The lowest price
 * keeps out dollars parked where no sale would reach them. A position on the other side of the
 * price holds GSUSD alone and is not waiting.
 */
export const isWaiting = (
  tick: number | null,
  position: Pick<LiquidityPosition, 'tickLower' | 'tickUpper'>,
  rule: WaitingRule
): boolean => {
  if (tick === null) return false;
  return rule.gsusdIsToken0
    ? tick >= position.tickUpper && position.tickLower >= rule.edge
    : tick < position.tickLower && position.tickUpper <= rule.edge;
};

/** What an owner's two liquidity figures grow by at `tick`. */
export interface OwnedLiquidity {
  active: bigint;
  waiting: bigint;
}

/** The value of an owner's positions at `tick`, in range and waiting. A position is never both. */
export const ownedLiquidity = (
  positions: ReadonlyMap<string, LiquidityPosition>,
  owner: string,
  tick: number | null,
  rule: WaitingRule
): OwnedLiquidity => {
  let active = 0n;
  let waiting = 0n;
  for (const position of positions.values()) {
    if (position.owner !== owner) continue;
    if (isInRange(tick, position)) active += position.value;
    else if (isWaiting(tick, position, rule)) waiting += position.value;
  }
  return { active, waiting };
};

/** True when a move of the tick takes it across `boundary`, so a range ending there changes state. */
export const crossesBoundary = (from: number | null, to: number, boundary: number): boolean =>
  from === null || (from < boundary) !== (to < boundary);
