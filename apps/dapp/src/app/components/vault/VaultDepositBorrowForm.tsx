import { type ChangeEvent, type FC, useCallback, useMemo, useState } from 'react';
import { Button, Input } from '@goldstandard/ui';
import {
	useActiveCollateralTokens,
	usePlanCheck,
	useVaultStateActions,
	type CallPlan,
} from '@goldstandard/hooks';
import type { GoldVaultChainId } from '@goldstandard/constants';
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
import { depositAndBorrowSummary } from './depositAndBorrowWording';
import { PositionSummary } from './PositionSummary';
import { useDepositAndBorrow } from './useDepositAndBorrow';
import { MINT_DECIMALS } from './useVaultAmount';

interface VaultDepositBorrowFormProps {
	/** The run, owned by the tabs: they keep this form on the page until its dialog is closed. */
	plan: CallPlan;
	/** Switches to the plain deposit form, for gold that is to sit in the vault with nothing borrowed. */
	onDepositOnly(): void;
}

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
 */
export const VaultDepositBorrowForm: FC<VaultDepositBorrowFormProps> = ({ plan, onDepositOnly }) => {
	const [depositTyped, setDepositTyped] = useState('');
	const [borrowTyped, setBorrowTyped] = useState('');
	const [pickerOpen, setPickerOpen] = useState(false);
	const { setSelectedToken } = useVaultStateActions();
	const flow = useDepositAndBorrow(depositTyped, borrowTyped);
	const { chainId, token, simulation, mintFee, borrowMax, calls } = flow;
	const activeTokens = useActiveCollateralTokens(chainId as GoldVaultChainId);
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
	}, [flow.balance, token]);
	// Whole dollars only, as on the mint tab: a fractional digit is refused at the keystroke.
	const handleBorrowChange = useCallback((event: ChangeEvent<HTMLInputElement>) => {
		if (!withinDecimals(event.target.value, MINT_DECIMALS)) return;
		setBorrowTyped(event.target.value);
	}, []);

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
					})
				: NO_SUMMARY,
		[simulation, mintFee, flow.borrow.value, flow.deposit.canonical, flow.symbol]
	);

	const clear = useCallback(() => {
		setDepositTyped('');
		setBorrowTyped('');
	}, []);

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
				showMax={true}
				reason={flow.deposit.reason}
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
						<span className="text-xs text-muted-foreground">Whole dollars only</span>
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
						You receive <span className="nums text-foreground">{formatTokenAmount(mintFee.received, 18, 6)} GSUSD</span> after the{' '}
						{formatFeeBps(mintFee.bps)} mint fee. Your vault owes the full amount.
					</span>
				)}
			</div>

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
					errorMessage={simulation.errorMessage}
				/>
			)}

			<div className="mt-2 flex flex-col gap-2">
				<PlanDialog calls={calls} summary={summary} plan={plan} check={check} wording={{ paySymbol: flow.symbol }} onClosed={clear}>
					{({ open, blocked }) => (
						<Guard.Connection>
							<Guard.Chain chainId={chainId as GoldVaultChainId}>
								<Button size="lg" fullWidth disabled={calls.length === 0 || Boolean(blocked)} onClick={open}>
									Deposit and borrow
								</Button>
								{(flow.problem ?? blocked) && (
									<p role="alert" className="text-sm leading-relaxed text-destructive">
										{flow.problem ?? blocked}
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
