import { bindReferralSchema, pointsAccountSchema, pointsLeaderboardSchema } from './points';

const WALLET = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const REFERRER = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const signatureOf = (bytes: number): string => `0x${'ab'.repeat(bytes)}`;
const bind = {
  chainId: 1,
  wallet: WALLET,
  referrer: REFERRER,
  issuedAt: 1_800_000_000,
  signature: signatureOf(65),
};

describe('points validators', () => {
  it('accepts the two supported chains only', () => {
    expect(pointsLeaderboardSchema.safeParse({ chainId: 1 }).success).toBe(true);
    expect(pointsLeaderboardSchema.safeParse({ chainId: 11155111 }).success).toBe(true);
    expect(pointsLeaderboardSchema.safeParse({ chainId: 31337 }).success).toBe(false);
    expect(pointsLeaderboardSchema.safeParse({ chainId: '1' }).success).toBe(false);
    expect(pointsLeaderboardSchema.safeParse({}).success).toBe(false);
  });

  it('checksums an address given in any case', () => {
    expect(pointsAccountSchema.parse({ chainId: 1, address: WALLET.toLowerCase() }).address).toBe(WALLET);
    expect(pointsAccountSchema.parse({ chainId: 1, address: `0x${WALLET.slice(2).toUpperCase()}` }).address).toBe(WALLET);
    expect(pointsAccountSchema.parse({ chainId: 1, address: WALLET }).address).toBe(WALLET);
  });

  it.each(['', '0x', '0x1234', WALLET.slice(2), `${WALLET}00`, `0x${'g'.repeat(40)}`, ` ${WALLET}`, `${WALLET}\n`, 12, null])(
    'refuses the address %p',
    (address) => {
      expect(pointsAccountSchema.safeParse({ chainId: 1, address }).success).toBe(false);
      expect(bindReferralSchema.safeParse({ ...bind, wallet: address }).success).toBe(false);
      expect(bindReferralSchema.safeParse({ ...bind, referrer: address }).success).toBe(false);
    }
  );

  it('accepts a bind request and checksums both addresses', () => {
    const parsed = bindReferralSchema.parse({ ...bind, wallet: WALLET.toLowerCase(), referrer: REFERRER.toLowerCase() });
    expect(parsed).toEqual(bind);
  });

  it('bounds the signature at 65 to 1,300 whole bytes of hex', () => {
    const accepts = (signature: unknown): boolean => bindReferralSchema.safeParse({ ...bind, signature }).success;
    expect(accepts(signatureOf(65))).toBe(true);
    expect(accepts(signatureOf(1_300))).toBe(true);
    expect(accepts(signatureOf(64))).toBe(false);
    expect(accepts(signatureOf(1_301))).toBe(false);
    expect(accepts(`${signatureOf(65)}a`)).toBe(false);
    expect(accepts(signatureOf(65).slice(2))).toBe(false);
    expect(accepts(`0x${'zz'.repeat(65)}`)).toBe(false);
    expect(accepts(`${signatureOf(65)}\n{"event":"points.referral.bound"}`)).toBe(false);
    expect(accepts('')).toBe(false);
    expect(accepts(undefined)).toBe(false);
  });

  it('bounds the issue time to whole unix seconds in range', () => {
    const accepts = (issuedAt: unknown): boolean => bindReferralSchema.safeParse({ ...bind, issuedAt }).success;
    expect(accepts(1_600_000_000)).toBe(true);
    expect(accepts(4_102_444_800)).toBe(true);
    expect(accepts(1_599_999_999)).toBe(false);
    expect(accepts(4_102_444_801)).toBe(false);
    expect(accepts(1_800_000_000.5)).toBe(false);
    expect(accepts(1_800_000_000_000)).toBe(false);
    expect(accepts('1800000000')).toBe(false);
    expect(accepts(Number.NaN)).toBe(false);
  });
});
