import { indexVaultHistory, MAX_WINDOWS_PER_RUN, REREAD_BLOCKS } from './indexer';
import type { HistoryLogClient } from './indexer';
import type { RawHistoryLog } from './entry';
import { ALICE, BOB, createMemoryHistoryStore, GOLD, historyLog, RESERVE, testHistoryConfig, VAULT } from './testSupport';

const DAY = 86_400;

/** A chain with a movable head and a log set; `widest` is the range the provider accepts. */
const fakeChain = (head: bigint, logs: RawHistoryLog[] = []) => {
  const chain = { head, logs, widest: undefined as bigint | undefined, windows: [] as [bigint, bigint][], addresses: [] as string[][], failAt: undefined as bigint | undefined };
  const client: HistoryLogClient = {
    getBlockNumber: async () => chain.head,
    getHistoryLogs: async (addresses, from, to) => {
      if (chain.widest !== undefined && to - from + 1n > chain.widest) throw new Error(`ranges over ${chain.widest} blocks are not supported on free plan`);
      if (chain.failAt !== undefined && from <= chain.failAt && chain.failAt <= to) throw new Error('timeout at https://rpc.example.org/secret-key');
      chain.windows.push([from, to]);
      chain.addresses.push(addresses);
      return chain.logs.filter((log) => (log.blockNumber as bigint) >= from && (log.blockNumber as bigint) <= to);
    },
    getBlockTimestamp: async (block) => Number(block) * DAY,
  };
  return { chain, client };
};

const deposit = (user: string, block: bigint, amount = 5n) => historyLog('CollateralDeposited', { user, token: GOLD, amount }, { blockNumber: block });
const mint = (user: string, block: bigint, amount = 9n) => historyLog('DebtMinted', { user, amount }, { blockNumber: block, logIndex: 1 });

describe('indexVaultHistory', () => {
  let errors: jest.SpyInstance;
  let warnings: jest.SpyInstance;
  beforeEach(() => {
    errors = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    warnings = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    errors.mockRestore();
    warnings.mockRestore();
  });

  it('files every event under its wallet with its block time, up to the confirmed head', async () => {
    const { chain, client } = fakeChain(2_000n, [deposit(ALICE, 1_000n), mint(ALICE, 1_000n), deposit(BOB, 1_994n), mint(BOB, 1_995n)]);
    const store = createMemoryHistoryStore();
    await indexVaultHistory(client, store, testHistoryConfig());

    expect((await store.read(ALICE)).entries.map((entry) => [entry.kind, entry.timestamp])).toEqual([
      ['deposit', 1_000 * DAY],
      ['mint', 1_000 * DAY],
    ]);
    // Block 1995 is not six blocks deep yet.
    expect((await store.read(BOB)).entries.map((entry) => entry.kind)).toEqual(['deposit']);
    expect(await store.readCursor()).toBe(1_994n);
    expect(chain.addresses[0]).toEqual([VAULT, RESERVE]);
    expect(errors).not.toHaveBeenCalled();
  });

  it('resumes just behind its cursor and stores a re-read event once', async () => {
    const { chain, client } = fakeChain(2_000n, [deposit(ALICE, 1_992n)]);
    const store = createMemoryHistoryStore();
    await indexVaultHistory(client, store, testHistoryConfig());
    chain.windows = [];
    chain.head = 2_010n;
    await indexVaultHistory(client, store, testHistoryConfig());

    expect(chain.windows).toEqual([[1_994n + 1n - REREAD_BLOCKS, 2_004n]]);
    expect((await store.read(ALICE)).entries).toHaveLength(1);
    expect(await store.readCursor()).toBe(2_004n);
  });

  it('finds an event that a lagging log node left out of an earlier run', async () => {
    const { chain, client } = fakeChain(2_000n);
    const store = createMemoryHistoryStore();
    await indexVaultHistory(client, store, testHistoryConfig());
    // Mined at 1950, well below the cursor, but absent from the node that answered the first run.
    chain.logs = [deposit(ALICE, 1_950n)];
    chain.head = 2_005n;
    await indexVaultHistory(client, store, testHistoryConfig());
    expect((await store.read(ALICE)).entries).toHaveLength(1);
  });

  it('never moves the cursor back when the head an endpoint reports does', async () => {
    const { chain, client } = fakeChain(2_000n);
    const store = createMemoryHistoryStore();
    await indexVaultHistory(client, store, testHistoryConfig());
    chain.head = 1_998n;
    await indexVaultHistory(client, store, testHistoryConfig());
    expect(await store.readCursor()).toBe(1_994n);
  });

  it('narrows a window the provider refuses as too wide', async () => {
    const { chain, client } = fakeChain(3_000n, [deposit(ALICE, 2_900n)]);
    chain.widest = 1_000n;
    const store = createMemoryHistoryStore();
    await indexVaultHistory(client, store, testHistoryConfig());
    expect(chain.windows.every(([from, to]) => to - from + 1n <= 1_000n)).toBe(true);
    expect((await store.read(ALICE)).entries).toHaveLength(1);
    expect(await store.readCursor()).toBe(2_994n);
  });

  it('spreads a long first sync over runs and misses nothing between them', async () => {
    const blocks = BigInt(MAX_WINDOWS_PER_RUN) * 100n;
    const last = 1_000n + blocks + 5_000n;
    const { client } = fakeChain(last + 6n, [deposit(ALICE, 1_050n), mint(ALICE, 1_000n + blocks), mint(ALICE, last)]);
    const store = createMemoryHistoryStore();
    const config = testHistoryConfig({ maxBlockRange: 100n });
    await indexVaultHistory(client, store, config);
    expect(await store.readCursor()).toBe(1_000n + blocks - 1n);
    await indexVaultHistory(client, store, config);
    expect(await store.readCursor()).toBe(last);
    expect((await store.read(ALICE)).entries).toHaveLength(3);
  });

  it('keeps what it had when a window fails, and logs no provider key', async () => {
    const { chain, client } = fakeChain(1_406n, [deposit(ALICE, 1_050n), mint(ALICE, 1_250n)]);
    chain.failAt = 1_250n;
    const store = createMemoryHistoryStore();
    const config = testHistoryConfig({ maxBlockRange: 100n });
    await indexVaultHistory(client, store, config);
    expect(await store.readCursor()).toBe(1_199n);
    expect(JSON.stringify(errors.mock.calls)).not.toContain('secret-key');

    chain.failAt = undefined;
    await indexVaultHistory(client, store, config);
    expect((await store.read(ALICE)).entries).toHaveLength(2);
  });

  it('stops before an event it cannot read instead of passing over it', async () => {
    const { client } = fakeChain(2_000n, [historyLog('DebtMinted', { user: ALICE }, { blockNumber: 1_100n })]);
    const store = createMemoryHistoryStore();
    await indexVaultHistory(client, store, testHistoryConfig());
    expect(await store.readCursor()).toBeUndefined();
    expect(errors).toHaveBeenCalled();
  });

  it('asks for the vault alone when no reserve is configured', async () => {
    const { chain, client } = fakeChain(2_000n);
    await indexVaultHistory(client, createMemoryHistoryStore(), testHistoryConfig({ goldReserveAddress: undefined }));
    expect(chain.addresses[0]).toEqual([VAULT]);
  });

  it('reads nothing from a chain that has not reached the deploy block', async () => {
    const { chain, client } = fakeChain(900n);
    const store = createMemoryHistoryStore();
    await indexVaultHistory(client, store, testHistoryConfig());
    expect(chain.windows).toEqual([]);
    expect(await store.readCursor()).toBeUndefined();
  });
});
