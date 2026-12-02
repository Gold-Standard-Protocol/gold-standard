import type { Hash } from 'viem';
import type { PlannedCall } from './planCalls';
import { runBatch, runSteps, type BatchStatus, type PlanDeps, type PlanState, type StepOutcome } from './runPlan';

const call = (step: PlannedCall['step']): PlannedCall => ({
	step,
	address: '0x00000000000000000000000000000000000000A1',
	abi: [],
	functionName: step,
	args: [],
});
const CALLS = [call('approve-pay'), call('buy'), call('pool-deposit')];
const hashOf = (index: number): Hash => `0x${String(index + 1).padStart(64, '0')}`;

interface Script {
	check?: (call: PlannedCall) => Promise<void>;
	send?: (call: PlannedCall) => Promise<Hash>;
	wait?: (hash: Hash) => Promise<StepOutcome>;
	sendBatch?: () => Promise<string>;
	batchStatus?: () => Promise<BatchStatus>;
	proposes?: boolean;
}

function harness(script: Script = {}) {
	const states: PlanState[] = [];
	const events: string[] = [];
	let current = true;
	let sent = 0;
	const deps: PlanDeps = {
		check: async (planned) => {
			events.push(`check:${planned.step}`);
			await script.check?.(planned);
		},
		send: async (planned) => {
			events.push(`send:${planned.step}`);
			if (script.send) return script.send(planned);
			sent += 1;
			return hashOf(sent - 1);
		},
		wait: async (hash) => {
			events.push('wait');
			return script.wait ? script.wait(hash) : 'success';
		},
		sendBatch: async () => {
			events.push('sendBatch');
			return script.sendBatch ? script.sendBatch() : 'batch-1';
		},
		batchStatus: async () => {
			events.push('status');
			return script.batchStatus ? script.batchStatus() : { status: 'success', hash: hashOf(9) };
		},
		proposes: script.proposes ?? false,
		onConfirmed: () => events.push('confirmed'),
		pause: async () => {
			events.push('pause');
		},
	};
	return {
		states,
		events,
		abandon: () => {
			current = false;
		},
		run: { deps, emit: (state: PlanState) => states.push(state), isCurrent: () => current },
		last: () => states[states.length - 1],
		phases: () => states.map((state) => state.phase),
	};
}

describe('runSteps', () => {
	it('checks, sends and confirms each call in order, then is done', async () => {
		const h = harness();
		await runSteps(CALLS, 0, [], h.run);
		expect(h.events).toEqual([
			'check:approve-pay', 'send:approve-pay', 'wait', 'confirmed',
			'check:buy', 'send:buy', 'wait', 'confirmed',
			'check:pool-deposit', 'send:pool-deposit', 'wait', 'confirmed',
		]);
		expect(h.last()).toMatchObject({ phase: 'done', mode: 'steps', completed: 3, hashes: [hashOf(0), hashOf(1), hashOf(2)] });
	});

	it('never asks the wallet for a call the chain would refuse', async () => {
		const refusal = new Error('Too much requested');
		const h = harness({ check: async (planned) => { if (planned.step === 'buy') throw refusal; } });
		await runSteps(CALLS, 0, [], h.run);
		expect(h.events).not.toContain('send:buy');
		expect(h.last()).toMatchObject({ phase: 'failed', completed: 1, failure: { kind: 'check', error: refusal } });
	});

	it('stops where the wallet refuses and keeps what had confirmed', async () => {
		const refusal = new Error('User rejected the request.');
		const h = harness({ send: async (planned) => { if (planned.step === 'buy') throw refusal; return hashOf(0); } });
		await runSteps(CALLS, 0, [], h.run);
		expect(h.last()).toMatchObject({ phase: 'failed', completed: 1, hashes: [hashOf(0)], failure: { kind: 'wallet', error: refusal } });
		expect(h.events).not.toContain('check:pool-deposit');
	});

	it.each(['reverted', 'replaced'] as const)('stops on a transaction that was %s', async (outcome) => {
		const h = harness({ wait: async (hash) => (hash === hashOf(1) ? outcome : 'success') });
		await runSteps(CALLS, 0, [], h.run);
		expect(h.last()).toMatchObject({ phase: 'failed', completed: 1, failure: { kind: outcome, error: null } });
		expect(h.events.filter((event) => event === 'confirmed')).toHaveLength(1);
	});

	it('resumes at the call that failed, keeping the hashes before it', async () => {
		const h = harness();
		await runSteps(CALLS, 1, [hashOf(7)], h.run);
		expect(h.events[0]).toBe('check:buy');
		expect(h.events).not.toContain('send:approve-pay');
		expect(h.last()).toMatchObject({ phase: 'done', completed: 3, hashes: [hashOf(7), hashOf(0), hashOf(1)] });
	});

	it('waits again, and never sends again, while the chain cannot be read', async () => {
		let reads = 0;
		const h = harness({
			wait: async () => {
				reads += 1;
				if (reads <= 2) throw new Error('HTTP request failed');
				return 'success';
			},
		});
		await runSteps([call('buy')], 0, [], h.run);
		expect(h.events).toEqual(['check:buy', 'send:buy', 'wait', 'pause', 'wait', 'pause', 'wait', 'confirmed']);
		expect(h.states.some((state) => state.phase === 'confirming' && state.unread)).toBe(true);
		expect(h.last()).toMatchObject({ phase: 'done', unread: false });
	});

	it('falls silent once it is abandoned', async () => {
		const h = harness({ send: async () => { h.abandon(); return hashOf(0); } });
		await runSteps(CALLS, 0, [], h.run);
		expect(h.phases()).toEqual(['checking', 'wallet']);
		expect(h.events).not.toContain('wait');
	});
});

