import { isAddress, parseAbiItem } from 'viem';
import type { Address, Hex } from 'viem';
import { z } from 'zod';

/** The vault events that name the wallet they belong to in their first argument. */
const VAULT_EVENTS = [
  parseAbiItem('event CollateralDeposited(address indexed user, address indexed token, uint256 amount)'),
  parseAbiItem('event CollateralWithdrawn(address indexed user, address indexed token, uint256 amount)'),
  parseAbiItem('event DebtMinted(address indexed user, uint256 amount)'),
  parseAbiItem('event DebtRepaid(address indexed user, uint256 amount)'),
  parseAbiItem(
    'event Liquidated(address indexed vaultOwner, address indexed liquidator, uint256 debtRepaid, uint256 collateralSeized)'
  ),
  parseAbiItem(
    'event LiquidatedViaPool(address indexed vaultOwner, address indexed liquidator, uint256 debtRepaid, uint256 collateralSeized)'
  ),
] as const;

/** The reserve event the feed shows. */
const RESERVE_EVENT = parseAbiItem(
  'event Swapped(address indexed redeemer, address indexed token, uint256 gsusdIn, uint256 goldOut, uint256 spreadPpm, uint256 fee)'
);

export const HISTORY_EVENTS = [...VAULT_EVENTS, RESERVE_EVENT] as const;

const KINDS = ['deposit', 'withdraw', 'mint', 'repay', 'liquidated', 'swap'] as const;
export type HistoryKind = (typeof KINDS)[number];

/** One line of a wallet's history. Amounts are decimal strings, because JSON has no bigint. */
export interface HistoryEntry {
  kind: HistoryKind;
  /** GSUSD for mint, repay, swap and liquidated debt; gold for deposit and withdraw. */
  amount: string;
  /** The gold token of a deposit, withdrawal or swap. A liquidation event names none. */
  token: Address | null;
  /** Gold received by a swap or seized by a liquidation, in the token's own units. */
  goldAmount: string | null;
  txHash: Hex;
  block: number;
  logIndex: number;
  /** Unix seconds. */
  timestamp: number;
}

/** An entry before its block time is read, with the lowercase wallet it belongs to. */
export type OwnedEvent = Omit<HistoryEntry, 'timestamp'> & { owner: Address };

/** A log as the RPC client returns it, before anything in it is trusted. */
export interface RawHistoryLog {
  address: string;
  eventName?: string;
  args?: Readonly<Record<string, unknown>>;
  blockNumber: bigint | null;
  logIndex: number | null;
  transactionHash: string | null;
  removed?: boolean;
}

export interface HistorySources {
  vault: Address;
  reserve: Address | undefined;
}

const TX_HASH = /^0x[0-9a-fA-F]{64}$/;
const same = (left: string, right: string | undefined): boolean => left.toLowerCase() === right?.toLowerCase();

const addressArg = (args: Readonly<Record<string, unknown>>, name: string): Address => {
  const value = args[name];
  if (typeof value !== 'string' || !isAddress(value, { strict: false })) throw new Error(`argument ${name} is not an address`);
  return value.toLowerCase() as Address;
};

const amountArg = (args: Readonly<Record<string, unknown>>, name: string): string => {
  const value = args[name];
  if (typeof value !== 'bigint' || value < 0n) throw new Error(`argument ${name} is not an amount`);
  return value.toString();
};

type Figures = Pick<OwnedEvent, 'owner' | 'kind' | 'amount' | 'token' | 'goldAmount'>;

const moved = (kind: 'deposit' | 'withdraw', args: Readonly<Record<string, unknown>>): Figures => ({
  owner: addressArg(args, 'user'),
  kind,
  amount: amountArg(args, 'amount'),
  token: addressArg(args, 'token'),
  goldAmount: null,
});

const owed = (kind: 'mint' | 'repay', args: Readonly<Record<string, unknown>>): Figures => ({
  owner: addressArg(args, 'user'),
  kind,
  amount: amountArg(args, 'amount'),
  token: null,
  goldAmount: null,
});

