import { buildReferralMessage } from './pointsReferral';

const FIELDS = {
  wallet: '0x70997970c51812dc3a010c7d01b50e0d17dc79c8',
  referrer: '0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266',
  chainId: 1,
  vault: '0x5fbdb2315678afecb367f032d93f642f64180aa3',
  issuedAt: 1_800_000_000,
};

describe('buildReferralMessage', () => {
  it('produces the exact text, with no trailing newline', () => {
    expect(buildReferralMessage(FIELDS)).toBe(
      'Gold Standard points referral\n' +
        '\n' +
        'I confirm that I was referred by:\n' +
        '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266\n' +
        '\n' +
        'Wallet: 0x70997970C51812dc3A010C7d01b50e0d17dc79C8\n' +
        'Chain ID: 1\n' +
        'Vault: 0x5FbDB2315678afecb367f032d93F642f64180aa3\n' +
        'Issued at: 1800000000\n' +
        '\n' +
        'Signing this message costs no gas and sends no transaction. Points are a record of participation. They have no monetary value and cannot be redeemed.'
    );
  });

  it('gives the same text for lowercase, uppercase and checksummed addresses', () => {
    const upper = (address: string): string => `0x${address.slice(2).toUpperCase()}`;
    const checksummed = buildReferralMessage({
      ...FIELDS,
      wallet: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
      referrer: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
      vault: '0x5FbDB2315678afecb367f032d93F642f64180aa3',
    });
    expect(checksummed).toBe(buildReferralMessage(FIELDS));
    expect(
      buildReferralMessage({ ...FIELDS, wallet: upper(FIELDS.wallet), referrer: upper(FIELDS.referrer), vault: upper(FIELDS.vault) })
    ).toBe(buildReferralMessage(FIELDS));
  });

  it('changes when any field changes', () => {
    const base = buildReferralMessage(FIELDS);
    expect(buildReferralMessage({ ...FIELDS, chainId: 11155111 })).not.toBe(base);
    expect(buildReferralMessage({ ...FIELDS, issuedAt: FIELDS.issuedAt + 1 })).not.toBe(base);
    expect(buildReferralMessage({ ...FIELDS, vault: FIELDS.referrer })).not.toBe(base);
  });

  it('refuses a malformed address', () => {
    expect(() => buildReferralMessage({ ...FIELDS, wallet: '0x1234' })).toThrow();
  });
});
