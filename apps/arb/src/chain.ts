import { readFile, stat } from 'node:fs/promises';

import { parseAbi } from 'viem';
import type { Account, Address, Hash, PublicClient, WalletClient } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

import type { Candidate, Costs, Funds, Trade } from './strategy';
import { mintFor, mintableGsusd, usd6ToGsusd } from './strategy';

// Uniswap v3 on Ethereum mainnet and Chainlink's ETH/USD feed. A fork of mainnet has them at
// the same addresses.
export const SWAP_ROUTER: Address = '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45';
export const QUOTER: Address = '0x61fFE014bA17989E743c5F6cB21bF9697530B21e';
export const ETH_USD_FEED: Address = '0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419';
/** The only token the bot will count as a dollar. */
export const USDC: Address = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';

/** Gas each step is costed at when a trade is weighed; generous, so a trade is never flattered. */
export const SWAP_GAS = 220_000n;
export const MINT_GAS = 500_000n;
export const APPROVE_GAS = 60_000n;
/** The gas limit sent is the estimate times 1.3: a vault write a few hundred gas short reverts. */
const GAS_BUFFER_PERCENT = 130n;
const ETH_PRICE_MAX_AGE_SECONDS = 7_200n;
const RECEIPT_TIMEOUT_MS = 300_000;

export const ABI = parseAbi([
  'function token0() view returns (address)',
  'function token1() view returns (address)',
  'function fee() view returns (uint24)',
  'function decimals() view returns (uint8)',
  'function balanceOf(address account) view returns (uint256)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function getVaultCurrentDebt(address user) view returns (uint256)',
  'function getCollateralisationRatio(address user) view returns (uint256)',
  'function originationFeeBps() view returns (uint256)',
  'function originationFeeExempt(address user) view returns (bool)',
  'function mint(uint256 amount)',
  'function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)',
  'struct QuoteParams { address tokenIn; address tokenOut; uint256 amountIn; uint24 fee; uint160 sqrtPriceLimitX96; }',
  'function quoteExactInputSingle(QuoteParams params) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)',
  'struct SwapParams { address tokenIn; address tokenOut; uint24 fee; address recipient; uint256 amountIn; uint256 amountOutMinimum; uint160 sqrtPriceLimitX96; }',
  'function exactInputSingle(SwapParams params) payable returns (uint256 amountOut)',
]);

export interface Market {
  pool: Address;
  gsusd: Address;
  /** The dollar token GSUSD is paired with: USDC and nothing else. */
  paired: Address;
  fee: number;
  vault: Address;
}

/** Reads which tokens the pool holds and refuses a pool the bot's arithmetic does not fit. */
export const readMarket = async (client: PublicClient, pool: Address, gsusd: Address, vault: Address): Promise<Market> => {
  const [token0, token1, fee] = await Promise.all([
    client.readContract({ address: pool, abi: ABI, functionName: 'token0' }),
    client.readContract({ address: pool, abi: ABI, functionName: 'token1' }),
    client.readContract({ address: pool, abi: ABI, functionName: 'fee' }),
  ]);
  const isGsusd = (token: Address): boolean => token.toLowerCase() === gsusd.toLowerCase();
  if (isGsusd(token0) === isGsusd(token1)) throw new Error('the market pool does not pair GSUSD with another token');
  const paired = isGsusd(token0) ? token1 : token0;
  if (paired.toLowerCase() !== USDC.toLowerCase()) throw new Error('the market pool must pair GSUSD with USDC');
  const decimals = await client.readContract({ address: paired, abi: ABI, functionName: 'decimals' });
  if (decimals !== 6) throw new Error('the token paired with GSUSD must have six decimals');
  return { pool, gsusd, paired, fee, vault };
};

/**
 * The wallet's private key, from a file only its owner can read. The key is never logged
 * and never leaves this process.
 */
export const loadAccount = async (keyFile: string): Promise<Account> => {
  if (process.platform !== 'win32') {
    const { mode } = await stat(keyFile);
    if ((mode & 0o077) !== 0) throw new Error('the key file can be read by other users; run chmod 600 on it');
  }
  const key = (await readFile(keyFile, 'utf8')).trim();
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) throw new Error('the key file does not hold a private key (0x and 64 hex digits)');
  return privateKeyToAccount(key as `0x${string}`);
};

