import { TRPCError } from '@trpc/server';
import { buildReferralMessage } from '@goldstandard/models';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import type { Address, Hex } from 'viem';
import { encodeMeta } from '../ledger/codec';
import { MAX_REFERRAL_BINDINGS, REFERRAL_MAX_AGE_SECONDS, REFERRAL_MAX_FUTURE_SKEW_SECONDS } from './limits';
import { createMemoryLedgerStore } from '../ledger/memoryStore';
import type { MemoryLedgerStore } from '../ledger/memoryStore';
import { genesisMeta } from '../ledger/meta';
import { bindReferral } from './referral';
import type { BindReferralDeps, BindReferralInput } from './referral';
import { testConfig } from '../ledger/testSupport';
import { createWindowBudget } from './windowBudget';

const config = testConfig();
const NOW_SECONDS = 1_900_000_000;
// Keys made for this run only; nothing here is a real account.
const walletAccount = privateKeyToAccount(generatePrivateKey());
const referrerAccount = privateKeyToAccount(generatePrivateKey());
const strangerAccount = privateKeyToAccount(generatePrivateKey());
const WALLET = walletAccount.address;
const REFERRER = referrerAccount.address;
const SAFE: Address = '0x00000000000000000000000000000000005afE00';
const CONTRACT_SIGNATURE: Hex = `0x${'ab'.repeat(130)}`;

const sign = (
  account: typeof walletAccount,
  fields: Partial<{ wallet: string; referrer: string; chainId: number; vault: string; issuedAt: number }> = {}
): Promise<Hex> =>
  account.signMessage({
    message: buildReferralMessage({
      wallet: WALLET,
      referrer: REFERRER,
      chainId: config.chainId,
      vault: config.vault,
      issuedAt: NOW_SECONDS,
      ...fields,
    }),
  });

