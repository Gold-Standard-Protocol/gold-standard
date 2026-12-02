import { buildReferralMessage } from '@goldstandard/models';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { encodeMeta } from '../ledger/codec';
import { encodeLeaderboard } from '../points/codec';
import { POINTS_MEMO_MS } from '../points/limits';
import { createMemoryLedgerStore } from '../ledger/memoryStore';
import { genesisMeta } from '../ledger/meta';
import { RAW_PER_POINT } from '../points/programConfig';
import type { PointsRuntime } from '../points/runtime';
import { createFakeChain, testConfig } from '../ledger/testSupport';

let runtime: PointsRuntime | undefined;
const getPointsRuntime = jest.fn(() => runtime);
jest.mock('../points/runtime', () => ({ getPointsRuntime: () => getPointsRuntime() }));

import { pointsRouter } from './points';

const config = testConfig();
const CHAIN = config.chainId as 11155111;
const WALLET = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const caller = pointsRouter.createCaller({});

describe('pointsRouter', () => {
  let now = 1_900_000_000_000;
  let clock: jest.SpyInstance;
  let info: jest.SpyInstance;
  let store: ReturnType<typeof createMemoryLedgerStore>;

  const install = (): void => {
    store.raw.meta = encodeMeta({ ...genesisMeta(config, []), cursor: '500', asOfTimestamp: 1_899_999_900, syncedAt: String(now) });
    store.raw.leaderboard = encodeLeaderboard({
      asOfBlock: 500n,
      asOfTimestamp: 1_899_999_900,
      participants: 1,
      entries: [{ a: WALLET.toLowerCase(), raw: RAW_PER_POINT * 3n }],
    });
  };

  beforeEach(() => {
    // Each case starts past the previous one's memo.
    now += POINTS_MEMO_MS * 10;
    clock = jest.spyOn(Date, 'now').mockImplementation(() => now);
    info = jest.spyOn(console, 'info').mockImplementation(() => undefined);
    store = createMemoryLedgerStore();
    runtime = { config, store, client: createFakeChain(config), chainVerifications: { take: () => true } };
  });

  afterEach(() => {
    clock.mockRestore();
    info.mockRestore();
  });

  describe('while the program is off', () => {
    beforeEach(() => {
      runtime = undefined;
    });

    it('answers disabled from every procedure', async () => {
      expect(await caller.leaderboard({ chainId: CHAIN })).toEqual({ status: 'disabled' });
      expect(await caller.account({ chainId: CHAIN, address: WALLET })).toEqual({ status: 'disabled' });
      expect(
        await caller.bindReferral({ chainId: CHAIN, wallet: WALLET, referrer: config.vault, issuedAt: 1_900_000_000, signature: `0x${'ab'.repeat(65)}` })
      ).toEqual({ status: 'rejected', reason: 'disabled' });
    });
  });

  describe('leaderboard', () => {
    it('answers ok from a fresh index', async () => {
      install();
      const answer = await caller.leaderboard({ chainId: CHAIN });
      expect(answer).toMatchObject({
        status: 'ok',
        asOfBlock: '500',
        participants: 1,
        entries: [{ rank: 1, address: WALLET, points: '3.00' }],
      });
    });

    it('answers unavailable with the program while nothing is indexed', async () => {
      const answer = await caller.leaderboard({ chainId: CHAIN });
      expect(answer.status).toBe('unavailable');
      expect(answer).toHaveProperty('program.startTimestamp', config.startTimestamp);
    });

    it('shares one read between callers for the memo time, then reads again', async () => {
      install();
      const read = jest.spyOn(store, 'readLeaderboard');
      await Promise.all([caller.leaderboard({ chainId: CHAIN }), caller.leaderboard({ chainId: CHAIN })]);
      now += POINTS_MEMO_MS - 1;
      await caller.leaderboard({ chainId: CHAIN });
      expect(read).toHaveBeenCalledTimes(1);
      now += 1;
      await caller.leaderboard({ chainId: CHAIN });
      expect(read).toHaveBeenCalledTimes(2);
    });

    it('refuses an unsupported chain id as a client fault', async () => {
      await expect(caller.leaderboard({ chainId: 5 as unknown as 1 })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    });
  });

  describe('account', () => {
    it('answers ok with zeros for a wallet the index has not seen', async () => {
      install();
      expect(await caller.account({ chainId: CHAIN, address: WALLET.toLowerCase() })).toMatchObject({
        status: 'ok',
        address: WALLET,
        points: { total: '0.00' },
        referral: { referrer: null, referredWallets: 0 },
      });
    });

    it('answers unavailable while nothing is indexed', async () => {
      expect(await caller.account({ chainId: CHAIN, address: WALLET })).toEqual({ status: 'unavailable' });
    });

    it('refuses a malformed address as a client fault', async () => {
      await expect(caller.account({ chainId: CHAIN, address: '0x1234' })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    });
  });

  describe('bindReferral', () => {
    const account = privateKeyToAccount(generatePrivateKey());
    const referrer = privateKeyToAccount(generatePrivateKey()).address;
    const issuedAt = (): number => Math.floor(now / 1000);
    const request = async () => ({
      chainId: CHAIN,
      wallet: account.address,
      referrer,
      issuedAt: issuedAt(),
      signature: await account.signMessage({
        message: buildReferralMessage({ wallet: account.address, referrer, chainId: CHAIN, vault: config.vault, issuedAt: issuedAt() }),
      }),
    });

    it('binds, journals one line through console.info and shows the binding on the account', async () => {
      install();
      const result = await caller.bindReferral(await request());
      expect(result).toEqual({ status: 'bound', referrer: referrer.toLowerCase(), boundAt: issuedAt() });
      expect(info).toHaveBeenCalledTimes(1);
      expect(JSON.parse(String(info.mock.calls[0][0]))).toMatchObject({ event: 'points.referral.bound', wallet: account.address.toLowerCase() });
      expect(await caller.account({ chainId: CHAIN, address: account.address })).toMatchObject({
        status: 'ok',
        referral: { referrer, boundAt: issuedAt() },
      });
    });

    it('answers already-bound on a second request', async () => {
      await caller.bindReferral(await request());
      expect(await caller.bindReferral(await request())).toMatchObject({ status: 'already-bound' });
    });

    it('returns a rejection as a value', async () => {
      expect(await caller.bindReferral({ ...(await request()), referrer: account.address })).toEqual({
        status: 'rejected',
        reason: 'self-referral',
      });
    });

    it('throws INTERNAL_SERVER_ERROR when Redis fails', async () => {
      store.readBinding = async () => {
        throw new Error('Connection is closed.');
      };
      await expect(caller.bindReferral(await request())).rejects.toMatchObject({ code: 'INTERNAL_SERVER_ERROR' });
    });

    it('refuses an oversized signature before any work', async () => {
      const read = jest.spyOn(store, 'readBinding');
      await expect(
        caller.bindReferral({ ...(await request()), signature: `0x${'ab'.repeat(1_301)}` })
      ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
      expect(read).not.toHaveBeenCalled();
    });
  });
});