/** What each step costs in usd6 at the current gas price, and the vault's fee for this wallet. */
export const readCosts = async (client: PublicClient, market: Market, owner: Address | undefined, nowSeconds: bigint): Promise<Costs & { gasPriceWei: bigint }> => {
  const [gasPriceWei, round, feeBps, exempt] = await Promise.all([
    client.getGasPrice(),
    client.readContract({ address: ETH_USD_FEED, abi: ABI, functionName: 'latestRoundData' }),
    client.readContract({ address: market.vault, abi: ABI, functionName: 'originationFeeBps' }),
    owner === undefined ? false : client.readContract({ address: market.vault, abi: ABI, functionName: 'originationFeeExempt', args: [owner] }),
  ]);
  const [, ethUsd, , updatedAt] = round;
  if (ethUsd <= 0n || nowSeconds - updatedAt > ETH_PRICE_MAX_AGE_SECONDS) throw new Error('the ETH price feed is stale, so gas cannot be costed');
  // wei times dollars with 8 decimals, over 1e18 wei and 1e8, times 1e6.
  const usd6 = (gas: bigint): bigint => (gas * gasPriceWei * ethUsd) / 10n ** 20n + 1n;
  return {
    gasPriceWei,
    swapGasUsd6: usd6(SWAP_GAS),
    mintGasUsd6: usd6(MINT_GAS),
    approveGasUsd6: usd6(APPROVE_GAS),
    originationFeeBps: exempt ? 0n : feeBps,
  };
};

/** What the wallet holds and what its vault could still mint above the ratio floor. */
export const readFunds = async (client: PublicClient, market: Market, owner: Address, ratioFloorPpm: bigint): Promise<Funds> => {
  const [gsusd, usdc, debt] = await Promise.all([
    client.readContract({ address: market.gsusd, abi: ABI, functionName: 'balanceOf', args: [owner] }),
    client.readContract({ address: market.paired, abi: ABI, functionName: 'balanceOf', args: [owner] }),
    client.readContract({ address: market.vault, abi: ABI, functionName: 'getVaultCurrentDebt', args: [owner] }),
  ]);
  if (debt === 0n) return { gsusd, usdc, mintable: 0n, debt };
  const ratio = await client.readContract({ address: market.vault, abi: ABI, functionName: 'getCollateralisationRatio', args: [owner] });
  return { gsusd, usdc, mintable: mintableGsusd(debt, ratio, ratioFloorPpm), debt };
};

/** What the pool would return for `amountIn` right now, or 0 when it cannot fill it. */
const quote = async (client: PublicClient, market: Market, tokenIn: Address, tokenOut: Address, amountIn: bigint): Promise<bigint> => {
  try {
    const { result } = await client.simulateContract({
      address: QUOTER,
      abi: ABI,
      functionName: 'quoteExactInputSingle',
      args: [{ tokenIn, tokenOut, amountIn, fee: market.fee, sqrtPriceLimitX96: 0n }],
    });
    return result[0];
  } catch {
    return 0n;
  }
};

/** One candidate per size and side, each with the pool's own answer for that size. */
export const quoteCandidates = async (
  client: PublicClient,
  market: Market,
  funds: Funds,
  sellSizesUsd6: readonly bigint[],
  buySizesUsd6: readonly bigint[],
  originationFeeBps: bigint
): Promise<Candidate[]> => {
  const sells = sellSizesUsd6.map(async (size): Promise<Candidate> => {
    const amountIn = usd6ToGsusd(size);
    const short = amountIn > funds.gsusd ? amountIn - funds.gsusd : 0n;
    return { side: 'sell', amountIn, amountOut: await quote(client, market, market.gsusd, market.paired, amountIn), mint: mintFor(short, originationFeeBps) };
  });
  const buys = buySizesUsd6.map(
    async (size): Promise<Candidate> => ({ side: 'buy', amountIn: size, amountOut: await quote(client, market, market.paired, market.gsusd, size), mint: 0n })
  );
  return Promise.all([...sells, ...buys]);
};

