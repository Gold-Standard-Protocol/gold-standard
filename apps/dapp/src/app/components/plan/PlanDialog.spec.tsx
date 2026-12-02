import { fireEvent, render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import { IDLE_PLAN, type CallPlan, type PlanCheck, type PlanState, type PlannedCall } from '@goldstandard/hooks';
import { PlanDialog, type PlanSummary } from './PlanDialog';

const call = (step: PlannedCall['step']): PlannedCall => ({
	step,
	address: '0x00000000000000000000000000000000000000A1',
	abi: [],
	functionName: step,
	args: [],
});
const CALLS = [call('approve-pay'), call('buy'), call('pool-deposit')];
const HASH = `0x${'ab'.repeat(32)}` as const;

const summary: PlanSummary = {
	noun: 'deposit',
	verb: 'Depositing',
	doneVerb: 'Deposited',
	amount: '500',
	unit: 'GSUSD',
	lines: [
		{ label: 'Costs about', value: '500.25 USDC' },
		{ label: 'Never more than', value: '502.76 USDC' },
	],
	note: 'USDC that is not spent stays in your wallet.',
	stepLabels: {
		'approve-pay': 'Allow Uniswap to take up to 502.76 USDC',
		buy: 'Buy 500.00 GSUSD with USDC on Uniswap',
		'pool-deposit': 'Deposit 500.00 GSUSD in the stability pool',
	},
	done: 'Bought and deposited 500.00 GSUSD.',
};

interface Setup {
	state?: Partial<PlanState>;
	mode?: CallPlan['mode'];
	check?: PlanCheck;
	calls?: readonly PlannedCall[];
	summary?: PlanSummary;
	canSendInSteps?: boolean;
}

function setup({ state = {}, mode = 'steps', check = { status: 'ok' }, calls = CALLS, summary: shownSummary = summary, canSendInSteps }: Setup = {}) {
	const plan: CallPlan = {
		mode,
		state: { ...IDLE_PLAN, mode, ...state },
		isRunning: false,
		start: vi.fn(),
		resume: vi.fn(),
		canSendInSteps: canSendInSteps ?? false,
		sendInSteps: vi.fn(),
		reset: vi.fn(),
	};
	const onClosed = vi.fn();
	const view = (current: CallPlan, currentCalls = calls, currentSummary = shownSummary) => (
		<PlanDialog calls={currentCalls} summary={currentSummary} plan={current} check={check} wording={{ paySymbol: 'USDC' }} onClosed={onClosed}>
			{({ open, blocked }) => (
				<>
					<button type="button" onClick={open}>
						Open
					</button>
					{blocked && <p data-testid="blocked">{blocked}</p>}
				</>
			)}
		</PlanDialog>
	);
	const utils = render(view(plan));
	fireEvent.click(screen.getByRole('button', { name: 'Open' }));
	return {
		plan,
		onClosed,
		dialog: () => within(screen.getByRole('dialog')),
		/** Renders again with another run state, as the hook would after an event. */
		advance: (next: Partial<PlanState>, nextCalls?: readonly PlannedCall[], nextSummary?: PlanSummary) =>
			utils.rerender(view({ ...plan, state: { ...IDLE_PLAN, mode, calls: CALLS, ...next } }, nextCalls, nextSummary)),
	};
}

describe('PlanDialog review', () => {
	it('states the figures, lists every step and says how the wallet will ask', () => {
		const { dialog } = setup();
		expect(dialog().getByRole('heading', { name: 'Review deposit' })).toBeTruthy();
		expect(dialog().getByText('500.25 USDC')).toBeTruthy();
		expect(dialog().getByText('502.76 USDC')).toBeTruthy();
		expect(dialog().getAllByRole('listitem')).toHaveLength(3);
		expect(dialog().getByText(/ask you 3 times, once per step/)).toBeTruthy();
		expect(dialog().getByText(/USDC that is not spent stays in your wallet/)).toBeTruthy();
	});

	it('says a batch is one transaction, all or nothing', () => {
		const { dialog } = setup({ mode: 'batch' });
		expect(dialog().getByText(/as one transaction and asks you once/)).toBeTruthy();
	});

	it('sends the plan as it stands when confirmed, once', () => {
		const { dialog, plan } = setup();
		const confirm = dialog().getByRole('button', { name: 'Confirm deposit' });
		fireEvent.click(confirm);
		fireEvent.click(confirm);
		expect(plan.start).toHaveBeenCalledTimes(1);
		expect(plan.start).toHaveBeenCalledWith(CALLS);
	});

	it('waits for the chain before it can be confirmed', () => {
		const { dialog, plan } = setup({ check: { status: 'checking' } });
		const button = dialog().getByRole('button', { name: 'Checking' });
		expect(button).toHaveProperty('disabled', true);
		fireEvent.click(button);
		expect(plan.start).not.toHaveBeenCalled();
	});

	it('refuses a plan the chain says would fail, and tells the trigger why', () => {
		const { dialog, plan } = setup({ check: { status: 'fails', index: 1, error: new Error('Too much requested') } });
		expect(dialog().getByRole('alert').textContent).toContain('Too much requested');
		expect(screen.getByTestId('blocked').textContent).toContain('Too much requested');
		expect(dialog().getByRole('button', { name: 'Confirm deposit' })).toHaveProperty('disabled', true);
		expect(plan.start).not.toHaveBeenCalled();
	});

	it('can be confirmed when the node could not check the plan', () => {
		const { dialog } = setup({ check: { status: 'unknown' } });
		expect(dialog().getByRole('button', { name: 'Confirm deposit' })).toHaveProperty('disabled', false);
	});

	it('shows a warning about the figures when the plan carries one', () => {
		const { dialog } = setup({ summary: { ...summary, warning: 'Each GSUSD costs about 2.6% more than one USDC.' } });
		expect(dialog().getByText(/2.6% more than one USDC/)).toBeTruthy();
	});
});

describe('PlanDialog while a plan runs', () => {
	it('names the step in hand and marks each step', () => {
		const { dialog, advance } = setup();
		fireEvent.click(dialog().getByRole('button', { name: 'Confirm deposit' }));
		advance({ phase: 'wallet', completed: 1, hashes: [HASH] });
		expect(dialog().getByRole('heading', { name: 'Step 2 of 3' })).toBeTruthy();
		const rows = dialog().getAllByRole('listitem');
		expect(rows[0].textContent).toContain('Confirmed');
		expect(rows[1].textContent).toContain('Waiting for your wallet');
		expect(rows[2].textContent).toContain('To do');
		expect(within(rows[0]).getByRole('link').getAttribute('href')).toContain(`/tx/${HASH}`);
	});

	it('keeps the figures that were sent when the page re-quotes', () => {
		const { dialog, advance } = setup();
		fireEvent.click(dialog().getByRole('button', { name: 'Confirm deposit' }));
		const requoted: PlanSummary = { ...summary, lines: [{ label: 'Costs about', value: '777.00 USDC' }] };
		advance({ phase: 'confirming', completed: 0, hashes: [HASH] }, [], requoted);
		expect(dialog().getByText('500.25 USDC')).toBeTruthy();
		expect(dialog().queryByText('777.00 USDC')).toBeNull();
		expect(dialog().getAllByRole('listitem')).toHaveLength(3);
	});

	it('cannot be dismissed while the wallet holds a request', () => {
		const { dialog, advance, plan } = setup();
		advance({ phase: 'wallet', completed: 0 });
		fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
		expect(screen.getByRole('dialog')).toBeTruthy();
		expect(plan.reset).not.toHaveBeenCalled();
		expect(dialog().getByRole('heading', { name: 'Step 1 of 3' })).toBeTruthy();
	});

	it('says the chain cannot be read without calling it a failure', () => {
		const { dialog, advance } = setup();
		advance({ phase: 'confirming', completed: 0, hashes: [HASH], unread: true });
		expect(dialog().getByText(/Chain read failed, retrying/)).toBeTruthy();
	});
});

describe('PlanDialog when a plan ends', () => {
	it('says what was done and clears the form when closed', () => {
		const { dialog, advance, onClosed, plan } = setup();
		advance({ phase: 'done', completed: 3, hashes: [HASH, HASH, HASH] });
		expect(dialog().getByRole('heading', { name: 'Confirmed' })).toBeTruthy();
		expect(dialog().getByText(/Bought and deposited 500.00 GSUSD/)).toBeTruthy();
		expect(dialog().getByText('Deposited')).toBeTruthy();
		fireEvent.click(dialog().getAllByRole('button', { name: 'Close' })[0]);
		expect(onClosed).toHaveBeenCalledTimes(1);
		expect(plan.reset).toHaveBeenCalledTimes(1);
	});

	it('names the step that stopped, what stays done, and offers that step again', () => {
		const { dialog, advance, plan, onClosed } = setup();
		advance({ phase: 'failed', completed: 1, hashes: [HASH], failure: { kind: 'reverted', error: null } });
		expect(dialog().getByRole('heading', { name: 'Stopped at step 2 of 3' })).toBeTruthy();
		expect(dialog().getByText(/failed on-chain.*The step before it confirmed and stays done/)).toBeTruthy();
		fireEvent.click(dialog().getByRole('button', { name: 'Try step 2 again' }));
		expect(plan.resume).toHaveBeenCalledTimes(1);
		fireEvent.click(dialog().getAllByRole('button', { name: 'Close' })[0]);
		expect(onClosed).not.toHaveBeenCalled();
	});

	it('says none of a failed batch happened and offers no partial retry', () => {
		const { dialog, advance } = setup({ mode: 'batch' });
		advance({ mode: 'batch', phase: 'failed', completed: 0, failure: { kind: 'reverted', error: null } });
		expect(dialog().getByRole('heading', { name: 'Not carried out' })).toBeTruthy();
		expect(dialog().getByText(/None of the steps happened/)).toBeTruthy();
		expect(dialog().queryByRole('button', { name: /again/ })).toBeNull();
	});

	it('offers a refused batch one step at a time, where the wallet is not a Safe', () => {
		const { dialog, advance, plan } = setup({ mode: 'batch', canSendInSteps: true });
		advance({ mode: 'batch', phase: 'failed', completed: 0, failure: { kind: 'wallet', error: new Error('User rejected the request.') } });
		expect(dialog().getByText(/can also be asked once per step instead/)).toBeTruthy();
		fireEvent.click(dialog().getByRole('button', { name: 'Send one step at a time' }));
		expect(plan.sendInSteps).toHaveBeenCalledTimes(1);
	});

	it('treats a Safe proposal as something to read and close, and clears the form', () => {
		const { dialog, advance, onClosed } = setup({ mode: 'batch' });
		advance({ mode: 'batch', phase: 'proposed', completed: 0 });
		expect(dialog().getByRole('heading', { name: 'Proposed to your Safe' })).toBeTruthy();
		expect(dialog().getByText(/Nothing has changed on-chain yet/)).toBeTruthy();
		fireEvent.click(dialog().getAllByRole('button', { name: 'Close' })[0]);
		expect(onClosed).toHaveBeenCalledTimes(1);
	});
});