const vaultFigures = (eventName: string | undefined, args: Readonly<Record<string, unknown>>): Figures | undefined => {
  switch (eventName) {
    case 'CollateralDeposited':
      return moved('deposit', args);
    case 'CollateralWithdrawn':
      return moved('withdraw', args);
    case 'DebtMinted':
      return owed('mint', args);
    case 'DebtRepaid':
      return owed('repay', args);
    case 'Liquidated':
    case 'LiquidatedViaPool':
      return {
        owner: addressArg(args, 'vaultOwner'),
        kind: 'liquidated',
        amount: amountArg(args, 'debtRepaid'),
        token: null,
        goldAmount: amountArg(args, 'collateralSeized'),
      };
    default:
      return undefined;
  }
};

const reserveFigures = (eventName: string | undefined, args: Readonly<Record<string, unknown>>): Figures | undefined =>
  eventName !== 'Swapped'
    ? undefined
    : {
        owner: addressArg(args, 'redeemer'),
        kind: 'swap',
        amount: amountArg(args, 'gsusdIn'),
        token: addressArg(args, 'token'),
        goldAmount: amountArg(args, 'goldOut'),
      };

/**
 * The event a log records, or undefined when it is not one the feed shows. The emitting
 * contract decides how a log is read: the reserve's CollateralWithdrawn(token, to, amount) has
 * the topic of the vault's CollateralWithdrawn(user, token, amount), so by name alone a
 * withdrawal from the reserve would be filed under a gold token as if it were a wallet. A log
 * of a known event that cannot be read throws, so that the index stops before it rather than
 * leave a gap behind its cursor.
 */
export const decodeHistoryLog = (log: RawHistoryLog, sources: HistorySources): OwnedEvent | undefined => {
  const at = `log at block ${String(log.blockNumber)} index ${String(log.logIndex)}`;
  if (log.removed === true) throw new Error(`${at} was removed by a reorganisation`);
  if (log.blockNumber === null || log.logIndex === null || log.transactionHash === null || !TX_HASH.test(log.transactionHash)) {
    throw new Error(`${at} has no position in the chain`);
  }
  const args = log.args ?? {};
  try {
    const figures = same(log.address, sources.vault)
      ? vaultFigures(log.eventName, args)
      : same(log.address, sources.reserve)
        ? reserveFigures(log.eventName, args)
        : undefined;
    if (figures === undefined) return undefined;
    return { ...figures, txHash: log.transactionHash.toLowerCase() as Hex, block: Number(log.blockNumber), logIndex: log.logIndex };
  } catch (error) {
    throw new Error(`${at}: ${error instanceof Error ? error.message : 'unreadable'}`);
  }
};

const digits = z.string().regex(/^\d{1,78}$/);
const lowerAddress = z.custom<Address>((value) => typeof value === 'string' && /^0x[0-9a-f]{40}$/.test(value));

const entrySchema = z.object({
  kind: z.enum(KINDS),
  amount: digits,
  token: lowerAddress.nullable(),
  goldAmount: digits.nullable(),
  txHash: z.custom<Hex>((value) => typeof value === 'string' && TX_HASH.test(value)),
  block: z.number().int().nonnegative(),
  logIndex: z.number().int().nonnegative(),
  timestamp: z.number().int().positive(),
});

/**
 * The stored form. The key order is fixed, so the same event is always the same text and
 * storing it twice stores it once.
 */
export const encodeEntry = (entry: HistoryEntry): string =>
  JSON.stringify({
    kind: entry.kind,
    amount: entry.amount,
    token: entry.token,
    goldAmount: entry.goldAmount,
    txHash: entry.txHash,
    block: entry.block,
    logIndex: entry.logIndex,
    timestamp: entry.timestamp,
  });

/** Throws on text that is not an entry: a history with a line left out is not an answer. */
export const decodeEntry = (raw: string): HistoryEntry => entrySchema.parse(JSON.parse(raw));
