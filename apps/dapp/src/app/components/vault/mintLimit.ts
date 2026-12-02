import type { MintCapacity } from '@goldstandard/hooks';

/** Explains which limit is binding, so the number is not just an unexplained ceiling. */
export const limitExplanation = (limit: NonNullable<MintCapacity['limitedBy']>, minDebtLabel: string): string => {
	switch (limit) {
		case 'ratio':
			return 'set by your collateral ratio';
		case 'per-block cap':
			return 'set by the protocol per-block mint cap';
		case 'debt ceiling':
			return 'set by this collateral debt ceiling';
		case 'minimum debt':
			return `nothing, because a vault must owe at least ${minDebtLabel}`;
		default:
			return 'set by protocol rules';
	}
};
