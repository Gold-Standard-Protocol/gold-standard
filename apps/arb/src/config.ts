import { getAddress, isAddress } from 'viem';
import type { Address } from 'viem';

import { USD6 } from './strategy';

export interface ArbConfig {
  rpcUrl: string;
  deploymentFile: string;
  stateFile: string;
  /** The GSUSD pool on Uniswap v3 the bot trades in. */
  marketPool: Address;
  /** False (the default): quote, decide and print, and send nothing. */
  execute: boolean;
  /** The file holding the wallet's private key. Needed only to execute. */
  keyFile: string | undefined;
  /** The wallet to read balances of when there is no key file. */
  address: Address | undefined;
  /** True only for a rehearsal against a local fork of mainnet. */
  fork: boolean;
  maxTradeUsd6: bigint;
  maxDayUsd6: bigint;
  minProfitUsd6: bigint;
  smallestTradeUsd6: bigint;
  slippagePpm: bigint;
  /** The vault ratio a mint may not go below, in ppm. */
  ratioFloorPpm: bigint;
  maxGasGwei: number;
  pollSeconds: number;
  telegram: { botToken: string; chatId: string } | undefined;
}

type Env = Readonly<Record<string, string | undefined>>;

const text = (env: Env, name: string): string | undefined => {
  const value = env[name]?.trim();
  return value === undefined || value === '' ? undefined : value;
};

const required = (env: Env, name: string): string => {
  const value = text(env, name);
  if (value === undefined) throw new Error(`${name} is not set`);
  return value;
};

const wholeNumber = (env: Env, name: string, fallback: number, minimum: number, maximum = Number.MAX_SAFE_INTEGER): number => {
  const value = text(env, name);
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(value) || Number(value) < minimum || Number(value) > maximum || !Number.isSafeInteger(Number(value)))
    throw new Error(`${name} must be a whole number from ${minimum}${maximum === Number.MAX_SAFE_INTEGER ? '' : ` to ${maximum}`}`);
  return Number(value);
};

/** Dollars with at most two decimals, as usd6: "0.50" is 500000. */
const dollars = (env: Env, name: string, fallback: string): bigint => {
  const value = text(env, name) ?? fallback;
  if (!/^\d+(\.\d{1,2})?$/.test(value)) throw new Error(`${name} must be an amount in dollars, such as 100 or 0.50`);
  const [whole, cents = ''] = value.split('.');
  return BigInt(whole) * USD6 + BigInt(cents.padEnd(2, '0')) * (USD6 / 100n);
};

const flag = (env: Env, name: string): boolean => {
  const value = text(env, name) ?? 'false';
  if (value !== 'true' && value !== 'false') throw new Error(`${name} must be true or false`);
  return value === 'true';
};

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

/** An https URL without credentials; plain http only to this machine, and only for a fork rehearsal. */
const rpcUrl = (value: string, fork: boolean): string => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('ARB_RPC_URL holds a value that is not a URL');
  }
  if (url.username !== '' || url.password !== '') throw new Error('ARB_RPC_URL must carry no user name or password');
  const local = url.protocol === 'http:' && LOOPBACK.has(url.hostname);
  if (fork ? !local : url.protocol !== 'https:')
    throw new Error(fork ? 'ARB_RPC_URL must be an http URL on this machine when ARB_FORK is true' : 'ARB_RPC_URL must be an https URL');
  return value;
};

/** Reads the bot's whole configuration from the environment, refusing anything unclear. */
export const parseArbConfig = (env: Env): ArbConfig => {
  const fork = flag(env, 'ARB_FORK');
  const execute = flag(env, 'ARB_EXECUTE');
  const keyFile = text(env, 'ARB_KEY_FILE');
  if (execute && keyFile === undefined) throw new Error('ARB_KEY_FILE must be set when ARB_EXECUTE is true');

  const addressText = text(env, 'ARB_ADDRESS');
  if (addressText !== undefined && !isAddress(addressText)) throw new Error('ARB_ADDRESS holds a value that is not an address');
  const poolText = required(env, 'ARB_MARKET_POOL');
  if (!isAddress(poolText)) throw new Error('ARB_MARKET_POOL holds a value that is not an address');

  const botToken = text(env, 'TELEGRAM_BOT_TOKEN');
  const chatId = text(env, 'TELEGRAM_CHAT_ID');
  if ((botToken === undefined) !== (chatId === undefined)) throw new Error('TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID must be set together');
  if (botToken !== undefined && !/^\d+:[A-Za-z0-9_-]+$/.test(botToken)) throw new Error('TELEGRAM_BOT_TOKEN does not have the shape of a bot token');
  if (chatId !== undefined && !/^-?\d+$/.test(chatId)) throw new Error('TELEGRAM_CHAT_ID must be a number');

  const maxTradeUsd6 = dollars(env, 'ARB_MAX_TRADE_USD', '100');
  const maxDayUsd6 = dollars(env, 'ARB_MAX_DAY_USD', '300');
  const smallestTradeUsd6 = dollars(env, 'ARB_SMALLEST_TRADE_USD', '5');
  if (maxTradeUsd6 === 0n) throw new Error('ARB_MAX_TRADE_USD must be above zero');
  if (maxDayUsd6 < maxTradeUsd6) throw new Error('ARB_MAX_DAY_USD must be at least ARB_MAX_TRADE_USD');
  const minProfitUsd6 = dollars(env, 'ARB_MIN_PROFIT_USD', '0.50');
  if (minProfitUsd6 === 0n) throw new Error('ARB_MIN_PROFIT_USD must be above zero');

  return {
    rpcUrl: rpcUrl(required(env, 'ARB_RPC_URL'), fork),
    deploymentFile: required(env, 'ARB_DEPLOYMENT_FILE'),
    stateFile: required(env, 'ARB_STATE_FILE'),
    marketPool: getAddress(poolText),
    execute,
    keyFile,
    address: addressText === undefined ? undefined : getAddress(addressText),
    fork,
    maxTradeUsd6,
    maxDayUsd6,
    minProfitUsd6,
    smallestTradeUsd6,
    slippagePpm: BigInt(wholeNumber(env, 'ARB_SLIPPAGE_PPM', 1_000, 0, 50_000)),
    ratioFloorPpm: BigInt(wholeNumber(env, 'ARB_MINT_RATIO_FLOOR', 2_000_000, 1_500_000)),
    maxGasGwei: wholeNumber(env, 'ARB_MAX_GAS_GWEI', 5, 1, 500),
    pollSeconds: wholeNumber(env, 'ARB_POLL_SECONDS', 60, 5),
    telegram: botToken !== undefined && chatId !== undefined ? { botToken, chatId } : undefined,
  };
};
