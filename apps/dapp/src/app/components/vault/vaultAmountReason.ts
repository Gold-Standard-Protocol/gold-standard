import { describeAmountProblem, type AmountCheck } from '@goldstandard/utils';

/** What a vault amount field is typed in, for the line under it. */
export interface AmountField {
	symbol: string;
	/** What an amount above the field's ceiling is called: "More than your balance". */
	over?: string;
	/** True for the GSUSD a mint takes: whole dollars, as GoldVault's floor and ceiling are quoted. */
	wholeOnly?: boolean;
}

/**
 * The line under a vault amount field once something has been typed, or undefined when the
 * amount is usable. One wording for every vault form, so the same mistake reads the same on
 * the deposit, mint, repay and withdraw tabs and on the combined deposit and borrow form.
 */
export function amountReason(typed: string, check: AmountCheck, field: AmountField): string | undefined {
	if (typed === '' || check.problem === undefined) return undefined;
	if (check.problem === 'too-many-decimals' && field.wholeOnly) return 'Whole GSUSD only';
	if (check.problem === 'over-balance' && field.over) return field.over;
	return describeAmountProblem(check.problem, field.symbol);
}
