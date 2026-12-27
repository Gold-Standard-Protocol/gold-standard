import { type FC, type ReactNode, useEffect, useMemo } from 'react';
import type { Address } from 'viem';
import { LIQUIDITY_PRICE_TOLERANCE_BPS, TARGET_CHAIN_ID, type LiquidityConfig } from '@goldstandard/constants';
import {
	amountsForLiquidity,
	collectFeesCalls,
	dollarPriceAtSqrtPrice,
	getSqrtRatioAtTick,
	isInRange,
	isWaitingBelow,
	minimumAmounts,
	removeLiquidityCalls,
	useCallPlan,
	usePlanCheck,
	usePositionFees,
	useSwapDeadline,
	type LiquidityPool,
	type LiquidityPosition,
	type PlannedCall,
	type TokenAmounts,
} from '@goldstandard/hooks';
import { Button } from '@goldstandard/ui';
import * as Guard from '../Guard';
import { PlanDialog } from '../plan/PlanDialog';
import { POINTS_ENABLED } from '../../points/pointsFlag';
import { collectSummary, removeSummary, WORDING, type PairFigures } from './liquidityWording';
import { PairValue } from './PairValue';

const NO_CALLS: readonly PlannedCall[] = [];

interface LiquidityPositionRowProps {
	config: LiquidityConfig;
	pool: LiquidityPool;
	position: LiquidityPosition;
	account: Address;
	/**
	 * Told when a removal or a collection of this position starts and when its dialog has
	 * closed. A removed position leaves the list as soon as the chain is read again; the list
	 * keeps this row until its dialog is closed, or the receipt would vanish with it.
	 */
	onActiveChange(position: LiquidityPosition, active: boolean): void;
}

const Line: FC<{ label: string; children: ReactNode }> = ({ label, children }) => (
	<div className="flex items-baseline justify-between gap-4">
		<dt className="shrink-0 text-muted-foreground">{label}</dt>
		<dd className="nums text-right font-medium text-foreground">{children}</dd>
	</div>
);

/**
 * One position of the wallet in the GSUSD pool: what it holds now, what it has earned, its
 * range in dollars and whether the pool price is inside it, with the two things that can be
 * done to it here.
 */