describe('bindReferral', () => {
  let store: MemoryLedgerStore;
  let verifyMessage: jest.Mock<Promise<boolean>, [{ address: Address; message: string; signature: Hex }]>;
  let lines: string[];
  let deps: BindReferralDeps;
  let takes: number;

  const input = async (overrides: Partial<BindReferralInput> = {}): Promise<BindReferralInput> => ({
    chainId: config.chainId,
    wallet: WALLET,
    referrer: REFERRER,
    issuedAt: NOW_SECONDS,
    signature: await sign(walletAccount),
    ...overrides,
  });

  beforeEach(() => {
    store = createMemoryLedgerStore();
    verifyMessage = jest.fn<Promise<boolean>, [{ address: Address; message: string; signature: Hex }]>(async () => false);
    lines = [];
    takes = 0;
    deps = {
      config,
      store,
      client: { verifyMessage },
      chainVerifications: {
        take: () => {
          takes += 1;
          return true;
        },
      },
      now: () => NOW_SECONDS * 1000 + 250,
      log: (line) => lines.push(line),
    };
  });

  it('binds on an ordinary wallet signature without any RPC call', async () => {
    const result = await bindReferral(await input(), deps);
    expect(result).toEqual({ status: 'bound', referrer: REFERRER.toLowerCase(), boundAt: NOW_SECONDS });
    expect(verifyMessage).not.toHaveBeenCalled();
    expect(store.raw.referrals.get(WALLET.toLowerCase())).toBe(`{"r":"${REFERRER.toLowerCase()}","t":${NOW_SECONDS}}`);
  });

  it('writes one self-proving journal line per accepted binding', async () => {
    const request = await input();
    await bindReferral(request, deps);
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toEqual({
      event: 'points.referral.bound',
      chainId: config.chainId,
      vault: config.vault.toLowerCase(),
      wallet: WALLET.toLowerCase(),
      referrer: REFERRER.toLowerCase(),
      boundAt: NOW_SECONDS,
      issuedAt: NOW_SECONDS,
      signature: request.signature,
    });
    expect(lines[0]).not.toContain('\n');
  });

  it('binds a contract wallet through the chain client (ERC-1271)', async () => {
    verifyMessage.mockResolvedValue(true);
    const result = await bindReferral(await input({ wallet: SAFE, signature: CONTRACT_SIGNATURE }), deps);
    expect(result.status).toBe('bound');
    expect(verifyMessage).toHaveBeenCalledTimes(1);
    expect(verifyMessage).toHaveBeenCalledWith({
      address: SAFE,
      message: buildReferralMessage({ wallet: SAFE, referrer: REFERRER, chainId: config.chainId, vault: config.vault, issuedAt: NOW_SECONDS }),
      signature: CONTRACT_SIGNATURE,
    });
  });

  it('puts the binding time ahead of everything the index has settled', async () => {
    store.raw.meta = encodeMeta({ ...genesisMeta(config, []), cursor: '500', asOfTimestamp: NOW_SECONDS + 40 });
    const ahead = await bindReferral(await input(), deps);
    expect(ahead).toMatchObject({ status: 'bound', boundAt: NOW_SECONDS + 41 });

    store.raw.referrals.clear();
    store.raw.meta = encodeMeta({ ...genesisMeta(config, []), cursor: '500', asOfTimestamp: NOW_SECONDS - 900 });
    expect(await bindReferral(await input(), deps)).toMatchObject({ status: 'bound', boundAt: NOW_SECONDS });
  });

  describe('rejections', () => {
    it('disabled while the program is off, touching nothing', async () => {
      const off: BindReferralDeps = { ...deps, config: undefined };
      store.readBinding = jest.fn(async () => undefined);
      expect(await bindReferral(await input(), off)).toEqual({ status: 'rejected', reason: 'disabled' });
      expect(store.readBinding).not.toHaveBeenCalled();
    });

    it('wrong-chain for a request naming another chain', async () => {
      const signature = await sign(walletAccount, { chainId: 1 });
      expect(await bindReferral(await input({ chainId: 1, signature }), deps)).toEqual({ status: 'rejected', reason: 'wrong-chain' });
    });

    it('self-referral, whatever the letter case', async () => {
      const result = await bindReferral(await input({ referrer: WALLET.toLowerCase() as Address }), deps);
      expect(result).toEqual({ status: 'rejected', reason: 'self-referral' });
    });

    it('invalid-referrer for the zero address', async () => {
      const referrer: Address = '0x0000000000000000000000000000000000000000';
      const signature = await sign(walletAccount, { referrer });
      expect(await bindReferral(await input({ referrer, signature }), deps)).toEqual({ status: 'rejected', reason: 'invalid-referrer' });
    });

    it('expired for a message older than a day or too far in the future', async () => {
      const tooOld = NOW_SECONDS - REFERRAL_MAX_AGE_SECONDS - 1;
      const tooNew = NOW_SECONDS + REFERRAL_MAX_FUTURE_SKEW_SECONDS + 1;
      for (const issuedAt of [tooOld, tooNew]) {
        const signature = await sign(walletAccount, { issuedAt });
        expect(await bindReferral(await input({ issuedAt, signature }), deps)).toEqual({ status: 'rejected', reason: 'expired' });
      }
      expect(store.raw.referrals.size).toBe(0);
    });

    it('accepts a message at either edge of the window', async () => {
      const oldest = NOW_SECONDS - REFERRAL_MAX_AGE_SECONDS;
      const signature = await sign(walletAccount, { issuedAt: oldest });
      expect((await bindReferral(await input({ issuedAt: oldest, signature }), deps)).status).toBe('bound');
      store.raw.referrals.clear();
      const newest = NOW_SECONDS + REFERRAL_MAX_FUTURE_SKEW_SECONDS;
      const later = await sign(walletAccount, { issuedAt: newest });
      expect((await bindReferral(await input({ issuedAt: newest, signature: later }), deps)).status).toBe('bound');
    });

    it('bad-signature for a signature by another key', async () => {
      const signature = await sign(strangerAccount);
      expect(await bindReferral(await input({ signature }), deps)).toEqual({ status: 'rejected', reason: 'bad-signature' });
      expect(verifyMessage).toHaveBeenCalledTimes(1);
      expect(store.raw.referrals.size).toBe(0);
      expect(lines).toEqual([]);
    });

    it.each<[string, Partial<{ referrer: string; chainId: number; vault: string; issuedAt: number }>]>([
      ['another referrer', { referrer: strangerAccount.address }],
      ['another deployment', { vault: '0x00000000000000000000000000000000000000dD' }],
      ['another issue time', { issuedAt: NOW_SECONDS - 5 }],
      ['another chain', { chainId: 1 }],
    ])('bad-signature when the wallet signed %s than the request names', async (_name, signedFields) => {
      const signature = await sign(walletAccount, signedFields);
      expect(await bindReferral(await input({ signature }), deps)).toEqual({ status: 'rejected', reason: 'bad-signature' });
    });

    it('bad-signature for a malformed signature that cannot be recovered', async () => {
      const signature: Hex = `0x${'00'.repeat(65)}`;
      expect(await bindReferral(await input({ signature }), deps)).toEqual({ status: 'rejected', reason: 'bad-signature' });
    });

    it('cycle when the referrer is itself bound to this wallet', async () => {
      await store.bind(REFERRER.toLowerCase(), { referrer: WALLET, boundAt: 5 }, MAX_REFERRAL_BINDINGS);
      expect(await bindReferral(await input(), deps)).toEqual({ status: 'rejected', reason: 'cycle' });
    });

    it('cycle for one of two wallets that name each other at the same moment', async () => {
      const first = input();
      const second = input({
        wallet: REFERRER,
        referrer: WALLET,
        signature: await sign(referrerAccount, { wallet: REFERRER, referrer: WALLET }),
      });
      const results = await Promise.all([bindReferral(await first, deps), bindReferral(await second, deps)]);
      expect(results.map((result) => result.status).sort()).toEqual(['bound', 'rejected']);
      expect(results.find((result) => result.status === 'rejected')).toEqual({ status: 'rejected', reason: 'cycle' });
      expect(store.raw.referrals.size).toBe(1);
      expect(lines).toHaveLength(1);
    });

    it('capacity when the store is full', async () => {
      store.bind = async () => ({ outcome: 'full' });
      expect(await bindReferral(await input(), deps)).toEqual({ status: 'rejected', reason: 'capacity' });
      expect(lines).toEqual([]);
    });
  });

  describe('the allowance of signature checks through the RPC endpoint', () => {
    it('is not touched by a request that ends before that check', async () => {
      await bindReferral(await input(), deps);
      await bindReferral(await input(), deps);
      await bindReferral(await input({ chainId: 1 }), deps);
      await bindReferral(await input({ issuedAt: NOW_SECONDS - REFERRAL_MAX_AGE_SECONDS - 1 }), deps);
      await bindReferral(await input({ referrer: WALLET }), deps);
      expect(takes).toBe(0);
      expect(verifyMessage).not.toHaveBeenCalled();
    });

    it('is taken once by a signature that needs the chain', async () => {
      verifyMessage.mockResolvedValue(true);
      await bindReferral(await input({ wallet: SAFE, signature: CONTRACT_SIGNATURE }), deps);
      expect(takes).toBe(1);
    });

    it('answers busy, without asking the chain, once it is spent, and still binds ordinary wallets', async () => {
      verifyMessage.mockResolvedValue(true);
      deps.chainVerifications = createWindowBudget(1, 60_000, deps.now);
      const other: Address = '0x00000000000000000000000000000000005aFe01';
      expect((await bindReferral(await input({ wallet: SAFE, signature: CONTRACT_SIGNATURE }), deps)).status).toBe('bound');
      expect(await bindReferral(await input({ wallet: other, signature: CONTRACT_SIGNATURE }), deps)).toEqual({
        status: 'rejected',
        reason: 'busy',
      });
      expect(verifyMessage).toHaveBeenCalledTimes(1);
      expect(store.raw.referrals.has(other.toLowerCase())).toBe(false);
      expect((await bindReferral(await input(), deps)).status).toBe('bound');
    });
  });

  describe('a wallet binds once', () => {
    it('answers already-bound, unchanged, on a second request, with no signature work', async () => {
      await bindReferral(await input(), deps);
      const again = await bindReferral(await input({ signature: `0x${'11'.repeat(65)}` }), deps);
      expect(again).toEqual({ status: 'already-bound', referrer: REFERRER.toLowerCase(), boundAt: NOW_SECONDS });
      expect(verifyMessage).not.toHaveBeenCalled();
      expect(lines).toHaveLength(1);
    });

    it('cannot be changed to another referrer, even with a valid signature', async () => {
      await bindReferral(await input(), deps);
      const other = strangerAccount.address;
      const signature = await sign(walletAccount, { referrer: other });
      const result = await bindReferral(await input({ referrer: other, signature }), deps);
      expect(result).toEqual({ status: 'already-bound', referrer: REFERRER.toLowerCase(), boundAt: NOW_SECONDS });
      expect(store.raw.referrals.get(WALLET.toLowerCase())).toContain(REFERRER.toLowerCase());
    });

    it('answers already-bound with the stored value when another request won the race', async () => {
      const bind = store.bind;
      store.bind = async (wallet, binding, cap) => {
        await bind(wallet, { referrer: strangerAccount.address, boundAt: 77 }, cap);
        return bind(wallet, binding, cap);
      };
      const result = await bindReferral(await input(), deps);
      expect(result).toEqual({ status: 'already-bound', referrer: strangerAccount.address.toLowerCase(), boundAt: 77 });
      expect(lines).toEqual([]);
    });
  });

  describe('after the program end', () => {
    const END = NOW_SECONDS + 600;
    const programal = testConfig({ pointsEndTimestamp: END });
    const at = (seconds: number): BindReferralDeps => ({ ...deps, config: programal, now: () => seconds * 1000 });

    it('still binds one second before the end', async () => {
      const issuedAt = END - 1;
      const request = await input({ issuedAt, signature: await sign(walletAccount, { issuedAt }) });
      expect(await bindReferral(request, at(END - 1))).toEqual({ status: 'bound', referrer: REFERRER.toLowerCase(), boundAt: END - 1 });
    });

    it.each([0, 1, 86_400 * 400])('is refused as ended %p seconds after the end, before any store or signature work', async (after) => {
      const issuedAt = END + after;
      const request = await input({ issuedAt, signature: await sign(walletAccount, { issuedAt }) });
      const reads = jest.spyOn(store, 'readBinding');
      expect(await bindReferral(request, at(END + after))).toEqual({ status: 'rejected', reason: 'ended' });
      expect(reads).not.toHaveBeenCalled();
      expect(verifyMessage).not.toHaveBeenCalled();
      expect(takes).toBe(0);
      expect(store.raw.referrals.size).toBe(0);
      expect(lines).toEqual([]);
    });

    it('answers ended, not already bound, for a wallet that bound during the program', async () => {
      expect((await bindReferral(await input(), { ...deps, config: programal })).status).toBe('bound');
      const issuedAt = END + 5;
      const request = await input({ issuedAt, signature: await sign(walletAccount, { issuedAt }) });
      expect(await bindReferral(request, at(END + 5))).toEqual({ status: 'rejected', reason: 'ended' });
      expect(store.raw.referrals.size).toBe(1);
    });

    it('is refused as ended when the binding could only begin at the end', async () => {
      // The index is already settled to the last second of the program, so the binding would start at the end.
      store.raw.meta = encodeMeta({ ...genesisMeta(programal, []), cursor: '9', asOfTimestamp: END - 1 });
      const issuedAt = END - 2;
      const request = await input({ issuedAt, signature: await sign(walletAccount, { issuedAt }) });
      expect(await bindReferral(request, at(END - 2))).toEqual({ status: 'rejected', reason: 'ended' });
      expect(store.raw.referrals.size).toBe(0);
      expect(lines).toEqual([]);
    });

    it('never answers ended for a program with no end', async () => {
      const farFuture = NOW_SECONDS + 86_400 * 3_650;
      const request = await input({ issuedAt: farFuture, signature: await sign(walletAccount, { issuedAt: farFuture }) });
      expect((await bindReferral(request, { ...deps, now: () => farFuture * 1000 })).status).toBe('bound');
    });
  });

  describe('infrastructure failures', () => {
    const expectInternal = async (attempt: Promise<unknown>): Promise<TRPCError> => {
      const failure = await attempt.then(
        () => undefined,
        (error: unknown) => error
      );
      expect(failure).toBeInstanceOf(TRPCError);
      expect((failure as TRPCError).code).toBe('INTERNAL_SERVER_ERROR');
      return failure as TRPCError;
    };

    it('throws INTERNAL_SERVER_ERROR, not a rejection, when the RPC transport fails', async () => {
      verifyMessage.mockRejectedValue(new Error('HTTP request failed. URL: https://rpc.example.org/v1/secret-key'));
      const failure = await expectInternal(bindReferral(await input({ wallet: SAFE, signature: CONTRACT_SIGNATURE }), deps));
      expect(String(failure.cause?.message)).not.toContain('secret-key');
      expect(String(failure.cause?.message)).toContain('<redacted>');
      expect(store.raw.referrals.size).toBe(0);
    });

    it('throws INTERNAL_SERVER_ERROR when the store fails', async () => {
      store.readBinding = async () => {
        throw new Error('Connection is closed.');
      };
      await expectInternal(bindReferral(await input(), deps));
    });
  });
});
