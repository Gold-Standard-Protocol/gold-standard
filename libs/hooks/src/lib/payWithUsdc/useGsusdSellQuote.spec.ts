import { readSellQuote } from './useGsusdSellQuote';

const FEE_ROUTE = { saleFeeRecipient: '0x00000000000000000000000000000000000000fe' } as const;

describe('readSellQuote', () => {
	it('sets the floor of the sale 0.50% under the quote, rounded down, and takes nothing on a route with no fee', () => {
		expect(readSellQuote(999_500_000n)).toEqual({ proceeds: 999_500_000n, minProceeds: 994_502_500n, minPoolOut: 994_502_500n, protocolFee: 0n });
		expect(readSellQuote(199n)).toEqual({ proceeds: 199n, minProceeds: 198n, minPoolOut: 198n, protocolFee: 0n });
	});

	it('shows the seller what is left after the protocol takes 0.05%, of the quote and of the floor alike', () => {
		// 999.5 USDC from the pool: 0.499750 to the protocol, rounded down as the router rounds it.
		expect(readSellQuote(999_500_000n, FEE_ROUTE)).toEqual({
			proceeds: 999_000_250n,
			minProceeds: 994_005_249n,
			minPoolOut: 994_502_500n,
			protocolFee: 499_750n,
		});
	});

	it('has no floor while the pool has not answered: unknown is not zero', () => {
		expect(readSellQuote(undefined, FEE_ROUTE)).toEqual({ proceeds: undefined, minProceeds: undefined, minPoolOut: undefined, protocolFee: undefined });
	});
});
