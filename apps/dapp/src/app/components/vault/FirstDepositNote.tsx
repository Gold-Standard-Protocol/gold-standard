import type { FC } from 'react';
import { formatTokenAmount } from '../../lib/format';

interface FirstDepositNoteProps {
	symbol: string;
	decimals: number;
	/** The least of the collateral that carries the smallest loan; undefined while it cannot be worked out. */
	least: bigint | undefined;
	/** The typed deposit, once usable. The minimum is said until it is met. */
	deposit: bigint | undefined;
	minDebtLabel: string;
	/** Where to swap for the collateral, for a reader who holds none. */
	buyUrl: string | undefined;
}

/** What a first deposit has to be, and where the gold comes from, said before anything is typed. */
export const FirstDepositNote: FC<FirstDepositNoteProps> = ({ symbol, decimals, least, deposit, minDebtLabel, buyUrl }) => {
	const short = least !== undefined && (deposit === undefined || deposit < least);
	if (!short && !buyUrl) return null;
	return (
		<>
			{short && (
				<>
					The smallest loan is {minDebtLabel}, which takes at least{' '}
					<span className="nums text-foreground">
						{formatTokenAmount(least, decimals, 2)} {symbol}
					</span>
					.{' '}
				</>
			)}
			{buyUrl && (
				<a
					href={buyUrl}
					target="_blank"
					rel="noopener noreferrer"
					className="tap-target font-medium text-primary underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
				>
					Get {symbol} on Uniswap
					<span className="sr-only">, opens in a new tab</span>
				</a>
			)}
		</>
	);
};
