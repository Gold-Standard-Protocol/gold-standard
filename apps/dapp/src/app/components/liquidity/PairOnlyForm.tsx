import { type FC, useEffect, useMemo, useRef, useState } from 'react';
import { useAccount } from 'wagmi';
import { TARGET_CHAIN_ID } from '@goldstandard/constants';
import { addPairOnlyCalls, useCallPlan, usePlanCheck, useSwapDeadline, type LiquidityPoolReads, type PlannedCall } from '@goldstandard/hooks';
import { Button } from '@goldstandard/ui';
import * as Guard from '../Guard';
import { PlanDialog } from '../plan/PlanDialog';
import { toInputAmount } from '../../lib/format';
import { POINTS_ENABLED } from '../../points/pointsFlag';
import { LiquidityAmountField } from './LiquidityAmountField';
import { addPairOnlySummary, WORDING } from './liquidityWording';
import { Notice } from './Notice';
import { draftPairOnly } from './pairOnlyDraft';

const NO_CALLS: readonly PlannedCall[] = [];

/**
 * Adds the paired token alone, for a wallet with no GSUSD. The position sits below the pool
 * price and waits there, so the form says first what it earns meanwhile. At
 * most two steps: an approval, then the deposit.
 */
export const PairOnlyForm: FC<{ reads: LiquidityPoolReads }> = ({ reads }) => {
	const { address } = useAccount();
	const { config, pool, wallet, status } = reads;
	const [typed, setTyped] = useState('');
	const deadline = useSwapDeadline();
	const plan = useCallPlan();

	// A typed amount belongs to the account that typed it: a wallet switch starts afresh.
	const previousAccount = useRef(address);
	useEffect(() => {
		if (previousAccount.current === address) return;
		previousAccount.current = address;
		setTyped('');
	}, [address]);

	const draft = useMemo(() => (pool ? draftPairOnly({ pool, wallet, connected: !!address, typed }) : undefined), [pool, wallet, address, typed]);
	const { pairAllowance } = wallet;
	// The range is rebuilt with every read of the pool; its two ticks are what the plan depends on.
	const tickLower = draft?.band?.range.tickLower;
	const tickUpper = draft?.band?.range.tickUpper;
	const amount = draft?.ready ? draft.amount : undefined;
	const calls = useMemo(() => {
		if (!config || !address || amount === undefined || tickLower === undefined || tickUpper === undefined || pairAllowance === undefined) return NO_CALLS;
		return addPairOnlyCalls({
			positionManager: config.positionManager,
			gsusd: config.gsusd,
			pairToken: config.pairToken,
			poolFee: config.poolFee,
			range: { tickLower, tickUpper },
			pairAmount: amount,
			pairAllowance,
			account: address,
			deadline,
		});
	}, [config, address, amount, tickLower, tickUpper, pairAllowance, deadline]);
	const check = usePlanCheck(calls, calls.length > 0);

	const symbol = pool?.pairSymbol ?? 'USDC';
	const decimals = pool?.tokens.pairDecimals ?? 6;
	const band = draft?.band;
	const usable = status === 'ready' && !!band;
	const max = draft?.max;
	const summary = addPairOnlySummary({ gsusd: 0n, pair: draft?.amount ?? 0n, pairDecimals: decimals, pairSymbol: symbol }, band?.low ?? '', band?.high ?? '', POINTS_ENABLED);
	const notice =
		status === 'loading'
			? ({ tone: 'muted', text: WORDING.reading } as const)
			: status === 'error'
				? ({ tone: 'warning', text: WORDING.readFailed } as const)
				: status === 'no-pool'
					? ({ tone: 'muted', text: WORDING.noPool } as const)
					: draft && !band
						? ({ tone: 'warning', text: WORDING.pairOnlyClosed(draft.priceE6, symbol) } as const)
						: draft?.blocker
							? ({ tone: 'warning', text: draft.blocker } as const)
							: undefined;

	return (
		<div className="flex flex-col gap-3">
			{band && <p className="text-pretty text-sm leading-relaxed text-muted-foreground">{WORDING.pairOnlySentence(symbol, band.low, band.high)} {WORDING.pairOnlyEarns(POINTS_ENABLED)}</p>}
			{notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
			<LiquidityAmountField
				id="liquidity-pair-only-amount"
				label={WORDING.pairLabel(symbol)}
				symbol={symbol}
				decimals={decimals}
				amount={typed}
				onChangeAmount={setTyped}
				balance={wallet.pairBalance}
				connected={!!address}
				max={max}
				onMax={() => max !== undefined && setTyped(toInputAmount(max, decimals, decimals))}
				disabled={!usable}
				reason={draft?.reason}
			/>
			{draft && band && (
				<dl className="space-y-1.5 text-sm">
					<div className="flex items-baseline justify-between gap-4">
						<dt className="text-muted-foreground">{WORDING.priceLabel}</dt>
						<dd className="nums text-right font-medium text-foreground">{WORDING.priceValue(draft.priceE6, symbol)}</dd>
					</div>
					<div className="flex items-baseline justify-between gap-4">
						<dt className="text-muted-foreground">{WORDING.bandLabel}</dt>
						<dd className="nums text-right font-medium text-foreground">
							{band.low} to {band.high}
						</dd>
					</div>
				</dl>
			)}
			<PlanDialog calls={calls} summary={summary} plan={plan} check={check} wording={{ paySymbol: symbol }} onClosed={() => setTyped('')}>
				{({ open, blocked }) => (
					<Guard.Connection>
						<Guard.Chain chainId={TARGET_CHAIN_ID}>
							<Button size="lg" fullWidth disabled={calls.length === 0 || Boolean(blocked)} onClick={open}>
								{WORDING.action}
							</Button>
							{blocked && calls.length > 0 && (
								<p role="alert" className="text-sm leading-relaxed text-destructive">
									{blocked}
								</p>
							)}
						</Guard.Chain>
					</Guard.Connection>
				)}
			</PlanDialog>
			{band && <p className="text-pretty text-xs leading-relaxed text-muted-foreground">{WORDING.pairOnlyRisk(symbol, band.low)}</p>}
		</div>
	);
};
