import { type ChangeEvent, type FC, useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, Input } from '@goldstandard/ui';
import {
	useActiveCollateralTokens,
	usePlanCheck,
	useVaultStateActions,
	type CallPlan,
	type PlannedCall,
} from '@goldstandard/hooks';
import { collateralBuyUrl, getUsdcRoute, type GoldVaultChainId } from '@goldstandard/constants';
import { Token } from '@goldstandard/models';
import { formatFeeBps, withinDecimals } from '@goldstandard/utils';
import * as Guard from '../Guard';
import { PlanDialog, type PlanSummary } from '../plan/PlanDialog';
import { modeSentence } from '../plan/planWording';
import { TokenInput } from '../TokenInput';
import { TokenPill } from '../TokenPill';
import { TokenSelectionDialog } from '../TokenSelectionDialog';
import { formatTokenAmount, toInputAmount } from '../../lib/format';
import { AmountReason } from './AmountReason';
import { depositAndBorrowSummary, proceedsFigure, salePriceFigure } from './depositAndBorrowWording';
import { FirstDepositNote } from './FirstDepositNote';
import { PositionSummary } from './PositionSummary';
import { ReceiveChoice } from './ReceiveChoice';
import { useBorrowSale, type BorrowSale } from './useBorrowSale';
import { useDepositAndBorrow, type DepositAndBorrow } from './useDepositAndBorrow';
import { useOnlyCollateral } from './useOnlyCollateral';
import { MINT_DECIMALS } from './useVaultAmount';

interface VaultDepositBorrowFormProps {
	/** The run, owned by the tabs: they keep this form on the page until its dialog is closed. */
	plan: CallPlan;
	/** Switches to the plain deposit form, for gold that is to sit in the vault with nothing borrowed. */
	onDepositOnly(): void;
}

/** The two typed amounts and the plan they make, shared by the form with and without the choice of USDC. */
interface FieldsProps extends VaultDepositBorrowFormProps {
	flow: DepositAndBorrow;
	depositTyped: string;
	borrowTyped: string;
	setDepositTyped(text: string): void;
	setBorrowTyped(text: string): void;
	/** The choice of what to receive, in a build that carries the GSUSD/USDC route; undefined in one that does not. */
	receive?: { usdc: boolean; onChange(usdc: boolean): void; sale: BorrowSale };
}

const NO_CALLS: readonly PlannedCall[] = [];
/** A failed sale step is about GSUSD, not the collateral the rest of the plan moves. */
const SALE_STEP_SYMBOLS = { 'approve-sell': 'GSUSD', sell: 'GSUSD' } as const;

/** The review cannot open without a plan, so this is never read; it only keeps the type whole. */
const NO_SUMMARY: PlanSummary = { noun: 'deposit and borrow', verb: 'Borrowing', doneVerb: 'Borrowed', amount: '0', unit: 'GSUSD', lines: [], stepLabels: {}, done: '' };

/**
 * Opens a loan in one piece of work: the collateral to deposit and the GSUSD to borrow
 * against it, entered together and confirmed once. A wallet that batches sends the approval,
 * the deposit and the mint as one transaction; any other is asked once per step, in a dialog
 * that stays open from the review to the end.
 *
 * It is what a wallet with no vault is offered first. The separate deposit and mint forms
 * remain for a vault that already holds a position, and for a deposit with nothing borrowed.
 *
 * In a build that carries the GSUSD/USDC route the borrower may choose to receive USDC: the
 * GSUSD the mint delivers is then sold on that pool as the last steps of the same plan.
 */
export const VaultDepositBorrowForm: FC<VaultDepositBorrowFormProps> = (props) => {
	const [depositTyped, setDepositTyped] = useState('');
	const [borrowTyped, setBorrowTyped] = useState('');
	const flow = useDepositAndBorrow(depositTyped, borrowTyped);
	const fields = { ...props, flow, depositTyped, borrowTyped, setDepositTyped, setBorrowTyped };
	// Without the route nothing of the sale is read or rendered: the form is the one it was.
	return getUsdcRoute(flow.chainId) ? <FieldsWithReceiveChoice {...fields} /> : <Fields {...fields} />;
};

/**
 * The form with the choice of what to receive. `?receive=usdc` in the address starts it on
 * USDC, so a link can lead straight to a loan taken in dollars; anything else starts on GSUSD.
 */
const FieldsWithReceiveChoice: FC<FieldsProps> = (props) => {
	const [searchParams] = useSearchParams();
	const [usdc, setUsdc] = useState(() => searchParams.get('receive') === 'usdc');
	const sale = useBorrowSale(props.flow.chainId, props.flow.mintFee?.received, usdc);
	return <Fields {...props} receive={{ usdc, onChange: setUsdc, sale }} />;
};

