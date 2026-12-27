import { newAccount } from '../ledger/account';
import type { LedgerAccount } from '../ledger/account';
import { decodeAccount, encodeAccount } from '../ledger/codec';
import {
  decodeBinding,
  decodeLeaderboard,
  decodeRefIncome,
  encodeBinding,
  encodeLeaderboard,
  encodeRefIncome,
} from './codec';

const ADDRESS = '0x00000000000000000000000000000000000000aa';
const HUGE = 2n ** 200n + 12_345n;

describe('points codec round trips', () => {
  it('account with points accumulators, and stores nothing new for an account without them', () => {
    const scored: LedgerAccount = {
      ...newAccount(1_800_000_000),
      debt: 5n,
      debtRaw: 9n,
      points: { borrowRaw: HUGE, poolRaw: HUGE + 1n, liquidityRaw: HUGE + 2n, waitingRaw: HUGE + 4n, boundRaw: HUGE + 3n },
    };
    expect(decodeAccount(encodeAccount(scored))).toEqual(scored);
    expect(Object.keys(JSON.parse(encodeAccount(scored)) as object).sort()).toEqual(
      ['b', 'd', 'p', 'pb', 'pl', 'pp', 'pr', 'pw', 's', 'se', 'sp', 'ss', 't'].sort()
    );
    const plain = JSON.parse(encodeAccount(newAccount(5))) as object;
    expect(Object.keys(plain)).toEqual(['d', 's', 'sp', 'ss', 'se', 'b', 'p', 't']);
    // A record written before the program existed reads as one with no points.
    expect(decodeAccount('{"d":"1","s":"0","sp":"0","ss":"0","se":"0","b":"2","p":"3","t":5}')?.points).toEqual({
      borrowRaw: 0n,
      poolRaw: 0n,
      liquidityRaw: 0n,
      waitingRaw: 0n,
      boundRaw: 0n,
    });
  });

  it('keeps the ledger figures and the points accumulators in separate fields', () => {
    const record: LedgerAccount = {
      ...newAccount(7),
      poolRaw: 11n,
      liquidityRaw: 13n,
      waitingRaw: 23n,
      points: { borrowRaw: 0n, poolRaw: 17n, liquidityRaw: 19n, waitingRaw: 29n, boundRaw: 0n },
    };
    expect(JSON.parse(encodeAccount(record))).toMatchObject({ p: '11', lr: '13', wr: '23', pp: '17', pl: '19', pw: '29' });
  });

  it('binding, stored lowercase', () => {
    const encoded = encodeBinding({ referrer: '0x00000000000000000000000000000000000000AA', boundAt: 99 });
    expect(encoded).toBe(`{"r":"${ADDRESS}","t":99}`);
    expect(decodeBinding(encoded)).toEqual({ referrer: ADDRESS, boundAt: 99 });
  });

  it('referrer income', () => {
    expect(decodeRefIncome(encodeRefIncome({ raw: HUGE, n: 4 }))).toEqual({ raw: HUGE, n: 4 });
  });

  it('leaderboard', () => {
    const doc = { asOfBlock: 9n, asOfTimestamp: 5, participants: 2, entries: [{ a: ADDRESS, raw: HUGE }] };
    expect(decodeLeaderboard(encodeLeaderboard(doc))).toEqual(doc);
  });
});

describe('points codec rejects malformed values', () => {
  it('an account whose points accumulator is not a decimal', () => {
    expect(decodeAccount('{"d":"1","s":"0","sp":"0","ss":"0","se":"0","b":"2","p":"3","t":5,"pb":"-1"}')).toBeUndefined();
    expect(decodeAccount('{"d":"1","s":"0","sp":"0","ss":"0","se":"0","b":"2","p":"3","t":5,"pr":7}')).toBeUndefined();
  });

  it('a binding with a checksummed, short or missing referrer, or a bad time', () => {
    expect(decodeBinding('{"r":"0x00000000000000000000000000000000000000AA","t":1}')).toBeUndefined();
    expect(decodeBinding('{"r":"0x1234","t":1}')).toBeUndefined();
    expect(decodeBinding('{"t":1}')).toBeUndefined();
    expect(decodeBinding(`{"r":"${ADDRESS}","t":"1"}`)).toBeUndefined();
    expect(decodeBinding(`{"r":"${ADDRESS}","t":1,"x":1}`)).toBeUndefined();
    expect(decodeBinding(null)).toBeUndefined();
    expect(decodeBinding('not json')).toBeUndefined();
  });

  it('referrer income with a bad amount or count', () => {
    expect(decodeRefIncome('{"raw":"x","n":1}')).toBeUndefined();
    expect(decodeRefIncome('{"raw":"1","n":1.5}')).toBeUndefined();
    expect(decodeRefIncome('{"raw":"1"}')).toBeUndefined();
  });

  it('a leaderboard with a bad entry or more than 100 entries', () => {
    const entry = { a: ADDRESS, raw: '1' };
    const doc = { asOfBlock: '1', asOfTimestamp: 1, participants: 1, entries: [entry] };
    expect(decodeLeaderboard(JSON.stringify(doc))).toBeDefined();
    expect(decodeLeaderboard(JSON.stringify({ ...doc, entries: [{ a: 'nobody', raw: '1' }] }))).toBeUndefined();
    expect(decodeLeaderboard(JSON.stringify({ ...doc, entries: [{ a: ADDRESS, raw: 1 }] }))).toBeUndefined();
    expect(decodeLeaderboard(JSON.stringify({ ...doc, entries: Array.from({ length: 101 }, () => entry) }))).toBeUndefined();
    expect(decodeLeaderboard(JSON.stringify({ ...doc, asOfBlock: 1 }))).toBeUndefined();
  });
});
