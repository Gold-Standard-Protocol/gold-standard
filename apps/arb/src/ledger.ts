import { readFile, rename, writeFile } from 'node:fs/promises';

/** What the bot has traded on one UTC day, and how many executions in a row have failed. */
export interface Ledger {
  day: string;
  volumeUsd6: bigint;
  trades: number;
  failures: number;
}

export const utcDay = (now: Date): string => now.toISOString().slice(0, 10);

export const emptyLedger = (day: string): Ledger => ({ day, volumeUsd6: 0n, trades: 0, failures: 0 });

/** The ledger as it stands on `day`: the volume starts again on a new day, the failure count does not. */
export const ledgerFor = (ledger: Ledger | undefined, day: string): Ledger =>
  ledger === undefined ? emptyLedger(day) : ledger.day === day ? ledger : { ...emptyLedger(day), failures: ledger.failures };

export const withTrade = (ledger: Ledger, volumeUsd6: bigint): Ledger => ({
  ...ledger,
  volumeUsd6: ledger.volumeUsd6 + volumeUsd6,
  trades: ledger.trades + 1,
  failures: 0,
});

export const withFailure = (ledger: Ledger): Ledger => ({ ...ledger, failures: ledger.failures + 1 });

export const remainingUsd6 = (ledger: Ledger, maxDayUsd6: bigint): bigint =>
  maxDayUsd6 > ledger.volumeUsd6 ? maxDayUsd6 - ledger.volumeUsd6 : 0n;

export const parseLedger = (json: string): Ledger => {
  const raw = JSON.parse(json) as { day?: unknown; volumeUsd6?: unknown; trades?: unknown; failures?: unknown };
  if (typeof raw.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.day)) throw new Error('the state file has no day');
  if (typeof raw.volumeUsd6 !== 'string' || !/^\d+$/.test(raw.volumeUsd6)) throw new Error('the state file has no volume');
  const count = (value: unknown, name: string): number => {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new Error(`the state file has no ${name}`);
    return value;
  };
  return { day: raw.day, volumeUsd6: BigInt(raw.volumeUsd6), trades: count(raw.trades, 'trade count'), failures: count(raw.failures, 'failure count') };
};

/**
 * The ledger on disk. A missing file is a first start; a file that cannot be read is an
 * error, because guessing "nothing traded today" would lift the daily cap.
 */
export const createLedgerStore = (path: string) => ({
  load: async (): Promise<Ledger | undefined> => {
    let json: string;
    try {
      json = await readFile(path, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
    return parseLedger(json);
  },
  save: async (ledger: Ledger): Promise<void> => {
    const temporary = `${path}.tmp`;
    await writeFile(temporary, `${JSON.stringify({ ...ledger, volumeUsd6: ledger.volumeUsd6.toString() })}\n`, { mode: 0o600 });
    await rename(temporary, path);
  },
});
