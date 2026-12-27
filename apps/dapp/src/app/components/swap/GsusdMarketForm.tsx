import { useEffect, useMemo, useRef, useState } from 'react';
import { useAccount } from 'wagmi';
import { SALE_FEE_BIPS, TARGET_CHAIN_ID } from '@goldstandard/constants';
import { formatFeeBps } from '@goldstandard/utils';
import {
	amountToPool,
	poolFeeLabel,
	routeSwapCalls,
	unitAmountIn,
	useCallPlan,
	usePlanCheck,
	useRouteSwapQuote,
	useSwapDeadline,
	useUsdcRouteReads,
	type PlannedCall,
	type RouteSide,
} from '@goldstandard/hooks';
import { Button } from '@goldstandard/ui';
import * as Guard from '../Guard';
import { ChoiceOfTwo } from '../ChoiceOfTwo';
import { LiquidityAmountField } from '../liquidity/LiquidityAmountField';
import { PlanDialog } from '../plan/PlanDialog';
import { GSUSD_MARKET_COPY as COPY } from '../../content/swap';
import { toInputAmount } from '../../lib/format';
import { draftMarketSwap, marketSummary, marketTokens, typedAmountIn, type MarketToken } from './gsusdMarketDraft';

const NO_CALLS: readonly PlannedCall[] = [];
/** A failed step of a sale is about GSUSD, not the token it is sold for. */
const SALE_STEP_SYMBOLS = { 'approve-sell': 'GSUSD', sell: 'GSUSD' } as const;

function Row({ label, value, quiet }: { label: string; value: string; quiet: boolean }) {
	return (
		<div className="flex items-baseline justify-between gap-4">
			<dt className="text-muted-foreground">{label}</dt>
			<dd className={`nums text-right ${quiet ? 'text-muted-foreground' : 'font-medium text-foreground'}`}>{value}</dd>
		</div>
	);
}

/**
 * GSUSD for USDC and back, on the pool the protocol's own liquidity sits in. It shows a price
 * before a wallet is connected, sends at most two steps (an approval of this amount, then the
 * swap) and offers nothing the pool is too thin for.
 */
export function GsusdMarketForm() {
	const { address } = useAccount();
	const [side, setSide] = useState<RouteSide>('buy');
	const [typed, setTyped] = useState('');
	const reads = useUsdcRouteReads(TARGET_CHAIN_ID);
	const deadline = useSwapDeadline();
	const plan = useCallPlan();

	// A typed amount belongs to the account that typed it: a wallet switch starts afresh.
	const previousAccount = useRef(address);
	useEffect(() => {
		if (previousAccount.current === address) return;
		previousAccount.current = address;
		setTyped('');
	}, [address]);

	const pair: MarketToken = { symbol: reads.paySymbol ?? 'USDC', decimals: reads.payDecimals ?? 6 };
	const { paid } = marketTokens(side, pair);
	const [balance, allowance] = side === 'buy' ? [reads.payBalance, reads.payAllowance] : [reads.gsusdBalance, reads.gsusdAllowance];
	// Nothing is quoted before the token's own decimals are read: the amount would be in the wrong unit.
	const asked = reads.payDecimals === undefined ? undefined : typedAmountIn(typed, paid.decimals);
	const { route } = reads;
	const quote = useRouteSwapQuote(TARGET_CHAIN_ID, side, asked === undefined || !route ? undefined : amountToPool(side, asked, route));
	// One token alone shows the pool's price as it stands, which tells a thin pool from a moved price.
	const unitIn = unitAmountIn(side, pair.decimals);
	const unitQuote = useRouteSwapQuote(TARGET_CHAIN_ID, side, asked === undefined ? undefined : unitIn);
	const draft = draftMarketSwap({ side, pair, route: route ?? {}, typed, balance, unit: { amountIn: unitIn, amountOut: unitQuote.amountOut }, quote });

	const amountIn = draft.ready ? draft.amountIn : undefined;
	const minOut = draft.figures?.minOut;
	const calls = useMemo(() => {
		if (!route || !address || amountIn === undefined || minOut === undefined || allowance === undefined) return NO_CALLS;
		return routeSwapCalls({ route, side, account: address, amountIn, minOut, allowance, deadline });
	}, [route, side, address, amountIn, minOut, allowance, deadline]);
	const check = usePlanCheck(calls, calls.length > 0);
	const summary = marketSummary(side, pair, typed, draft);
	const problem = draft.problem ?? (reads.isError ? (address ? COPY.walletUnread : COPY.quoteFailed) : undefined);
	const waiting = draft.amountIn === undefined ? COPY.enterAmount : problem ? COPY.none : COPY.reading;
	const figure = (value: string | undefined) => value ?? waiting;

	const handleSide = (next: RouteSide) => {
		setSide(next);
		setTyped('');
	};

	return (
		<div className="flex flex-col gap-4">
			<ChoiceOfTwo<RouteSide>
				label={COPY.side}
				options={[
					{ value: 'buy', label: COPY.buy },
					{ value: 'sell', label: COPY.sell },
				]}
				value={side}
				onChange={handleSide}
			/>
			<LiquidityAmountField
				id="gsusd-market-amount"
				label={COPY.pay}
				symbol={paid.symbol}
				decimals={paid.decimals}
				amount={typed}
				onChangeAmount={setTyped}
				balance={balance}
				connected={!!address}
				max={balance}
				onMax={() => balance !== undefined && setTyped(toInputAmount(balance, paid.decimals, Math.min(paid.decimals, 6)))}
				reason={draft.reason}
			/>
			<dl className="space-y-1.5 text-sm" aria-live="polite">
				<Row label={COPY.receive} value={figure(draft.figures?.receives)} quiet={!draft.figures} />
				<Row label={COPY.price} value={figure(draft.figures?.price)} quiet={!draft.figures} />
				<Row label={COPY.least} value={figure(draft.figures?.least)} quiet={!draft.figures} />
				{route?.saleFeeRecipient && <Row label={COPY.fee} value={figure(draft.figures?.fee)} quiet={!draft.figures} />}
			</dl>
			{draft.warning && (
				<p className="rounded-lg border border-warning/20 bg-warning-soft px-3 py-2 text-xs leading-relaxed text-warning">{draft.warning}</p>
			)}
			{problem && (
				<p role="alert" className="text-sm leading-relaxed text-destructive">
					{problem}
				</p>
			)}
			<PlanDialog
				calls={calls}
				summary={summary}
				plan={plan}
				check={check}
				wording={{ paySymbol: pair.symbol, stepSymbols: SALE_STEP_SYMBOLS }}
				onClosed={() => setTyped('')}
			>
				{({ open, blocked }) => (
					<Guard.Connection>
						<Guard.Chain chainId={TARGET_CHAIN_ID}>
							<Button size="lg" fullWidth disabled={calls.length === 0 || Boolean(blocked)} onClick={open}>
								{side === 'buy' ? COPY.buy : COPY.sell}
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
			{route && <p className="text-pretty text-xs leading-relaxed text-muted-foreground">{COPY.venue(poolFeeLabel(route.poolFee), route.saleFeeRecipient && formatFeeBps(SALE_FEE_BIPS))}</p>}
		</div>
	);
}
