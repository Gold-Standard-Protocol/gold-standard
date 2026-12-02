import { type FC, useCallback, useRef, useState } from 'react';
import { useAccount } from 'wagmi';
import { useLiquidityPositions, type LiquidityPoolReads, type LiquidityPosition } from '@goldstandard/hooks';
import { LiquidityPositionRow } from './LiquidityPositionRow';
import { WORDING } from './liquidityWording';

const Message: FC<{ children: string }> = ({ children }) => <p className="text-pretty text-sm leading-relaxed text-muted-foreground">{children}</p>;

type Pinned = Readonly<Record<string, LiquidityPosition>>;

/**
 * The connected wallet's positions in the GSUSD pool, whichever range they have and wherever
 * they were opened. The list is read from the position manager; a wallet with more Uniswap
 * positions than the page looks through is told so.
 */
export const LiquidityPositions: FC<{ reads: LiquidityPoolReads }> = ({ reads }) => {
	const { address } = useAccount();
	const { config, pool } = reads;
	const live = useLiquidityPositions(config);

	// The last list read for this account stays on screen while the next one is on its way: a
	// new position changes what is read, and the rows must not blink out in between.
	const lastKnown = useRef<{ account: string | undefined; positions: readonly LiquidityPosition[] }>();
	if (live.positions) lastKnown.current = { account: address, positions: live.positions };
	const remembered = lastKnown.current;
	const known = live.positions ?? (remembered && remembered.account === address ? remembered.positions : undefined);

	// Rows whose dialog is open are kept even after the chain says the position is gone.
	const [pinned, setPinned] = useState<Pinned>({});
	const handleActiveChange = useCallback((position: LiquidityPosition, active: boolean) => {
		const key = position.tokenId.toString();
		setPinned((previous) => {
			if (active) return previous[key] ? previous : { ...previous, [key]: position };
			if (!previous[key]) return previous;
			return Object.fromEntries(Object.entries(previous).filter(([id]) => id !== key));
		});
	}, []);

	if (!config) return null;
	if (!address) return <Message>{WORDING.connectFirst}</Message>;
	if (!pool) return <Message>{reads.status === 'error' ? WORDING.readFailed : reads.status === 'no-pool' ? WORDING.noPool : WORDING.reading}</Message>;
	if (!known) return <Message>{live.isError ? WORDING.positionsFailed : WORDING.positionsReading}</Message>;

	const rows = [...known, ...Object.values(pinned).filter((kept) => !known.some((position) => position.tokenId === kept.tokenId))];

	return (
		<div className="flex flex-col gap-3">
			{rows.length === 0 ? (
				<Message>{WORDING.noPositions}</Message>
			) : (
				<ul className="space-y-3">
					{rows.map((position) => (
						<LiquidityPositionRow
							key={position.tokenId.toString()}
							config={config}
							pool={pool}
							position={position}
							account={address}
							onActiveChange={handleActiveChange}
						/>
					))}
				</ul>
			)}
			{live.capped && <Message>{WORDING.capped}</Message>}
		</div>
	);
};
