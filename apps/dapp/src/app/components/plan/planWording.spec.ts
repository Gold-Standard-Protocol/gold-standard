import { BaseError, ContractFunctionExecutionError, ContractFunctionRevertedError } from 'viem';
import { describeTxError } from '../../lib/txError';
import { IDLE_PLAN, type PlanState, type PlannedCall } from '@goldstandard/hooks';
import { describeCallError, describeFailure, modeSentence, premiumWarning, stepStatus, stoppedAfterSentence } from './planWording';

const call = (step: PlannedCall['step']): PlannedCall => ({
	step,
	address: '0x00000000000000000000000000000000000000A1',
	abi: [],
	functionName: step,
	args: [],
});
const calls = [call('approve-pay'), call('buy'), call('pool-deposit')];
const run = (state: Partial<PlanState>): PlanState => ({ ...IDLE_PLAN, calls, ...state });
const statuses = (state: PlanState) => calls.map((_, index) => stepStatus(state, index));

describe('stepStatus', () => {
	it('shows every step as to do before a run', () => {
		expect(statuses(run({}))).toEqual(['waiting', 'waiting', 'waiting']);
	});

	it('follows a run one step at a time', () => {
		expect(statuses(run({ phase: 'checking', completed: 0 }))).toEqual(['checking', 'waiting', 'waiting']);
		expect(statuses(run({ phase: 'wallet', completed: 1 }))).toEqual(['done', 'wallet', 'waiting']);
		expect(statuses(run({ phase: 'confirming', completed: 1 }))).toEqual(['done', 'confirming', 'waiting']);
		expect(statuses(run({ phase: 'failed', completed: 1 }))).toEqual(['done', 'failed', 'waiting']);
		expect(statuses(run({ phase: 'done', completed: 3 }))).toEqual(['done', 'done', 'done']);
	});

	it('gives every step of a batch the same fate', () => {
		expect(statuses(run({ mode: 'batch', phase: 'wallet' }))).toEqual(['wallet', 'wallet', 'wallet']);
		expect(statuses(run({ mode: 'batch', phase: 'confirming' }))).toEqual(['confirming', 'confirming', 'confirming']);
		expect(statuses(run({ mode: 'batch', phase: 'proposed' }))).toEqual(['confirming', 'confirming', 'confirming']);
		expect(statuses(run({ mode: 'batch', phase: 'failed' }))).toEqual(['failed', 'failed', 'failed']);
		expect(statuses(run({ mode: 'batch', phase: 'done', completed: 3 }))).toEqual(['done', 'done', 'done']);
	});
});

describe('modeSentence', () => {
	it('says how many times the wallet asks', () => {
		expect(modeSentence('steps', 4)).toContain('ask you 4 times');
		expect(modeSentence('batch', 4)).toContain('one transaction');
		expect(modeSentence('batch', 1)).toBe('Your wallet will ask you to confirm once.');
	});
});

describe('describeFailure', () => {
	const wording = { paySymbol: 'USDC' };

	it('has fixed words for a mined failure and for a cancelled transaction', () => {
		expect(describeFailure({ kind: 'reverted', error: null }, calls[1], wording)).toContain('failed on-chain');
		expect(describeFailure({ kind: 'replaced', error: null }, calls[1], wording)).toContain('cancelled');
	});

	it('reads a wallet refusal as a rejection, not a failure', () => {
		const rejection = new BaseError('User rejected the request.');
		expect(describeFailure({ kind: 'wallet', error: rejection }, calls[1], wording)).toBe(
			'You rejected the transaction in your wallet.'
		);
	});

	it('never returns nothing', () => {
		expect(describeFailure(undefined, undefined, wording)).toBe('This step did not complete.');
		expect(describeFailure({ kind: 'check', error: null }, calls[0], wording)).toBe('This step did not complete.');
	});
});

describe('premiumWarning', () => {
	const E18 = 10n ** 18n;

	it('says nothing while the purchase costs about a dollar per GSUSD', () => {
		expect(premiumWarning(500_250_000n, 6, 500n * E18, 'USDC')).toBeUndefined();
		expect(premiumWarning(504_990_000n, 6, 500n * E18, 'USDC')).toBeUndefined();
	});

	it('names the premium from one percent on', () => {
		expect(premiumWarning(513_080_000n, 6, 500n * E18, 'USDC')).toContain('about 2.6% more than one USDC');
	});

	it('says nothing until the cost is known', () => {
		expect(premiumWarning(undefined, 6, 500n * E18, 'USDC')).toBeUndefined();
		expect(premiumWarning(1n, undefined, 500n * E18, 'USDC')).toBeUndefined();
	});
});

describe('stoppedAfterSentence', () => {
	const opening = [call('approve-collateral'), call('deposit'), call('mint')];
	const own = { deposit: 'Your collateral was deposited and nothing was borrowed.' };

	it('says only that the earlier steps stay done when the plan has no sentence of its own', () => {
		expect(stoppedAfterSentence(calls, 1, undefined)).toBe('The step before it confirmed and stays done.');
		expect(stoppedAfterSentence(calls, 2, undefined)).toBe('The 2 steps before it confirmed and stay done.');
		expect(stoppedAfterSentence(opening, 1, own)).toBe('The step before it confirmed and stays done.');
	});

	it('uses the sentence the plan gives for the last step that confirmed', () => {
		expect(stoppedAfterSentence(opening, 2, own)).toBe('Your collateral was deposited and nothing was borrowed.');
		// Without the approval the deposit is the first step, and the sentence is the same.
		expect(stoppedAfterSentence(opening.slice(1), 1, own)).toBe('Your collateral was deposited and nothing was borrowed.');
	});
});

describe('describeFailure for a vault step', () => {
	const refused = (reason: string) =>
		new ContractFunctionExecutionError(new ContractFunctionRevertedError({ abi: [], functionName: 'mint', message: reason }), {
			abi: [],
			functionName: 'mint',
		});

	it('words a refused mint as the mint form does', () => {
		const text = describeFailure(
			{ kind: 'check', error: refused('Below min collateralisation ratio') },
			call('mint'),
			{ paySymbol: 'PAXG' }
		);
		expect(text).toBe(describeTxError(refused('Below min collateralisation ratio'), { action: 'mint', tokenSymbol: 'PAXG' }));
		expect(text).toContain('Mint less, or deposit more gold first.');
	});
});

describe('describeCallError for the sale of a loan taken in USDC', () => {
	it('reads a refused sale as a market swap of GSUSD, not as a move of the collateral', () => {
		const refusal = new Error('ERC20: transfer amount exceeds balance');
		const wording = { paySymbol: 'PAXG', stepSymbols: { sell: 'GSUSD' } };
		expect(describeCallError(refusal, call('sell'), wording)).toBe(describeTxError(refusal, { action: 'dex-swap', tokenSymbol: 'GSUSD' }));
		// A step with no symbol of its own keeps the plan's.
		expect(describeCallError(refusal, call('deposit'), wording)).toBe(describeTxError(refusal, { action: 'deposit', tokenSymbol: 'PAXG' }));
	});
});
