import { parseArbConfig } from './config';

const base = {
  ARB_RPC_URL: 'https://rpc.example/key',
  ARB_DEPLOYMENT_FILE: '/srv/mainnet.json',
  ARB_STATE_FILE: '/var/lib/arb/state.json',
  ARB_MARKET_POOL: '0xf153226e4e7c5e2e269bd2668509cfcc6b003c99',
};

describe('parseArbConfig', () => {
  it('prints only by default, with small caps', () => {
    expect(parseArbConfig(base)).toMatchObject({
      marketPool: '0xf153226e4e7C5e2E269Bd2668509cfcC6b003c99',
      execute: false,
      keyFile: undefined,
      address: undefined,
      fork: false,
      maxTradeUsd6: 100_000_000n,
      maxDayUsd6: 300_000_000n,
      minProfitUsd6: 500_000n,
      smallestTradeUsd6: 5_000_000n,
      slippagePpm: 1_000n,
      ratioFloorPpm: 2_000_000n,
      maxGasGwei: 5,
      pollSeconds: 60,
      telegram: undefined,
    });
  });

  it('refuses to execute without a key file', () => {
    expect(() => parseArbConfig({ ...base, ARB_EXECUTE: 'true' })).toThrow('ARB_KEY_FILE');
    expect(parseArbConfig({ ...base, ARB_EXECUTE: 'true', ARB_KEY_FILE: '/home/me/arb.key' }).execute).toBe(true);
    expect(() => parseArbConfig({ ...base, ARB_EXECUTE: 'yes' })).toThrow('true or false');
  });

  it('reads dollar amounts with up to two decimals and nothing looser', () => {
    const config = parseArbConfig({ ...base, ARB_MAX_TRADE_USD: '250', ARB_MAX_DAY_USD: '1000.5', ARB_MIN_PROFIT_USD: '0.05' });
    expect(config).toMatchObject({ maxTradeUsd6: 250_000_000n, maxDayUsd6: 1_000_500_000n, minProfitUsd6: 50_000n });
    for (const value of ['1e3', '-5', '1.234', '$5', '']) {
      if (value === '') continue;
      expect(() => parseArbConfig({ ...base, ARB_MIN_PROFIT_USD: value })).toThrow('ARB_MIN_PROFIT_USD');
    }
  });

  it('refuses a daily cap below the trade cap and a trade cap of zero', () => {
    expect(() => parseArbConfig({ ...base, ARB_MAX_TRADE_USD: '500' })).toThrow('ARB_MAX_DAY_USD');
    expect(() => parseArbConfig({ ...base, ARB_MAX_TRADE_USD: '0' })).toThrow('above zero');
    expect(() => parseArbConfig({ ...base, ARB_MIN_PROFIT_USD: '0' })).toThrow('ARB_MIN_PROFIT_USD must be above zero');
  });

  it('keeps the mint ratio floor well above the liquidation ratio', () => {
    expect(() => parseArbConfig({ ...base, ARB_MINT_RATIO_FLOOR: '1300000' })).toThrow('ARB_MINT_RATIO_FLOOR');
    expect(parseArbConfig({ ...base, ARB_MINT_RATIO_FLOOR: '2500000' }).ratioFloorPpm).toBe(2_500_000n);
  });

  it('takes plain http only for a fork on this machine', () => {
    expect(() => parseArbConfig({ ...base, ARB_RPC_URL: 'http://rpc.example' })).toThrow('https');
    expect(() => parseArbConfig({ ...base, ARB_RPC_URL: 'http://127.0.0.1:8547' })).toThrow('https');
    expect(parseArbConfig({ ...base, ARB_FORK: 'true', ARB_RPC_URL: 'http://127.0.0.1:8547' }).fork).toBe(true);
    expect(() => parseArbConfig({ ...base, ARB_FORK: 'true' })).toThrow('on this machine');
    expect(() => parseArbConfig({ ...base, ARB_RPC_URL: 'https://user:secret@rpc.example' })).toThrow('user name');
  });

  it('needs both Telegram values or neither', () => {
    expect(() => parseArbConfig({ ...base, TELEGRAM_CHAT_ID: '-100123' })).toThrow('together');
    const config = parseArbConfig({ ...base, TELEGRAM_CHAT_ID: '-100123', TELEGRAM_BOT_TOKEN: '123456789:AAAbbbCCCdddEEEfffGGGhhhIIIjjjKKKll' });
    expect(config.telegram?.chatId).toBe('-100123');
  });

  it.each(['ARB_RPC_URL', 'ARB_DEPLOYMENT_FILE', 'ARB_STATE_FILE', 'ARB_MARKET_POOL'])('refuses to start without %s', (name) => {
    expect(() => parseArbConfig({ ...base, [name]: ' ' })).toThrow(`${name} is not set`);
  });
});
