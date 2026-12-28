import { readVaultHistory } from './reader';
import { ALICE, createMemoryHistoryStore, RESERVE, testHistoryConfig, VAULT } from './testSupport';

const entry = { kind: 'mint', amount: '9', token: null, goldAmount: null, txHash: `0x${'a'.repeat(64)}`, block: 1_200, logIndex: 1, timestamp: 1_795_778_147 } as const;

describe('readVaultHistory', () => {
  it('answers with the entries and what they were read from', async () => {
    const store = createMemoryHistoryStore();
    await store.commit(1_994n, [{ owner: ALICE, entry }]);
    expect(await readVaultHistory({ config: testHistoryConfig(), store }, 1, ALICE)).toEqual({
      status: 'ok',
      vault: VAULT,
      reserve: RESERVE,
      fromBlock: '1000',
      indexedTo: '1994',
      entries: [entry],
    });
  });

  it('says so when the index follows no reserve', async () => {
    const store = createMemoryHistoryStore();
    await store.commit(1_994n, []);
    const config = testHistoryConfig({ goldReserveAddress: undefined });
    expect(await readVaultHistory({ config, store }, 1, ALICE)).toMatchObject({ status: 'ok', reserve: null, entries: [] });
  });

  it('is unavailable when off, empty or on another chain', async () => {
    const runtime = { config: testHistoryConfig(), store: createMemoryHistoryStore() };
    expect(await readVaultHistory(undefined, 1, ALICE)).toEqual({ status: 'unavailable' });
    expect(await readVaultHistory(runtime, 1, ALICE)).toEqual({ status: 'unavailable' });
    await runtime.store.commit(1_994n, []);
    expect(await readVaultHistory(runtime, 11155111, ALICE)).toEqual({ status: 'unavailable' });
  });

  it('is unavailable, and logs, when the store fails', async () => {
    const errors = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const store = { ...createMemoryHistoryStore(), read: async () => Promise.reject(new Error('redis://user:pass@host is down')) };
    expect(await readVaultHistory({ config: testHistoryConfig(), store }, 1, ALICE)).toEqual({ status: 'unavailable' });
    expect(JSON.stringify(errors.mock.calls)).not.toContain('pass');
    errors.mockRestore();
  });
});
