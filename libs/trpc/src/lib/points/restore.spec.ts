import { buildReferralMessage } from '@goldstandard/models';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import type { Address, Hex } from 'viem';
import { MAX_REFERRAL_BINDINGS, REFERRAL_MAX_AGE_SECONDS } from './limits';
import { createMemoryLedgerStore } from '../ledger/memoryStore';
import type { MemoryLedgerStore } from '../ledger/memoryStore';
import { bindReferral } from './referral';
import { restoreReferrals } from './restore';
import type { RestoreDeps } from './restore';
import { testConfig } from '../ledger/testSupport';
import { UNLIMITED_BUDGET } from './windowBudget';

const config = testConfig();
const ISSUED = 1_900_000_000;
// Keys made for this run only; nothing here is a real account.
const walletAccount = privateKeyToAccount(generatePrivateKey());
const otherAccount = privateKeyToAccount(generatePrivateKey());
const WALLET = walletAccount.address.toLowerCase();
const REFERRER = '0x00000000000000000000000000000000000000b2';
const SAFE = '0x00000000000000000000000000000000005afe00';

interface LineFields {
  chainId: number;
  vault: string;
  wallet: string;
  referrer: string;
  boundAt: number;
  issuedAt: number;
  signature: Hex;
}

const signedBy = (account: typeof walletAccount, fields: Partial<LineFields> = {}): Promise<Hex> =>
  account.signMessage({
    message: buildReferralMessage({
      wallet: fields.wallet ?? account.address,
      referrer: fields.referrer ?? REFERRER,
      chainId: fields.chainId ?? config.chainId,
      vault: fields.vault ?? config.vault,
      issuedAt: fields.issuedAt ?? ISSUED,
    }),
  });

const line = async (overrides: Partial<LineFields> = {}): Promise<string> =>
  JSON.stringify({
    event: 'points.referral.bound',
    chainId: config.chainId,
    vault: config.vault.toLowerCase(),
    wallet: WALLET,
    referrer: REFERRER,
    boundAt: ISSUED + 2,
    issuedAt: ISSUED,
    signature: await signedBy(walletAccount),
    ...overrides,
  });

