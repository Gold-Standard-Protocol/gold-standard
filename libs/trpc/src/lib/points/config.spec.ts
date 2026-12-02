import { parseLedgerConfig } from '../ledger/env';
import { ledgerFingerprint } from '../ledger/meta';
import { TEST_LIQUIDITY, testConfig } from '../ledger/testSupport';

const VAULT = '0x5FbDB2315678afecb367f032d93F642f64180aa3';
const POOL = '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512';
const onEnv = {
  SEPOLIA_RPC_URL: 'https://rpc.example.org/v1',
  GOLD_VAULT_ADDRESS: VAULT,
  GOLD_VAULT_DEPLOY_BLOCK: '100',
  INDEXER_CHAIN_ID: '1',
  LEDGER_START_TIMESTAMP: '1800000000',
  LEDGER_STABILITY_POOL_ADDRESS: POOL.toLowerCase(),
};

describe('parseLedgerConfig: LEDGER_POINTS_END_TIMESTAMP', () => {
  const endOf = (raw: string | undefined): number | undefined => {
    const result = parseLedgerConfig({ ...onEnv, LEDGER_POINTS_END_TIMESTAMP: raw });
    if (!result.ok) throw new Error('expected a usable configuration');
    return result.config.pointsEndTimestamp;
  };

  it('leaves the configuration exactly as it was when unset or blank', () => {
    const endless = parseLedgerConfig(onEnv);
    for (const raw of [undefined, '', '   ']) {
      const result = parseLedgerConfig({ ...onEnv, LEDGER_POINTS_END_TIMESTAMP: raw });
      expect(result).toEqual(endless);
      expect(result.ok && 'pointsEndTimestamp' in result.config).toBe(false);
    }
  });

  it('takes whole unix seconds after the start, up to the upper bound', () => {
    expect(endOf('1800000001')).toBe(1_800_000_001);
    expect(endOf(' 1807776000 ')).toBe(1_807_776_000);
    expect(endOf('4102444800')).toBe(4_102_444_800);
  });

  it.each(['1800000000', '1799999999', '0', '-1', '1807776000.5', '1e10', 'never', '0x6bc0b100', '4102444801', '18000000000000000000000'])(
    'is dormant with a reason for the end %p',
    (raw) => {
      const result = parseLedgerConfig({ ...onEnv, LEDGER_POINTS_END_TIMESTAMP: raw });
      if (result.ok || !('reason' in result)) throw new Error('expected a dormant result with a reason');
      expect(result.reason).toContain('LEDGER_POINTS_END_TIMESTAMP');
      expect(result.reason).toContain('after LEDGER_START_TIMESTAMP (1800000000)');
    }
  );

  it('has no switch of its own: the program is configured whenever the ledger is', () => {
    expect(parseLedgerConfig({ ...onEnv, POINTS_START_TIMESTAMP: '1700000000', POINTS_ENABLED: 'false' })).toEqual(parseLedgerConfig(onEnv));
  });
});

describe('ledger fingerprint and the points schedule', () => {
  const config = testConfig();

  it('includes the program end, and is unchanged for a program with none', () => {
    expect(ledgerFingerprint(testConfig({ pointsEndTimestamp: undefined }))).toBe(ledgerFingerprint(config));
    const end = config.startTimestamp + 90 * 86_400;
    const ending = ledgerFingerprint(testConfig({ pointsEndTimestamp: end }));
    expect(ending).not.toBe(ledgerFingerprint(config));
    expect(ledgerFingerprint(testConfig({ pointsEndTimestamp: end }))).toBe(ending);
    expect(ledgerFingerprint(testConfig({ pointsEndTimestamp: end + 1 }))).not.toBe(ending);
  });

  it('includes every weight, so a change of schedule recomputes the stored state', () => {
    const base = ledgerFingerprint(config);
    const withLiquidity = ledgerFingerprint(testConfig({ liquidity: TEST_LIQUIDITY }));
    const fingerprintUnder = (overrides: Record<string, unknown>, liquidity = false): string => {
      let result = '';
      jest.isolateModules(() => {
        jest.doMock('./programConfig', () => ({ ...jest.requireActual('./programConfig'), ...overrides }));
        const meta = jest.requireActual('../ledger/meta') as typeof import('../ledger/meta');
        result = meta.ledgerFingerprint(liquidity ? testConfig({ liquidity: TEST_LIQUIDITY }) : config);
      });
      jest.dontMock('./programConfig');
      return result;
    };
    expect(fingerprintUnder({})).toBe(base);
    expect(fingerprintUnder({ BORROW_POINTS_PER_GSUSD_DAY: 2n })).not.toBe(base);
    expect(fingerprintUnder({ POOL_POINTS_PER_GSUSD_DAY: 3n })).not.toBe(base);
    expect(fingerprintUnder({ LIQUIDITY_POINTS_PER_DOLLAR_DAY: 6n })).not.toBe(base);
    expect(fingerprintUnder({ LIQUIDITY_POINTS_PER_DOLLAR_DAY: 6n }, true)).not.toBe(withLiquidity);
    // The referral rates are applied when a score is read: changing them recomputes nothing.
    expect(fingerprintUnder({ REFERRER_SHARE_BPS: 2_000n, REFERRED_BONUS_BPS: 0n, LEADERBOARD_SIZE: 10 })).toBe(base);
  });
});
