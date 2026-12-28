import { decodeEntry, decodeHistoryLog, encodeEntry, HISTORY_EVENTS } from './entry';
import type { HistoryEntry } from './entry';
import { ALICE, BOB, GOLD, historyLog, RESERVE, VAULT } from './testSupport';
import { toEventSelector } from 'viem';

const sources = { vault: VAULT, reserve: RESERVE };
const at = { blockNumber: 1_200n, logIndex: 3 };
/** Worked out from the contracts' event signatures with cast, not with the code under test. */
const EVENT_SELECTORS = [
  '0xf1c0dd7e',
  '0x45892a46',
  '0x9b147abd',
  '0xe8b606ac',
  '0x1f0c6615',
  '0x4ae16e89',
  '0xd8066379',
];

describe('decodeHistoryLog', () => {
  it.each([
    ['CollateralDeposited', { user: ALICE, token: GOLD, amount: 5n }, { kind: 'deposit', amount: '5', token: GOLD, goldAmount: null }],
    ['CollateralWithdrawn', { user: ALICE, token: GOLD, amount: 4n }, { kind: 'withdraw', amount: '4', token: GOLD, goldAmount: null }],
    ['DebtMinted', { user: ALICE, amount: 9n }, { kind: 'mint', amount: '9', token: null, goldAmount: null }],
    ['DebtRepaid', { user: ALICE, amount: 8n }, { kind: 'repay', amount: '8', token: null, goldAmount: null }],
    [
      'Liquidated',
      { vaultOwner: ALICE, liquidator: BOB, debtRepaid: 7n, collateralSeized: 2n },
      { kind: 'liquidated', amount: '7', token: null, goldAmount: '2' },
    ],
    [
      'LiquidatedViaPool',
      { vaultOwner: ALICE, liquidator: BOB, debtRepaid: 6n, collateralSeized: 1n },
      { kind: 'liquidated', amount: '6', token: null, goldAmount: '1' },
    ],
  ])('reads %s from the vault', (eventName, args, expected) => {
    expect(decodeHistoryLog(historyLog(eventName, args, at), sources)).toEqual({
      ...expected,
      owner: ALICE,
      txHash: `0x${'4b0'.padStart(64, '0')}`,
      block: 1_200,
      logIndex: 3,
    });
  });

  it('reads a swap from the reserve', () => {
    const log = historyLog('Swapped', { redeemer: ALICE, token: GOLD, gsusdIn: 10n, goldOut: 3n }, { ...at, address: RESERVE.toLowerCase() });
    expect(decodeHistoryLog(log, sources)).toMatchObject({ owner: ALICE, kind: 'swap', amount: '10', token: GOLD, goldAmount: '3' });
  });

  // CollateralWithdrawn(token, to, amount) on the reserve has the topic of the vault's event.
  it('does not file a reserve withdrawal under the gold token', () => {
    const log = historyLog('CollateralWithdrawn', { user: GOLD, token: ALICE, amount: 5n }, { ...at, address: RESERVE });
    expect(decodeHistoryLog(log, sources)).toBeUndefined();
  });

  it('ignores a contract it does not follow', () => {
    const log = historyLog('DebtMinted', { user: ALICE, amount: 1n }, { ...at, address: BOB });
    expect(decodeHistoryLog(log, sources)).toBeUndefined();
    expect(decodeHistoryLog({ ...log, address: RESERVE }, { vault: VAULT, reserve: undefined })).toBeUndefined();
  });

  it.each([
    ['an amount that is missing', historyLog('DebtMinted', { user: ALICE }, at)],
    ['a wallet that is not an address', historyLog('DebtMinted', { user: 'alice', amount: 1n }, at)],
    ['a removed log', historyLog('DebtMinted', { user: ALICE, amount: 1n }, { ...at, removed: true })],
    ['a log with no transaction', historyLog('DebtMinted', { user: ALICE, amount: 1n }, { ...at, transactionHash: null })],
  ])('refuses %s', (_name, log) => {
    expect(() => decodeHistoryLog(log, sources)).toThrow(/log at block 1200 index 3/);
  });

  // Either list below changing means the stored history no longer matches: raise the version in historyKeyScope.
  it('follows the events and stores the form that version v1 of the index stands for', () => {
    expect(HISTORY_EVENTS.map((event) => toEventSelector(event).slice(0, 10))).toEqual(EVENT_SELECTORS);
  });
});

describe('the stored form', () => {
  const entry: HistoryEntry = {
    kind: 'deposit',
    amount: '650000000000000000',
    token: GOLD,
    goldAmount: null,
    txHash: `0x${'a'.repeat(64)}`,
    block: 1_200,
    logIndex: 3,
    timestamp: 1_795_778_147,
  };

  it('is the text version v1 of the index stands for', () => {
    expect(encodeEntry(entry)).toBe(
      `{"kind":"deposit","amount":"650000000000000000","token":"${GOLD}","goldAmount":null,"txHash":"0x${'a'.repeat(64)}","block":1200,"logIndex":3,"timestamp":1795778147}`
    );
  });

  it('reads back what it wrote, as the same text whatever the key order', () => {
    expect(decodeEntry(encodeEntry(entry))).toEqual(entry);
    const { kind, ...rest } = entry;
    expect(encodeEntry({ ...rest, kind })).toBe(encodeEntry(entry));
  });

  it.each(['{}', 'not json', encodeEntry({ ...entry, amount: '-1' }), encodeEntry({ ...entry, timestamp: 0 })])('refuses %s', (raw) => {
    expect(() => decodeEntry(raw)).toThrow();
  });
});