describe('restoreReferrals', () => {
  let store: MemoryLedgerStore;
  let verifyMessage: jest.Mock<Promise<boolean>, [{ address: Address; message: string; signature: Hex }]>;
  let logged: string[];
  let deps: RestoreDeps;

  beforeEach(() => {
    store = createMemoryLedgerStore();
    verifyMessage = jest.fn<Promise<boolean>, [{ address: Address; message: string; signature: Hex }]>(async () => false);
    logged = [];
    deps = { config, store, client: { verifyMessage }, log: (text) => logged.push(text) };
  });

  it('restores the line the API journals for an accepted binding, with its binding time', async () => {
    const live = createMemoryLedgerStore();
    const journal: string[] = [];
    await bindReferral(
      { chainId: config.chainId, wallet: walletAccount.address, referrer: REFERRER as Address, issuedAt: ISSUED, signature: await signedBy(walletAccount) },
      { config, store: live, client: { verifyMessage }, chainVerifications: UNLIMITED_BUDGET, now: () => (ISSUED + 30) * 1000, log: (text) => journal.push(text) }
    );
    const report = await restoreReferrals(journal, deps);
    expect(report).toMatchObject({ lines: 1, restored: 1, existing: 0 });
    expect(store.raw.referrals).toEqual(live.raw.referrals);
    expect(verifyMessage).not.toHaveBeenCalled();
  });

  it('ignores everything in the journal that is not a binding line', async () => {
    const report = await restoreReferrals(['Listening at http://127.0.0.1:3333', '', '{"event":"other"}', `  ${await line()}  `], deps);
    expect(report).toMatchObject({ lines: 1, restored: 1 });
  });

  it('skips a line whose signature was made by another key', async () => {
    const forged = await line({ signature: await signedBy(otherAccount, { wallet: WALLET }) });
    const report = await restoreReferrals([forged], deps);
    expect(report.restored).toBe(0);
    expect(report.skipped['bad-signature']).toBe(1);
    expect(store.raw.referrals.size).toBe(0);
    expect(logged).toEqual([`Skipped binding line 1 (${WALLET}): bad-signature`]);
  });

  it('skips a line whose referrer was edited after signing', async () => {
    const edited = await line({ referrer: '0x00000000000000000000000000000000000000c3' });
    expect((await restoreReferrals([edited], deps)).skipped['bad-signature']).toBe(1);
    expect(store.raw.referrals.size).toBe(0);
  });

  it('skips a line of another chain or another vault', async () => {
    const otherVault = '0x00000000000000000000000000000000000000dd';
    const lines = [
      await line({ chainId: 1, signature: await signedBy(walletAccount, { chainId: 1 }) }),
      await line({ vault: otherVault, signature: await signedBy(walletAccount, { vault: otherVault }) }),
    ];
    const report = await restoreReferrals(lines, deps);
    expect(report.skipped['other-deployment']).toBe(2);
    expect(store.raw.referrals.size).toBe(0);
  });

  it('skips a line whose binding time was moved outside what the API could have written', async () => {
    const lines = [
      await line({ boundAt: ISSUED - 86_400 * 30 }),
      await line({ boundAt: ISSUED + REFERRAL_MAX_AGE_SECONDS + 301 }),
    ];
    const report = await restoreReferrals(lines, deps);
    expect(report.skipped['bound-at-out-of-range']).toBe(2);
    expect(store.raw.referrals.size).toBe(0);
  });

  it('skips unreadable lines: a missing field, an uppercase key, an extra field, broken JSON', async () => {
    const good = JSON.parse(await line()) as Record<string, unknown>;
    const { signature: _signature, ...withoutSignature } = good;
    const lines = [
      JSON.stringify(withoutSignature),
      JSON.stringify({ ...good, wallet: walletAccount.address }),
      JSON.stringify({ ...good, extra: 1 }),
      '{"event":"points.referral.bound",',
    ];
    const report = await restoreReferrals(lines, deps);
    expect(report.skipped.unreadable).toBe(4);
    expect(store.raw.referrals.size).toBe(0);
  });

  it('skips a self referral and the zero address', async () => {
    const lines = [
      await line({ referrer: WALLET, signature: await signedBy(walletAccount, { referrer: WALLET }) }),
      await line({ referrer: `0x${'0'.repeat(40)}`, signature: await signedBy(walletAccount, { referrer: `0x${'0'.repeat(40)}` }) }),
    ];
    expect((await restoreReferrals(lines, deps)).skipped['invalid-referral']).toBe(2);
  });

  it('never replaces a binding that exists, and counts it', async () => {
    await store.bind(WALLET, { referrer: '0x00000000000000000000000000000000000000c3', boundAt: 5 }, MAX_REFERRAL_BINDINGS);
    const report = await restoreReferrals([await line()], deps);
    expect(report).toMatchObject({ restored: 0, existing: 1 });
    expect(store.raw.referrals.get(WALLET)).toContain('00c3');
  });

  it('keeps the cap and the cycle rule of a live binding', async () => {
    store.bind = async () => ({ outcome: 'full' });
    expect((await restoreReferrals([await line()], deps)).skipped.full).toBe(1);
    store.bind = async () => ({ outcome: 'cycle' });
    expect((await restoreReferrals([await line()], deps)).skipped.cycle).toBe(1);
  });

  it('verifies a contract wallet through the chain (ERC-1271)', async () => {
    const signature: Hex = `0x${'ab'.repeat(130)}`;
    const safeLine = await line({ wallet: SAFE, signature });
    expect((await restoreReferrals([safeLine], deps)).skipped['bad-signature']).toBe(1);
    verifyMessage.mockResolvedValue(true);
    expect((await restoreReferrals([safeLine], deps)).restored).toBe(1);
    expect(store.raw.referrals.has(SAFE)).toBe(true);
  });

  it('stops with a redacted message when the endpoint fails, keeping what was restored', async () => {
    verifyMessage.mockRejectedValue(new Error('HTTP request failed. URL: https://rpc.example.org/v1/secret-key'));
    const lines = [await line(), await line({ wallet: SAFE, signature: `0x${'ab'.repeat(130)}` })];
    const failure = await restoreReferrals(lines, deps).then(
      () => undefined,
      (error: unknown) => error
    );
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toContain('stopped at binding line 2');
    expect((failure as Error).message).not.toContain('secret-key');
    expect(store.raw.referrals.has(WALLET)).toBe(true);
  });
});

describe('restoreReferrals with a program end', () => {
  const END = ISSUED + 3_600;
  const programal = testConfig({ pointsEndTimestamp: END });
  let store: MemoryLedgerStore;
  let logged: string[];
  let deps: RestoreDeps;

  beforeEach(() => {
    store = createMemoryLedgerStore();
    logged = [];
    deps = { config: programal, store, client: { verifyMessage: async () => false }, log: (text) => logged.push(text) };
  });

  it('restores a binding made during the program, also when the restore runs long after the end', async () => {
    const report = await restoreReferrals([await line({ boundAt: END - 1 })], deps);
    expect(report).toMatchObject({ lines: 1, restored: 1 });
    expect(store.raw.referrals.get(WALLET)).toBe(`{"r":"${REFERRER}","t":${END - 1}}`);
  });

  it('skips a line bound at or after the end, which the API would have refused', async () => {
    const lines = [await line({ boundAt: END }), await line({ boundAt: END + 60 })];
    const report = await restoreReferrals(lines, deps);
    expect(report.skipped['after-program-end']).toBe(2);
    expect(report.restored).toBe(0);
    expect(store.raw.referrals.size).toBe(0);
    expect(logged).toEqual([
      `Skipped binding line 1 (${WALLET}): after-program-end`,
      `Skipped binding line 2 (${WALLET}): after-program-end`,
    ]);
  });
});