export interface Execution {
  swap: Hash;
  /** What the swap returned, read from the wallet's balance before and after. */
  received: bigint;
}

export type Step = 'mint' | 'approval' | 'swap';

/**
 * A trade that stopped part way. `minted` says the mint went through before the stop, so
 * the wallet now holds GSUSD it has not sold. `pending` says a transaction was sent and no
 * receipt came back in time: it may still land, so nothing more may be sent until someone
 * has looked.
 */
export class TradeError extends Error {
  constructor(
    readonly step: Step,
    readonly minted: boolean,
    readonly pending: boolean,
    reason: string
  ) {
    super(`the ${step} ${pending ? 'was sent and has not confirmed' : 'failed'}: ${reason}`);
  }
}

/**
 * Carries out one trade: a mint when the trade needs one, an approval of exactly the amount
 * when the router is not yet allowed it, then the swap with its minimum output. Each step is
 * simulated before it is sent and waited for before the next; a step that fails throws a
 * TradeError and nothing after it is sent. No step is sent with gas priced above
 * `maxGasPriceWei`: the network's own estimate is used when it is lower.
 */
export const executeTrade = async (
  client: PublicClient,
  wallet: WalletClient,
  account: Account,
  market: Market,
  trade: Trade,
  maxGasPriceWei: bigint
): Promise<Execution> => {
  let minted = false;
  const send = async (step: Step, request: Parameters<PublicClient['simulateContract']>[0]): Promise<Hash> => {
    let hash: Hash;
    try {
      const fees = await client.estimateFeesPerGas();
      if (fees.maxFeePerGas - fees.maxPriorityFeePerGas > maxGasPriceWei) throw new Error('gas has risen above the cap');
      const maxFeePerGas = fees.maxFeePerGas < maxGasPriceWei ? fees.maxFeePerGas : maxGasPriceWei;
      const maxPriorityFeePerGas = fees.maxPriorityFeePerGas < maxFeePerGas ? fees.maxPriorityFeePerGas : maxFeePerGas;
      const simulation = await client.simulateContract({ ...request, account });
      const gas = await client.estimateContractGas({ ...request, account } as Parameters<PublicClient['estimateContractGas']>[0]);
      hash = await wallet.writeContract({
        ...simulation.request,
        gas: (gas * GAS_BUFFER_PERCENT) / 100n,
        maxFeePerGas,
        maxPriorityFeePerGas,
      } as Parameters<WalletClient['writeContract']>[0]);
    } catch (error) {
      throw new TradeError(step, minted, false, error instanceof Error ? error.message : String(error));
    }
    let status: string;
    try {
      ({ status } = await client.waitForTransactionReceipt({ hash, timeout: RECEIPT_TIMEOUT_MS }));
    } catch {
      throw new TradeError(step, minted, true, `transaction ${hash}`);
    }
    if (status !== 'success') throw new TradeError(step, minted, false, `transaction ${hash} reverted`);
    return hash;
  };

  const tokenIn = trade.side === 'sell' ? market.gsusd : market.paired;
  const tokenOut = trade.side === 'sell' ? market.paired : market.gsusd;

  if (trade.mint > 0n) {
    await send('mint', { address: market.vault, abi: ABI, functionName: 'mint', args: [trade.mint] });
    minted = true;
  }

  const allowance = await client.readContract({ address: tokenIn, abi: ABI, functionName: 'allowance', args: [account.address, SWAP_ROUTER] });
  if (allowance < trade.amountIn) await send('approval', { address: tokenIn, abi: ABI, functionName: 'approve', args: [SWAP_ROUTER, trade.amountIn] });

  const before = await client.readContract({ address: tokenOut, abi: ABI, functionName: 'balanceOf', args: [account.address] });
  const swap = await send('swap', {
    address: SWAP_ROUTER,
    abi: ABI,
    functionName: 'exactInputSingle',
    args: [{ tokenIn, tokenOut, fee: market.fee, recipient: account.address, amountIn: trade.amountIn, amountOutMinimum: trade.minOut, sqrtPriceLimitX96: 0n }],
  });
  const after = await client.readContract({ address: tokenOut, abi: ABI, functionName: 'balanceOf', args: [account.address] });
  return { swap, received: after - before };
};
