import { getAddress } from 'viem';
import { encodeMeta } from '../ledger/codec';
import { decodeLeaderboard, encodeBinding } from './codec';
import { formatPoints } from './format';
import { createIndexerMemory, indexLedger } from '../ledger/indexer';
import { createMemoryLedgerStore } from '../ledger/memoryStore';
import type { MemoryLedgerStore } from '../ledger/memoryStore';
import { genesisMeta } from '../ledger/meta';
import { readAccount } from './reader';
import { readStandings, standingsToCsv } from './standings';
import { createFakeChain, testBlockTime, testConfig } from '../ledger/testSupport';

const ONE = 10n ** 18n;
const ALICE = '0x00000000000000000000000000000000000000A1';
const BOB = '0x00000000000000000000000000000000000000B2';
const CAROL = '0x00000000000000000000000000000000000000C3';
const END = testBlockTime(700n) + 5;
const config = testConfig({ pointsEndTimestamp: END });
const NOW = 1_900_000_000_000;

describe('readStandings', () => {
  let store: MemoryLedgerStore;
  let info: jest.SpyInstance;
  let warn: jest.SpyInstance;

  const indexTo = async (head: bigint): Promise<void> => {
    const chain = createFakeChain(config);
    chain.emit(400n, 'vault', 'DebtMinted', { user: ALICE, amount: 1_000n * ONE });
    chain.emit(420n, 'pool', 'Deposited', { user: BOB, amount: 600n * ONE });
    chain.emit(450n, 'vault', 'DebtMinted', { user: CAROL, amount: 1_000n * ONE });
    chain.emit(800n, 'vault', 'DebtMinted', { user: ALICE, amount: 50_000n * ONE });
    chain.head = head;
    store.raw.referrals.set(BOB.toLowerCase(), encodeBinding({ referrer: ALICE, boundAt: testBlockTime(500n) }));
    await indexLedger(chain, store, config, createIndexerMemory(), () => NOW);
  };

  beforeEach(() => {
    store = createMemoryLedgerStore();
    info = jest.spyOn(console, 'info').mockImplementation(() => undefined);
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    info.mockRestore();
    warn.mockRestore();
  });

  it('lists every wallet with the figures the API answers, ranked, after the program end', async () => {
    await indexTo(2_000n);
    const standings = await readStandings({ config, store });
    expect(standings).toMatchObject({
      chainId: config.chainId,
      vault: config.vault,
      startTimestamp: config.startTimestamp,
      endTimestamp: END,
      // The ledger keeps indexing past the end; the points stopped growing at it.
      final: false,
      asOfBlock: '2000',
      asOfTimestamp: testBlockTime(2_000n),
      incomplete: false,
      participants: 3,
    });
    expect(standings.rows.map((row) => row.rank)).toEqual([1, 2, 3]);
    expect(standings.rows.map((row) => row.address)).toEqual([BOB, ALICE, CAROL].map((address) => getAddress(address.toLowerCase())));
    // The totals are the leaderboard's and each row is the account answer of that wallet.
    const leaderboard = decodeLeaderboard(store.raw.leaderboard);
    expect(standings.rows.map((row) => row.total)).toEqual(leaderboard?.entries.map((entry) => formatPoints(entry.raw)));
    for (const row of standings.rows) {
      const answer = await readAccount({ config, store }, config.chainId, row.address, NOW);
      if (answer.status !== 'ok') throw new Error('expected ok');
      const { rank: _rank, address: _address, ...figures } = row;
      expect(figures).toEqual(answer.points);
    }
    // Alice earns a referrer share from Bob on top of her own borrowing.
    expect(Number(standings.rows[1].referralIncome)).toBeGreaterThan(0);
    expect(Number(standings.rows[0].referralBonus)).toBeGreaterThan(0);
  });

  it('shares a rank between wallets with exactly equal points', async () => {
    const chain = createFakeChain(config);
    chain.emit(400n, 'vault', 'DebtMinted', { user: ALICE, amount: 1_000n * ONE });
    chain.emit(400n, 'vault', 'DebtMinted', { user: CAROL, amount: 1_000n * ONE });
    chain.emit(500n, 'vault', 'DebtMinted', { user: BOB, amount: 1n * ONE });
    chain.head = 2_000n;
    await indexLedger(chain, store, config, createIndexerMemory(), () => NOW);
    const { rows } = await readStandings({ config, store });
    expect(rows.map((row) => [row.rank, row.address.toLowerCase()])).toEqual([
      [1, ALICE.toLowerCase()],
      [1, CAROL.toLowerCase()],
      [3, BOB.toLowerCase()],
    ]);
  });

  it('writes CSV with a header and one line per wallet', async () => {
    await indexTo(2_000n);
    const standings = await readStandings({ config, store });
    const lines = standingsToCsv(standings).split('\n');
    expect(lines[0]).toBe('rank,address,borrow,pool,liquidity,waiting,referralBonus,referralIncome,total');
    expect(lines).toHaveLength(standings.rows.length + 2);
    expect(lines[lines.length - 1]).toBe('');
    const first = standings.rows[0];
    expect(lines[1]).toBe(
      `1,${first.address},${first.borrow},${first.pool},${first.liquidity},${first.waiting},${first.referralBonus},${first.referralIncome},${first.total}`
    );
    for (const line of lines.slice(1, -1)) expect(line).toMatch(/^\d+,0x[0-9a-fA-F]{40}(,\d+\.\d{2}){7}$/);
  });

  it('gives the same standings at the end and long after it: nothing accrues past the end', async () => {
    await indexTo(701n);
    const atEnd = await readStandings({ config, store });
    store = createMemoryLedgerStore();
    await indexTo(2_000n);
    const later = await readStandings({ config, store });
    expect(later.rows).toEqual(atEnd.rows);
    // Alice's mint at block 800 came after the end and earned nothing.
    expect(later.asOfBlock).toBe('2000');
  });

  it('exports a running program too', async () => {
    await indexTo(600n);
    const standings = await readStandings({ config, store });
    expect(standings).toMatchObject({ final: false, asOfBlock: '600', asOfTimestamp: testBlockTime(600n) });
    expect(standings.rows).toHaveLength(3);
  });

  it('refuses to export a state that is absent, being recomputed or of another configuration', async () => {
    await expect(readStandings({ config, store })).rejects.toThrow('no finished state');
    store.raw.meta = encodeMeta(genesisMeta(config, []));
    await expect(readStandings({ config, store })).rejects.toThrow('no finished state');
    await indexTo(2_000n);
    await expect(readStandings({ config: testConfig({ pointsEndTimestamp: END + 1 }), store })).rejects.toThrow('no finished state');
    await expect(readStandings({ config: testConfig(), store })).rejects.toThrow('no finished state');
  });

  it('refuses a state that moved, or lost records, during the read', async () => {
    await indexTo(600n);
    const loadAccounts = store.loadAccounts.bind(store);
    store.loadAccounts = async () => {
      const accounts = await loadAccounts();
      const meta = await store.readMeta();
      if (meta !== undefined) store.raw.meta = encodeMeta({ ...meta, stateId: 'ffffffffffffffff' });
      return accounts;
    };
    await expect(readStandings({ config, store })).rejects.toThrow('run the export again');
    store.loadAccounts = loadAccounts;
    store.raw.accounts.delete(ALICE.toLowerCase());
    await expect(readStandings({ config, store })).rejects.toThrow('run the export again');
  });
});
