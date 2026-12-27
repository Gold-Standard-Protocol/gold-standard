import { useMemo } from 'react';
import { useAccount } from 'wagmi';
import {
	saleCalls,
	saleStanding,
	useGsusdSellQuote,
	usePoolPayBalance,
	useSwapDeadline,
	useUsdcRouteReads,
	type PlannedCall,
} from '@goldstandard/hooks';
import type { GoldVaultChainId } from '@goldstandard/constants';
import { poolDepthSentence, saleProblem, saleWarning, type SaleFigures } from './depositAndBorrowWording';

const NO_CALLS: readonly PlannedCall[] = [];

/** The sale of freshly borrowed GSUSD for the pool's other token, as the combined form shows and sends it. */
export interface BorrowSale {
	/** The token the pool pays in, read from the token; "USDC" until it is. */
	symbol: string;
	/** What is sold and what it brings, once the pool has been asked and the sale can be offered. */
	figures: SaleFigures | undefined;
	/** What the line under the choice says while there are no figures and nothing has failed. */
	waiting: string | undefined;
	/** What the pool holds to pay with, said before an amount is typed and beside one it cannot take. */
	depth: string | undefined;
	/** Why no sale is offered, and what to do instead. The plan is withheld while this is set. */
	problem: string | undefined;
	/** Said beside the figures when the pool is thin for the amount. */
	warning: string | undefined;
	/** The approval when the router's allowance is short, then the sale. Empty while it cannot be offered. */
	calls: readonly PlannedCall[];
}

/**
 * The second half of a loan taken in USDC: the GSUSD the mint delivers, sold on the
 * GSUSD/USDC pool in the same plan.
 *
 * `sold` is what GoldVault.mint sends the wallet for this loan and nothing else: the wallet's
 * own GSUSD is never part of it. `originationFeeSplit` computes it with the contract's own
 * arithmetic (fee = amount * originationFeeBps / 10000, rounded down, nothing for an exempt
 * account; the wallet gets amount less fee), so the two agree to the wei. While the exemption
 * is unread the account is treated as paying the fee, which is the smaller amount. The one
 * way they can differ is governance changing the fee or the exemption between the confirm
 * click and the mint. A lower fee leaves the difference in the wallet as GSUSD. A higher one
 * makes the sale ask for more than the mint delivered: the router then takes the difference
 * from GSUSD the wallet already held, or the sale is refused when it holds none.
 */
export function useBorrowSale(chainId: GoldVaultChainId | undefined, sold: bigint | undefined, selected: boolean): BorrowSale {
	const { address } = useAccount();
	const reads = useUsdcRouteReads(chainId);
	const { route, payDecimals, gsusdAllowance } = reads;
	const symbol = reads.paySymbol ?? 'USDC';
	const amount = selected && sold !== undefined && sold > 0n ? sold : undefined;
	const quote = useGsusdSellQuote(chainId, amount);
	const poolHolds = usePoolPayBalance(chainId, selected);
	const deadline = useSwapDeadline();
	const { proceeds, minProceeds, minPoolOut, protocolFee } = quote;

	const figures: SaleFigures | undefined =
		amount !== undefined && proceeds !== undefined && minProceeds !== undefined && payDecimals !== undefined
			? { symbol, decimals: payDecimals, sold: amount, proceeds, minProceeds, protocolFee: protocolFee ?? 0n }
			: undefined;
	const standing = figures ? saleStanding(figures.proceeds, figures.decimals, figures.sold) : undefined;

	const problem =
		amount === undefined
			? undefined
			: saleProblem({
					sold: amount,
					symbol,
					notEnoughLiquidity: quote.notEnoughLiquidity,
					quoteFailed: quote.isError || (reads.isError && !address),
					readsFailed: reads.isError && !!address,
					refused: standing === 'refused' ? figures : undefined,
				});
	const waiting = amount === undefined || problem || figures ? undefined : 'Reading the pool price.';

	const offered = !problem && figures !== undefined;
	const calls = useMemo(() => {
		if (!offered || !route || !address || amount === undefined || minPoolOut === undefined || gsusdAllowance === undefined) return NO_CALLS;
		return saleCalls({ route, account: address, sell: amount, minOut: minPoolOut, gsusdAllowance, deadline });
	}, [offered, route, address, amount, minPoolOut, gsusdAllowance, deadline]);

	return {
		symbol,
		figures: offered ? figures : undefined,
		waiting,
		depth: selected && poolHolds !== undefined && payDecimals !== undefined ? poolDepthSentence(poolHolds, payDecimals, symbol) : undefined,
		problem,
		warning: offered && standing === 'thin' && figures ? saleWarning(figures) : undefined,
		calls,
	};
}
