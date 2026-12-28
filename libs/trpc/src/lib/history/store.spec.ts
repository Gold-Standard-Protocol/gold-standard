import { randomBytes } from 'node:crypto';
import type { Redis } from 'ioredis';
import { createLedgerRedis } from '../ledger/redis';
import type { HistoryEntry } from './entry';
import { createHistoryStore, historyKeyScope, MAX_READ_ENTRIES } from './store';
import { ALICE, BOB, RESERVE, VAULT } from './testSupport';

const entry = (block: number, logIndex = 0): HistoryEntry => ({
  kind: 'mint',
  amount: '9',
  token: null,
  goldAmount: null,
  txHash: `0x${block.toString(16).padStart(64, '0')}`,
  block,
  logIndex,
  timestamp: 1_795_778_147,
});

describe('historyKeyScope', () => {
  const scope = { chainId: 1, vault: VAULT, reserve: RESERVE, deployBlock: 1_000n };
  it('starts a new index when any setting that decides its content changes', () => {
    const scopes = [scope, { ...scope, chainId: 11155111 }, { ...scope, vault: BOB }, { ...scope, reserve: undefined }, { ...scope, deployBlock: 1_001n }];
    expect(new Set(scopes.map(historyKeyScope)).size).toBe(scopes.length);
  });
  it('reads an address the same in any case', () => {
    expect(historyKeyScope({ ...scope, vault: VAULT.toLowerCase() })).toBe(historyKeyScope(scope));
  });
});

// Runs against a real Redis when REDIS_HOST is set (REDIS_HOST=127.0.0.1 npx nx test trpc);
// skipped otherwise. Every key sits under a scope made for this run and is deleted after.
const describeWithRedis = process.env['REDIS_HOST'] ? describe : describe.skip;

describeWithRedis('vault history store on Redis', () => {
  const scope = `history-spec-${randomBytes(8).toString('hex')}`;
  let redis: Redis;
  beforeAll(() => {
    redis = createLedgerRedis('vault history store spec');
  });
  // Named, never looked up: KEYS blocks the whole server, for seconds on a large one.
  const keysOf = (index: string): string[] => [`${scope}:${index}:cursor`, `${scope}:${index}:wallets`, ...[ALICE, BOB].map((owner) => `${scope}:${index}:wallet:${owner}`)];
  afterAll(async () => {
    await redis.del(...['empty', 'order', 'long', 'bad', 'lost'].flatMap(keysOf));
    redis.disconnect();
  });

  it('holds nothing before the first commit', async () => {
    const store = createHistoryStore(redis, `${scope}:empty`);
    expect(await store.readCursor()).toBeUndefined();
    expect(await store.read(ALICE)).toEqual({ cursor: undefined, entries: [] });
  });

  it('keeps one copy of an entry stored twice and answers newest first, wallets apart', async () => {
    const store = createHistoryStore(redis, `${scope}:order`);
    await store.commit(20n, [{ owner: ALICE, entry: entry(10, 2) }, { owner: ALICE, entry: entry(10, 11) }, { owner: BOB, entry: entry(12) }]);
    await store.commit(30n, [{ owner: ALICE, entry: entry(10, 2) }, { owner: ALICE, entry: entry(25) }]);
    const held = await store.read(ALICE.toUpperCase().replace('0X', '0x'));
    expect(held.cursor).toBe(30n);
    expect(held.entries.map(({ block, logIndex }) => [block, logIndex])).toEqual([[25, 0], [10, 11], [10, 2]]);
    expect((await store.read(BOB)).entries).toHaveLength(1);
  });

  it('answers with the newest entries of a long history, and expires none of it', async () => {
    const store = createHistoryStore(redis, `${scope}:long`);
    await store.commit(999n, Array.from({ length: MAX_READ_ENTRIES + 5 }, (_, block) => ({ owner: ALICE, entry: entry(block) })));
    const { entries } = await store.read(ALICE);
    expect(entries).toHaveLength(MAX_READ_ENTRIES);
    expect(entries[0]?.block).toBe(MAX_READ_ENTRIES + 4);
    expect(await Promise.all([`${scope}:long:cursor`, `${scope}:long:wallet:${ALICE}`].map((key) => redis.ttl(key)))).toEqual([-1, -1]);
  });

  it('refuses to answer for a wallet whose history is gone, and only for that one', async () => {
    const store = createHistoryStore(redis, `${scope}:lost`);
    await store.commit(5n, [{ owner: ALICE, entry: entry(3) }]);
    await redis.del(`${scope}:lost:wallet:${ALICE}`);
    await expect(store.read(ALICE)).rejects.toThrow('missing');
    expect(await store.read(BOB)).toEqual({ cursor: 5n, entries: [] });
  });

  it('refuses to answer from a line it cannot read', async () => {
    const store = createHistoryStore(redis, `${scope}:bad`);
    await store.commit(5n, []);
    await redis.zadd(`${scope}:bad:wallet:${ALICE}`, 1, '{"kind":"mint"}');
    await expect(store.read(ALICE)).rejects.toThrow();
  });
});