const Fields: FC<FieldsProps> = ({ plan, onDepositOnly, flow, depositTyped, borrowTyped, setDepositTyped, setBorrowTyped, receive }) => {
	const [pickerOpen, setPickerOpen] = useState(false);
	const { setSelectedToken } = useVaultStateActions();
	const { chainId, token, simulation, mintFee, borrowMax } = flow;
	const activeTokens = useActiveCollateralTokens(chainId as GoldVaultChainId);
	const onlyOne = useOnlyCollateral(activeTokens);
	// Offered to a reader with nothing to deposit; a balance still being read is not one.
	const buyUrl = token && (flow.balance === 0n || !flow.connected) ? collateralBuyUrl(token.address) : undefined;
	// With USDC chosen the plan is the loan and then the sale, or nothing: a loan whose sale
	// cannot be offered is never sent as if GSUSD had been chosen.
	const sale = receive?.usdc ? receive.sale : undefined;
	const loanCalls = flow.calls;
	const saleCalls = sale?.calls;
	const calls = useMemo(() => {
		if (!saleCalls) return loanCalls;
		return loanCalls.length > 0 && saleCalls.length > 0 ? [...loanCalls, ...saleCalls] : NO_CALLS;
	}, [loanCalls, saleCalls]);
	const check = usePlanCheck(calls, calls.length > 0);

	const handleTokenSelected = useCallback(
		(picked: Token) => {
			setSelectedToken(picked.address as `0x${string}`);
			setPickerOpen(false);
		},
		[setSelectedToken]
	);
	const handleDepositMax = useCallback(() => {
		if (flow.balance === undefined || !token) return;
		setDepositTyped(toInputAmount(flow.balance, token.decimals));
	}, [flow.balance, token, setDepositTyped]);
	// Whole dollars only, as on the mint tab: a fractional digit is refused at the keystroke.
	const handleBorrowChange = useCallback((event: ChangeEvent<HTMLInputElement>) => {
		if (!withinDecimals(event.target.value, MINT_DECIMALS)) return;
		setBorrowTyped(event.target.value);
	}, [setBorrowTyped]);

	const summary = useMemo(
		() =>
			simulation && mintFee && flow.borrow.value !== undefined && flow.deposit.canonical !== ''
				? depositAndBorrowSummary({
						deposit: flow.deposit.canonical,
						symbol: flow.symbol,
						borrow: flow.borrow.value,
						mintFee,
						ratioPercent: simulation.newRatioPercent,
						liquidationPrice: simulation.newLiquidationPrice,
						sale: sale?.figures,
						saleWarning: sale?.warning,
					})
				: NO_SUMMARY,
		[simulation, mintFee, flow.borrow.value, flow.deposit.canonical, flow.symbol, sale?.figures, sale?.warning]
	);

	const clear = useCallback(() => {
		setDepositTyped('');
		setBorrowTyped('');
	}, [setDepositTyped, setBorrowTyped]);
	const problem = flow.problem ?? sale?.problem;

	return (
		<div className="flex flex-col gap-3">
			<TokenSelectionDialog
				open={pickerOpen}
				description="Select a gold token to deposit as collateral"
				setOpen={setPickerOpen}
				onTokenSelected={handleTokenSelected}
				title="Select Collateral"
				tokens={activeTokens}
			/>
			<TokenInput
				id="open-deposit-amount"
				label="You deposit"
				amount={depositTyped}
				onChooseToken={() => setPickerOpen(true)}
				onChangeAmount={setDepositTyped}
				onMax={handleDepositMax}
				selectedToken={token}
				disableTokenSelection={onlyOne}
				showMax={true}
				usdValue={flow.depositUsd}
				reason={flow.deposit.reason}
				note={
					token && (
						<FirstDepositNote
							symbol={token.symbol ?? 'gold'}
							decimals={token.decimals}
							// An amount that is refused already says why; the minimum would only be a second line about it.
							least={flow.deposit.reason ? undefined : flow.leastDeposit}
							deposit={flow.deposit.value}
							minDebtLabel={flow.minDebtLabel}
							buyUrl={buyUrl}
						/>
					)
				}
			/>

			<div className="rounded-lg border border-input bg-muted/40 p-3.5 transition-colors focus-within:border-ring/60">
				<div className="mb-2 flex items-center justify-between gap-3">
					<label htmlFor="open-borrow-amount" className="label-mono text-xs text-muted-foreground">
						You borrow
					</label>
					{borrowMax !== undefined && borrowMax > 0n ? (
						<Button
							variant="link"
							size="xs"
							className="-my-3 -mr-2 min-h-11 justify-end px-2"
							onClick={() => setBorrowTyped(borrowMax.toString())}
						>
							<span className="nums whitespace-nowrap">Max: {borrowMax.toLocaleString('en-US')} GSUSD</span>
						</Button>
					) : (
						<span className="nums text-xs text-muted-foreground">Minimum {flow.minDebtLabel}</span>
					)}
				</div>
				<div className="flex items-center justify-between gap-3">
					<Input
						id="open-borrow-amount"
						inputMode="numeric"
						aria-invalid={flow.borrow.reason ? true : undefined}
						aria-describedby={flow.borrow.reason ? 'open-borrow-amount-reason' : undefined}
						className="nums min-h-11 border-0 bg-transparent p-0 text-2xl font-medium shadow-none focus-visible:ring-0"
						placeholder="0"
						onChange={handleBorrowChange}
						value={borrowTyped}
					/>
					<TokenPill symbol="GSUSD" />
				</div>
				<AmountReason id="open-borrow-amount-reason" reason={flow.borrow.reason} />
				{!flow.borrow.reason && mintFee && mintFee.fee > 0n && (
					<span className="mt-2 block text-xs text-muted-foreground">
						{sale ? 'The mint sends you' : 'You receive'}{' '}
						<span className="nums text-foreground">{formatTokenAmount(mintFee.received, 18, 6)} GSUSD</span> after the{' '}
						{formatFeeBps(mintFee.bps)} mint fee{sale ? `, and that is what is sold for ${sale.symbol}` : ''}. Your vault owes the full amount.
					</span>
				)}
			</div>

			{receive && (
				<div className="flex flex-col gap-2">
					<ReceiveChoice symbol={receive.sale.symbol} usdc={receive.usdc} onChange={receive.onChange} />
					{sale?.figures && (
						<p className="text-xs leading-relaxed text-muted-foreground">
							You receive about <span className="nums text-foreground">{proceedsFigure(sale.figures)}</span>, at{' '}
							<span className="nums text-foreground">{salePriceFigure(sale.figures)}</span>.
						</p>
					)}
					{/* With a wallet the reason stands by the button; without one the guard has only Connect there. */}
					{sale?.problem && !flow.connected && (
						<p role="alert" className="text-xs leading-relaxed text-destructive">
							{sale.problem}
						</p>
					)}
					{sale && !sale.figures && (sale.waiting ?? sale.depth) && (
						<p className="text-xs leading-relaxed text-muted-foreground">{sale.waiting ?? sale.depth}</p>
					)}
					{sale?.warning && (
						<p className="rounded-lg border border-warning/20 bg-warning-soft px-3 py-2 text-xs leading-relaxed text-warning">{sale.warning}</p>
					)}
				</div>
			)}

			{simulation && (
				<PositionSummary
					ratios={flow.ratios}
					currentRatioPercent={simulation.currentRatioPercent}
					newRatioPercent={simulation.newRatioPercent}
					currentLiquidationPrice={simulation.currentLiquidationPrice}
					newLiquidationPrice={simulation.newLiquidationPrice}
					currentDebt={flow.currentDebt}
					newDebt={simulation.newDebt}
					isValid={simulation.isValid}
					// Said once: the field above already names what is wrong with the amount.
					errorMessage={flow.borrow.reason ? undefined : simulation.errorMessage}
				/>
			)}

			<div className="mt-2 flex flex-col gap-2">
				<PlanDialog calls={calls} summary={summary} plan={plan} check={check} wording={{ paySymbol: flow.symbol, stepSymbols: SALE_STEP_SYMBOLS }} onClosed={clear}>
					{({ open, blocked }) => (
						<Guard.Connection>
							<Guard.Chain chainId={chainId as GoldVaultChainId}>
								<Button size="lg" fullWidth disabled={calls.length === 0 || Boolean(blocked)} onClick={open}>
									Deposit and borrow
								</Button>
								{(problem ?? blocked) && (
									<p role="alert" className="text-sm leading-relaxed text-destructive">
										{problem ?? blocked}
									</p>
								)}
								{calls.length > 0 && !blocked && (
									<p className="text-xs leading-relaxed text-muted-foreground">{modeSentence(plan.mode, calls.length)}</p>
								)}
							</Guard.Chain>
						</Guard.Connection>
					)}
				</PlanDialog>
				<Button variant="link" size="sm" className="min-h-11 self-center" onClick={onDepositOnly}>
					Deposit without borrowing
				</Button>
			</div>
		</div>
	);
};
