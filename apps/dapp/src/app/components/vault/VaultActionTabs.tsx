import { useEffect, useState } from 'react';
import { Button, Card, Tabs, TabsList, TabsTrigger, TabsContent } from '@goldstandard/ui';
import { useCallPlan, useVaultContext, useVaultStateActions } from '@goldstandard/hooks';
import type { VaultActionType } from '@goldstandard/hooks';
import { VaultDepositBorrowForm } from './VaultDepositBorrowForm';
import { VaultDepositForm } from './VaultDepositForm';
import { VaultMintForm } from './VaultMintForm';
import { VaultRepayForm } from './VaultRepayForm';
import { VaultWithdrawForm } from './VaultWithdrawForm';
import { VaultButton } from './VaultButton';

const tabs: { value: VaultActionType; label: string; hint: string }[] = [
	{
		value: 'deposit',
		label: 'Deposit',
		hint: 'Add tokenised gold to your vault as collateral.',
	},
	{
		value: 'mint',
		label: 'Mint',
		hint: 'Borrow GSUSD against your gold, up to a safe limit.',
	},
	{
		value: 'repay',
		label: 'Repay',
		hint: 'Return GSUSD to reduce your debt and lower liquidation risk.',
	},
	{
		value: 'withdraw',
		label: 'Withdraw',
		hint: 'Take back gold once your collateral ratio allows it.',
	},
];

/** The deposit tab's line while it offers the deposit and the loan together. */
const DEPOSIT_AND_BORROW_HINT = 'Deposit tokenised gold and borrow GSUSD against it in one go.';

export function VaultActionTabs() {
	const { state, position, userAddress } = useVaultContext();
	const { setActiveTab } = useVaultStateActions();

	// A wallet with no vault has to deposit before it can mint, so its deposit tab offers both
	// together. A vault that holds anything keeps the separate forms, and so does a position
	// that has not been read yet or could not be: nothing is assumed empty.
	const firstLoan = !userAddress || (position.position !== undefined && !position.hasPosition);
	const [depositOnly, setDepositOnly] = useState(false);
	// The choice belongs to the wallet that made it.
	useEffect(() => setDepositOnly(false), [userAddress]);
	// The run lives here and not in the form: its deposit opens the vault while its dialog is
	// still open, and the form must stay on the page until that dialog is closed.
	const plan = useCallPlan();
	const together = state.activeTab === 'deposit' && (plan.state.phase !== 'idle' || (firstLoan && !depositOnly));

	const activeHint = together ? DEPOSIT_AND_BORROW_HINT : tabs.find((tab) => tab.value === state.activeTab)?.hint;

	return (
		<Card className="p-4 sm:p-5">
			<Tabs
				value={state.activeTab}
				onValueChange={(val) => setActiveTab(val as VaultActionType)}
				className="w-full"
			>
				<TabsList className="grid w-full grid-cols-4">
					{tabs.map(tab => (
						<TabsTrigger key={tab.value} value={tab.value}>
							{tab.label}
						</TabsTrigger>
					))}
				</TabsList>

				{activeHint && (
					<p
						className="mt-4 text-center text-xs leading-relaxed text-muted-foreground text-pretty"
						aria-live="polite"
					>
						{activeHint}
					</p>
				)}

				<TabsContent value="deposit" className="mt-5">
					{together ? <VaultDepositBorrowForm plan={plan} onDepositOnly={() => setDepositOnly(true)} /> : <VaultDepositForm />}
				</TabsContent>
				<TabsContent value="mint" className="mt-5">
					<VaultMintForm />
				</TabsContent>
				<TabsContent value="repay" className="mt-5">
					<VaultRepayForm />
				</TabsContent>
				<TabsContent value="withdraw" className="mt-5">
					<VaultWithdrawForm />
				</TabsContent>
			</Tabs>

			{!together && (
				<div className="mt-5 flex flex-col gap-2">
					<VaultButton />
					{state.activeTab === 'deposit' && firstLoan && (
						<Button variant="link" size="sm" className="min-h-11 self-center" onClick={() => setDepositOnly(false)}>
							Deposit and borrow together
						</Button>
					)}
				</div>
			)}
		</Card>
	);
}
