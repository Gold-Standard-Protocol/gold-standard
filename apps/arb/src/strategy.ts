// The whole trading rule, with no network in it. Money is counted in millionths of a dollar
// ("usd6", the unit of USDC); GSUSD has 18 decimals and is valued at one dollar, because the
// wallet that runs this owes GSUSD on a vault and a GSUSD it holds settles a dollar of that.

export const USD6 = 1_000_000n;
const GSUSD_PER_USD6 = 10n ** 12n;
const BPS = 10_000n;
const PPM = 1_000_000n;

export type Side = 'sell' | 'buy';

/** One size the pool was asked about. `mint` is the GSUSD to mint first when the wallet holds too little to sell. */
export interface Candidate {
  side: Side;
  /** GSUSD for a sell, USDC for a buy. */
  amountIn: bigint;
  /** USDC for a sell, GSUSD for a buy, as the quoter answered. */
  amountOut: bigint;
  mint: bigint;
}

export interface Costs {
  swapGasUsd6: bigint;
  mintGasUsd6: bigint;
  approveGasUsd6: bigint;
  /** The vault's fee on a mint, in basis points of the amount minted. */
  originationFeeBps: bigint;
}

export interface Trade extends Candidate {
  /** What the trade is expected to earn after fees and gas. */
  profitUsd6: bigint;
  /** The dollars that change hands, for the daily cap. */
  volumeUsd6: bigint;
  /** The least the swap may return. Below it the swap reverts and only gas is spent. */
  minOut: bigint;
}

export const gsusdToUsd6 = (gsusd: bigint): bigint => gsusd / GSUSD_PER_USD6;
export const usd6ToGsusd = (usd6: bigint): bigint => usd6 * GSUSD_PER_USD6;

/** The GSUSD to mint so that `short` arrives after the origination fee is taken from it. */
export const mintFor = (short: bigint, originationFeeBps: bigint): bigint =>
  short <= 0n ? 0n : (short * BPS + (BPS - originationFeeBps) - 1n) / (BPS - originationFeeBps);

/** Fees and gas of a candidate, apart from what the pool itself takes (that is in its quote). */
const overheadUsd6 = (candidate: Candidate, costs: Costs): bigint => {
  const gas = costs.swapGasUsd6 + costs.approveGasUsd6 + (candidate.mint > 0n ? costs.mintGasUsd6 : 0n);
  const mintFee = gsusdToUsd6((candidate.mint * costs.originationFeeBps) / BPS);
  return gas + mintFee;
};

/** Expected earnings of a candidate in usd6; negative when it would lose. */
export const profitUsd6 = (candidate: Candidate, costs: Costs): bigint =>
  candidate.side === 'sell'
    ? candidate.amountOut - gsusdToUsd6(candidate.amountIn) - overheadUsd6(candidate, costs)
    : gsusdToUsd6(candidate.amountOut) - candidate.amountIn - overheadUsd6(candidate, costs);

/**
 * The candidate that earns most, if any earns at least `minProfitUsd6`. Its `minOut` is the
 * quote less `slippagePpm`, and never less than what still clears the minimum profit, so a
 * trade that lands worse than planned reverts instead of losing money.
 */
export const chooseTrade = (candidates: readonly Candidate[], costs: Costs, minProfitUsd6: bigint, slippagePpm: bigint): Trade | undefined => {
  let best: Trade | undefined;
  for (const candidate of candidates) {
    if (candidate.amountIn <= 0n || candidate.amountOut <= 0n) continue;
    const profit = profitUsd6(candidate, costs);
    if (profit < minProfitUsd6 || (best !== undefined && profit <= best.profitUsd6)) continue;
    const slipped = candidate.amountOut - (candidate.amountOut * slippagePpm) / PPM;
    const needed = minProfitUsd6 + overheadUsd6(candidate, costs);
    const floor = candidate.side === 'sell' ? gsusdToUsd6(candidate.amountIn) + needed : usd6ToGsusd(candidate.amountIn + needed);
    best = {
      ...candidate,
      profitUsd6: profit,
      volumeUsd6: candidate.side === 'sell' ? gsusdToUsd6(candidate.amountIn) : candidate.amountIn,
      minOut: slipped > floor ? slipped : floor,
    };
  }
  return best;
};

/** The sizes to ask the pool about: a quarter, a half and the whole of what may be traded, in usd6. */
export const candidateSizes = (limitUsd6: bigint, smallestUsd6: bigint): bigint[] => {
  if (limitUsd6 < smallestUsd6) return [];
  const sizes = [limitUsd6 / 4n, limitUsd6 / 2n, limitUsd6].filter((size) => size >= smallestUsd6);
  return [...new Set(sizes)];
};

const least = (...values: bigint[]): bigint => values.reduce((a, b) => (b < a ? b : a));

export interface Funds {
  gsusd: bigint;
  usdc: bigint;
  /** GSUSD the vault could still mint while staying at or above the ratio floor. */
  mintable: bigint;
  /** GSUSD the wallet owes on its vault. */
  debt: bigint;
}

export interface Caps {
  maxTradeUsd6: bigint;
  /** What is left of the daily cap. */
  dayRemainingUsd6: bigint;
  smallestTradeUsd6: bigint;
}

/** The most that may be sold now, in usd6: the caps, and the GSUSD held plus what a mint would deliver. */
export const sellLimitUsd6 = (funds: Funds, caps: Caps, originationFeeBps: bigint): bigint => {
  const minted = (funds.mintable * (BPS - originationFeeBps)) / BPS;
  return least(caps.maxTradeUsd6, caps.dayRemainingUsd6, gsusdToUsd6(funds.gsusd + minted));
};

/**
 * The most that may be bought now, in usd6: the caps, the USDC held, and the vault debt the
 * wallet does not already hold GSUSD against. A GSUSD is worth a dollar to this wallet only
 * as far as it settles debt, so a wallet with no debt, or with GSUSD enough to cover it,
 * buys nothing however cheap GSUSD is.
 */
export const buyLimitUsd6 = (funds: Funds, caps: Caps): bigint =>
  least(caps.maxTradeUsd6, caps.dayRemainingUsd6, funds.usdc, funds.debt > funds.gsusd ? gsusdToUsd6(funds.debt - funds.gsusd) : 0n);

/**
 * GSUSD the vault may still mint with its ratio staying at or above `ratioFloorPpm`. The
 * vault reports its ratio (collateral value over debt, in ppm) and its debt; a vault with no
 * debt is left alone, since its first mint has a minimum size the bot does not manage.
 */
export const mintableGsusd = (debt: bigint, ratioPpm: bigint, ratioFloorPpm: bigint): bigint => {
  if (debt <= 0n || ratioPpm <= ratioFloorPpm) return 0n;
  const collateralValue = (debt * ratioPpm) / PPM;
  const debtAtFloor = (collateralValue * PPM) / ratioFloorPpm;
  return debtAtFloor > debt ? debtAtFloor - debt : 0n;
};
