import { type Address } from 'viem';
import { TARGET_CHAIN_ID, TOKEN_LIST } from '@goldstandard/constants';
import { useStabilityFeeRate } from '@goldstandard/hooks';
import { LAUNCH_BORROW_RATE_PERCENT, formatBorrowRate } from '../content/site';

/** The headline gold collateral on the target chain: TOKEN_LIST is ordered, so the first gold token it lists there. */
const primaryGold = TOKEN_LIST.find((token) => token.gold && !!token.addresses[TARGET_CHAIN_ID]);

export interface BorrowRate {
	/** The rate read from the chain, as the copy writes it ("2%"); undefined until the read lands. */
	live: string | undefined;
	/** The same rate as a number of percent (2 for 2%); undefined until the read lands. */
	livePercent: number | undefined;
	/** The rate for a sentence: the live figure, or the launch figure until the chain has answered. */
	text: string;
	isLoading: boolean;
	isError: boolean;
}

/** The annual borrowing rate of the headline gold collateral, for the pages that quote it. */
export function useBorrowRate(): BorrowRate {
	const { annualPercent, isLoading, isError } = useStabilityFeeRate(
		TARGET_CHAIN_ID,
		primaryGold?.addresses[TARGET_CHAIN_ID] as Address | undefined
	);
	const live = annualPercent === undefined ? undefined : formatBorrowRate(annualPercent);
	return { live, livePercent: annualPercent, text: live ?? formatBorrowRate(LAUNCH_BORROW_RATE_PERCENT), isLoading, isError };
}
