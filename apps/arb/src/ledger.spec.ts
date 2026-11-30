import { emptyLedger, ledgerFor, parseLedger, remainingUsd6, withFailure, withTrade } from './ledger';

describe('ledger', () => {
  it('adds a trade to the day and clears the run of failures', () => {
    const after = withTrade({ ...emptyLedger('2026-11-30'), failures: 2 }, 50_000_000n);
    expect(after).toEqual({ day: '2026-11-30', volumeUsd6: 50_000_000n, trades: 1, failures: 0 });
    expect(remainingUsd6(after, 300_000_000n)).toBe(250_000_000n);
    expect(remainingUsd6({ ...after, volumeUsd6: 400_000_000n }, 300_000_000n)).toBe(0n);
  });

  it('starts the volume again on a new day and keeps the run of failures', () => {
    const yesterday = { day: '2026-11-29', volumeUsd6: 300_000_000n, trades: 4, failures: 2 };
    expect(ledgerFor(yesterday, '2026-11-30')).toEqual({ day: '2026-11-30', volumeUsd6: 0n, trades: 0, failures: 2 });
    expect(ledgerFor(yesterday, '2026-11-29')).toBe(yesterday);
    expect(ledgerFor(undefined, '2026-11-30')).toEqual(emptyLedger('2026-11-30'));
    expect(withFailure(yesterday).failures).toBe(3);
  });

  it('reads back what it wrote and refuses a file it cannot trust', () => {
    expect(parseLedger('{"day":"2026-11-30","volumeUsd6":"125000000","trades":2,"failures":0}')).toEqual({
      day: '2026-11-30',
      volumeUsd6: 125_000_000n,
      trades: 2,
      failures: 0,
    });
    expect(() => parseLedger('{"day":"2026-11-30","volumeUsd6":125000000,"trades":2,"failures":0}')).toThrow('volume');
    expect(() => parseLedger('{"volumeUsd6":"1","trades":2,"failures":0}')).toThrow('day');
    expect(() => parseLedger('{"day":"2026-11-30","volumeUsd6":"1","trades":-1,"failures":0}')).toThrow('trade count');
  });
});