describe('runBatch', () => {
	it('sends every call at once and is done when the wallet reports success', async () => {
		const h = harness();
		await runBatch(CALLS, h.run);
		expect(h.events).toEqual(['sendBatch', 'status', 'confirmed']);
		expect(h.phases()).toEqual(['wallet', 'confirming', 'done']);
		expect(h.last()).toMatchObject({ mode: 'batch', completed: 3, hashes: [hashOf(9)] });
	});

	it('completes nothing when the wallet refuses the batch', async () => {
		const refusal = new Error('User rejected the request.');
		const h = harness({ sendBatch: async () => { throw refusal; } });
		await runBatch(CALLS, h.run);
		expect(h.last()).toMatchObject({ phase: 'failed', completed: 0, failure: { kind: 'wallet', error: refusal } });
	});

	it('keeps asking while the batch is pending or the wallet cannot be asked', async () => {
		const answers: Array<() => Promise<BatchStatus>> = [
			async () => ({ status: 'pending' }),
			async () => { throw new Error('offline'); },
			async () => ({ status: 'success', hash: hashOf(3) }),
		];
		const h = harness({ batchStatus: () => (answers.shift() as () => Promise<BatchStatus>)() });
		await runBatch(CALLS, h.run);
		expect(h.events).toEqual(['sendBatch', 'status', 'pause', 'status', 'pause', 'status', 'confirmed']);
		expect(h.states.some((state) => state.unread)).toBe(true);
		expect(h.last()).toMatchObject({ phase: 'done', unread: false, hashes: [hashOf(3)] });
	});

	it('reports a failed batch as reverted, with nothing completed', async () => {
		const h = harness({ batchStatus: async () => ({ status: 'failure', hash: hashOf(4) }) });
		await runBatch(CALLS, h.run);
		expect(h.last()).toMatchObject({ phase: 'failed', completed: 0, hashes: [hashOf(4)], failure: { kind: 'reverted' } });
		expect(h.events).not.toContain('confirmed');
	});

	it('is a proposal, not a wait, inside a Safe', async () => {
		const answers: BatchStatus[] = [{ status: 'pending' }, { status: 'success', hash: hashOf(5) }];
		const h = harness({ proposes: true, batchStatus: async () => answers.shift() as BatchStatus });
		await runBatch(CALLS, h.run);
		expect(h.phases()).toEqual(['wallet', 'proposed', 'done']);
	});

	it('falls silent once it is abandoned', async () => {
		const h = harness({ batchStatus: async () => { h.abandon(); return { status: 'pending' }; } });
		await runBatch(CALLS, h.run);
		expect(h.phases()).toEqual(['wallet', 'confirming']);
	});
});
