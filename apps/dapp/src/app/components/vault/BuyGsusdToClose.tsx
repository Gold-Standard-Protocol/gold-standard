import { type FC, useMemo } from 'react';
import { useAccount } from 'wagmi';
import { Button } from '@goldstandard/ui';
import {
	gsusdToBuy,
	purchaseCalls,
	useCallPlan,
	useGsusdBuyQuote,
	usePlanCheck,
	useSwapDeadline,
	useUsdcRouteReads,
	useVaultContext,
	type PlannedCall,
} from '@goldstandard/hooks';
import { getUsdcRoute, type GoldVaultChainId } from '@goldstandard/constants';
import { canonicalAmount } from '@goldstandard/utils';
import * as Guard from '../Guard';
import { PlanDialog, type PlanSummary } from '../plan/PlanDialog';
import { premiumWarning } from '../plan/planWording';
import { formatTokenAmount } from '../../lib/format';
import { closeRepayment, closesWithMargin } from '../../lib/repayPlan';

const NO_CALLS: readonly PlannedCall[] = [];
/** The review shows the amount at six decimals, rounded down, like every other figure typed in the app. */
const SIX_DECIMAL_STEP = 10n ** 12n;

/**
 * Tops a wallet up with the GSUSD it is short of to close its vault, bought with USDC on the
 * GSUSD/USDC pool.
 *
 * It appears in the repay field only when the wallet cannot close the vault with the GSUSD it
 * holds. It buys and nothing else: once the GSUSD is in the wallet, the Close position
 * button above repays the debt the way it always does.
 */
export const BuyGsusdToClose: FC = () => {
	const { fees, chainId: contextChainId } = useVaultContext();
	const chainId = contextChainId as GoldVaultChainId;
	const { address } = useAccount();
	const routeConfigured = !!getUsdcRoute(chainId);
	const debt = fees.currentDebt;
	const hasDebt = debt !== undefined && debt > 0n;
	const reads = useUsdcRouteReads(chainId, routeConfigured && hasDebt);
	const { route, payDecimals, payBalance, payAllowance, gsusdBalance } = reads;
	const symbol = reads.paySymbol ?? 'USDC';

	// A wallet that already holds the debt and its accrual margin closes without buying. One
	// that does not is topped up to the padded repayment a close sends, so the GSUSD bought
	// still covers the debt when Close position is chosen a while later.
	const canClose = hasDebt && gsusdBalance !== undefined && closesWithMargin(gsusdBalance, debt);
	const needed = hasDebt && !canClose ? closeRepayment(debt) : undefined;
	const buy = needed !== undefined && gsusdBalance !== undefined ? gsusdToBuy(needed, gsusdBalance) : undefined;
	const quote = useGsusdBuyQuote(chainId, buy);
	const deadline = useSwapDeadline();
	const plan = useCallPlan();

	const short = quote.maxCost !== undefined && payBalance !== undefined && quote.maxCost > payBalance;
	const calls = useMemo(() => {
		if (!route || !address || buy === undefined || buy === 0n) return NO_CALLS;
		if (quote.maxCost === undefined || payAllowance === undefined || payBalance === undefined || short) return NO_CALLS;
		return purchaseCalls({ route, account: address, buy, maxPay: quote.maxCost, payAllowance, deadline });
	}, [route, address, buy, quote.maxCost, payAllowance, payBalance, short, deadline]);
	const check = usePlanCheck(calls, calls.length > 0);

	// Nothing to offer without the route, without debt, or to a wallet that can already close.
	// A purchase under way is the exception: it ends the shortfall itself, and the block must
	// stay mounted until its dialog is closed or the dialog would vanish as the purchase lands.
	const offered = routeConfigured && hasDebt && buy !== undefined && buy > 0n;
	const running = plan.state.phase !== 'idle';
	if (!offered && !running) return null;

	const payFigure = (value: bigint | undefined) => `${formatTokenAmount(value, payDecimals ?? 6, 2)} ${symbol}`;
	const buyFigure = `${formatTokenAmount(buy ?? 0n, 18, 2)} GSUSD`;
	const warning = premiumWarning(quote.cost, payDecimals, buy, symbol, 'Buying it later, or elsewhere, may cost less.');

	const summary: PlanSummary = {
		noun: 'purchase',
		verb: 'Buying',
		doneVerb: 'Bought',
		warning,
		amount: canonicalAmount(((buy ?? 0n) / SIX_DECIMAL_STEP) * SIX_DECIMAL_STEP, 18),
		unit: 'GSUSD',
		lines: [
			{ label: 'Costs about', value: payFigure(quote.cost) },
			{ label: 'Never more than', value: payFigure(quote.maxCost) },
		],
		note: `${symbol} that is not spent is never taken. The GSUSD arrives in your wallet; nothing is repaid until you choose Close position.`,
		stepLabels: {
			'approve-pay': `Allow Uniswap to take up to ${payFigure(quote.maxCost)}`,
			buy: `Buy ${buyFigure} with ${symbol} on Uniswap`,
		},
		done: 'The GSUSD is in your wallet. Choose Close position to repay the whole debt.',
	};

	const reason = quote.notEnoughLiquidity
		? `The GSUSD market does not hold ${buyFigure} right now.`
		: quote.isError
			? 'The price of GSUSD could not be read. Check your connection; it is asked for again every few seconds.'
			: short
				? `This could cost up to ${payFigure(quote.maxCost)} and your wallet holds ${payFigure(payBalance)}.`
				: reads.isError && address
					? `Your ${symbol} balance could not be read. Check your connection and try again.`
					: undefined;

	return (
		<div className="mt-3 flex flex-col gap-2">
			<PlanDialog calls={calls} summary={summary} plan={plan} check={check} wording={{ paySymbol: symbol }}>
				{({ open, blocked }) => (
					<Guard.Connection>
						<Guard.Chain chainId={chainId}>
							<Button variant="outline" size="lg" fullWidth disabled={calls.length === 0 || Boolean(blocked)} onClick={open}>
								{offered ? `Buy ${buyFigure} with ${symbol}` : `Buy GSUSD with ${symbol}`}
							</Button>
							{(reason ?? blocked) && (
								<p role="alert" className="text-sm leading-relaxed text-destructive">
									{reason ?? blocked}
								</p>
							)}
						</Guard.Chain>
					</Guard.Connection>
				)}
			</PlanDialog>
			{offered && !reason && quote.cost !== undefined && quote.maxCost !== undefined && (
				<p className="text-xs leading-relaxed text-muted-foreground">
					Costs about <span className="nums text-foreground">{payFigure(quote.cost)}</span> on Uniswap, never more than{' '}
					<span className="nums text-foreground">{payFigure(quote.maxCost)}</span>. It covers the debt and the fees that accrue
					while you close; Close position then repays it.
				</p>
			)}
			{offered && warning && !reason && (
				<p className="rounded-lg border border-warning/20 bg-warning-soft px-3 py-2 text-xs leading-relaxed text-warning">{warning}</p>
			)}
		</div>
	);
};