export const LiquidityPositionRow: FC<LiquidityPositionRowProps> = ({ config, pool, position, account, onActiveChange }) => {
	const { tokens, pairSymbol } = pool;
	const { tokenId, range, liquidity } = position;
	const deadline = useSwapDeadline();
	const fees = usePositionFees(config.positionManager, tokenId, account);
	const removal = useCallPlan();
	const collection = useCallPlan();

	const sqrtLower = getSqrtRatioAtTick(range.tickLower);
	const sqrtUpper = getSqrtRatioAtTick(range.tickUpper);
	const held = useMemo(() => amountsForLiquidity(pool.sqrtPriceX96, sqrtLower, sqrtUpper, liquidity), [pool.sqrtPriceX96, sqrtLower, sqrtUpper, liquidity]);
	const toFigures = ({ amount0, amount1 }: TokenAmounts): PairFigures => ({
		gsusd: tokens.gsusdIsToken0 ? amount0 : amount1,
		pair: tokens.gsusdIsToken0 ? amount1 : amount0,
		pairDecimals: tokens.pairDecimals,
		pairSymbol,
	});
	const feesKnown = fees.amount0 !== undefined && fees.amount1 !== undefined;
	const owed: TokenAmounts | undefined = feesKnown ? { amount0: fees.amount0 ?? 0n, amount1: fees.amount1 ?? 0n } : undefined;
	const hasFees = owed !== undefined && (owed.amount0 > 0n || owed.amount1 > 0n);

	const removeCalls = useMemo(
		() =>
			liquidity > 0n
				? removeLiquidityCalls({ positionManager: config.positionManager, tokenId, liquidity, range, sqrtPriceX96: pool.sqrtPriceX96, account, deadline })
				: NO_CALLS,
		// The range is two ticks; a new object with the same ticks is the same range.
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[config.positionManager, tokenId, liquidity, range.tickLower, range.tickUpper, pool.sqrtPriceX96, account, deadline]
	);
	const collectCalls = useMemo(
		() => (hasFees ? collectFeesCalls({ positionManager: config.positionManager, tokenId, account }) : NO_CALLS),
		[config.positionManager, tokenId, account, hasFees]
	);
	// Each plan is one call, checked from the account, so its review can say why it would fail.
	const removeCheck = usePlanCheck(removeCalls, removeCalls.length > 0);
	const collectCheck = usePlanCheck(collectCalls, collectCalls.length > 0);

	const active = removal.state.phase !== 'idle' || collection.state.phase !== 'idle';
	useEffect(() => {
		onActiveChange(position, active);
		// The position object changes with every read; only the change of `active` is reported.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [active]);

	const inRange = liquidity > 0n && isInRange(pool.tick, range);
	const waiting = liquidity > 0n && !inRange && isWaitingBelow(tokens, pool.tick, range);
	const edges = [dollarPriceAtSqrtPrice(sqrtLower, tokens), dollarPriceAtSqrtPrice(sqrtUpper, tokens)];
	const [low, high] = edges[0] <= edges[1] ? edges : [edges[1], edges[0]];
	const minimum = minimumAmounts(pool.sqrtPriceX96, sqrtLower, sqrtUpper, liquidity, LIQUIDITY_PRICE_TOLERANCE_BPS);
	const name = WORDING.positionName(tokenId);

	return (
		<li className="rounded-lg border border-border bg-muted/40 px-4 py-3.5" data-testid="liquidity-position">
			<div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
				<span className={`label-mono text-xs ${inRange ? 'text-success' : waiting ? 'text-foreground' : 'text-warning'}`}>
					{inRange ? WORDING.inRangeLabel : waiting ? WORDING.waitingLabel : WORDING.outOfRangeLabel}
				</span>
				<span className="nums text-xs text-muted-foreground">{name}</span>
			</div>
			<p className="mt-1 text-pretty text-sm leading-relaxed text-muted-foreground">
				{(inRange ? WORDING.inRange : waiting ? WORDING.waiting : WORDING.outOfRange)(POINTS_ENABLED)}
			</p>
			<dl className="mt-3 space-y-1.5 text-sm">
				<Line label={WORDING.rangeLabel}>{WORDING.rangeValue(low, high)}</Line>
				<Line label={WORDING.holdsLabel}>
					<PairValue figures={toFigures(held)} />
				</Line>
				<Line label={WORDING.feesLabel}>
					{owed ? <PairValue figures={toFigures(owed)} /> : fees.isError ? WORDING.feesFailed : WORDING.feesReading}
				</Line>
			</dl>
			<div className="mt-4 flex flex-col gap-2 sm:flex-row">
				{(liquidity > 0n || removal.state.phase !== 'idle') && (
					<PlanDialog
						calls={removeCalls}
						summary={removeSummary(toFigures(held), toFigures(minimum), hasFees && owed ? toFigures(owed) : undefined)}
						plan={removal}
						check={removeCheck}
						wording={{ paySymbol: pairSymbol }}
					>
						{({ open }) => (
							<Guard.Chain chainId={TARGET_CHAIN_ID} variant="outline" size="default" fullWidth={false}>
								<Button variant="outline" className="w-full sm:w-auto" disabled={removeCalls.length === 0} onClick={open}>
									{WORDING.remove}
									<span className="sr-only">, {name}</span>
								</Button>
							</Guard.Chain>
						)}
					</PlanDialog>
				)}
				{(hasFees || collection.state.phase !== 'idle') && (
					<PlanDialog
						calls={collectCalls}
						summary={collectSummary(toFigures(owed ?? { amount0: 0n, amount1: 0n }))}
						plan={collection}
						check={collectCheck}
						wording={{ paySymbol: pairSymbol }}
					>
						{({ open }) => (
							<Guard.Chain chainId={TARGET_CHAIN_ID} variant="outline" size="default" fullWidth={false}>
								<Button variant="outline" className="w-full sm:w-auto" disabled={collectCalls.length === 0} onClick={open}>
									{WORDING.collect}
									<span className="sr-only">, {name}</span>
								</Button>
							</Guard.Chain>
						)}
					</PlanDialog>
				)}
			</div>
		</li>
	);
};
