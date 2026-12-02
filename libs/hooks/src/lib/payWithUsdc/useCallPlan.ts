import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getCallsStatus, sendCalls, simulateContract, waitForTransactionReceipt, writeContract } from '@wagmi/core';
import type { Hash } from 'viem';
import { useAccount, useCapabilities, useChainId, useConfig } from 'wagmi';
import { isRefreshedQuery } from '../tx/refreshFamilies';
import { scheduleConfirmationRefresh } from '../tx/refreshScheduler';
import { startRefreshWindow } from '../tx/refreshWindow';
import { isSafeConnector } from '../tx/safeProposal';
import { REFRESH_DELAYS_MS } from '../tx/scheduleRefreshes';
import { supportsAtomicBatch } from './batchSupport';
import { encodePlannedCall, type PlannedCall } from './planCalls';
import { IDLE_PLAN, runBatch, runSteps, type PlanDeps, type PlanMode, type PlanState, type StepOutcome } from './runPlan';

export interface CallPlan {
	/** How a run started now would reach the chain. */
	mode: PlanMode;
	state: PlanState;
	/** True from the click until the run is done or has failed. */
	isRunning: boolean;
	/** Freezes `calls` and sends them. Ignored while a run is under way. */
	start(calls: readonly PlannedCall[]): void;
	/** Sends the rest of a stopped plan, from the call that failed. Steps only: a failed batch did nothing. */
	resume(): void;
	/**
	 * True when a batch the wallet refused may be sent one transaction at a time instead. A
	 * wallet that reports it can batch may still decline to: MetaMask batches only after the
	 * user accepts an upgrade of the account, and a user who says no there must not be left
	 * with a button that can only fail. Never inside a Safe, where one transaction per step
	 * would be one proposal per step, each waiting on the owners.
	 */
	canSendInSteps: boolean;
	/** Sends a refused batch from its first call, one transaction at a time. */
	sendInSteps(): void;
	/** Forgets the run. A transaction already sent still lands; the page stops following it. */
	reset(): void;
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Sends a list of contract calls as one piece of work: as a single all-or-nothing batch
 * where the wallet can (Safe, a smart account, MetaMask after its upgrade), and otherwise one
 * transaction after another, each prompted as soon as the one before it confirms.
 *
 * The calls are frozen when the run starts. The page goes on re-quoting and re-reading while
 * a run is under way, and none of that may change what a wallet is asked to sign halfway
 * through.
 */
export function useCallPlan(): CallPlan {
	const config = useConfig();
	const queryClient = useQueryClient();
	const chainId = useChainId();
	const { address, connector } = useAccount();
	const { data: capabilities } = useCapabilities({ account: address, query: { enabled: !!address, retry: false, staleTime: 60_000 } });
	const batches = supportsAtomicBatch((capabilities as Record<number, unknown> | undefined)?.[chainId]);
	const mode: PlanMode = batches ? 'batch' : 'steps';

	const [state, setState] = useState<PlanState>(IDLE_PLAN);
	// Each run owns a number; a reset or another account takes the next one, and the run that
	// held the old one stops emitting.
	const runId = useRef(0);
	const latest = useRef(state);
	latest.current = state;

	const refresh = useCallback(() => {
		startRefreshWindow(Math.max(...REFRESH_DELAYS_MS) + 1_000);
		scheduleConfirmationRefresh(() => {
			void queryClient.invalidateQueries({ predicate: isRefreshedQuery });
		});
	}, [queryClient]);

	const begin = useCallback(
		(calls: readonly PlannedCall[], from: number, hashes: readonly Hash[], runMode: PlanMode) => {
			if (!address || calls.length === 0) return;
			runId.current += 1;
			const id = runId.current;
			const deps: PlanDeps = {
				check: async (call) => {
					await simulateContract(config, {
						account: address,
						address: call.address,
						abi: call.abi,
						functionName: call.functionName,
						args: call.args,
					});
				},
				send: (call) =>
					writeContract(config, {
						account: address,
						address: call.address,
						abi: call.abi,
						functionName: call.functionName,
						args: call.args,
					}),
				wait: async (hash) => {
					let replaced = false;
					const receipt = await waitForTransactionReceipt(config, {
						hash,
						// A speed-up is the same call at a higher fee; a cancel or another transaction is not.
						onReplaced: (replacement) => {
							if (replacement.reason !== 'repriced') replaced = true;
						},
					});
					const outcome: StepOutcome = replaced ? 'replaced' : receipt.status === 'success' ? 'success' : 'reverted';
					return outcome;
				},
				sendBatch: async (batch) => {
					const sent = await sendCalls(config, {
						account: address,
						calls: batch.map((call) => ({ to: call.address, data: encodePlannedCall(call) })),
						forceAtomic: true,
					});
					return sent.id;
				},
				batchStatus: async (batchId) => {
					const result = await getCallsStatus(config, { id: batchId });
					const status = result.status === 'success' || result.status === 'failure' ? result.status : 'pending';
					return { status, hash: result.receipts?.[0]?.transactionHash };
				},
				proposes: isSafeConnector(connector),
				onConfirmed: refresh,
				pause,
			};
			const run = { deps, emit: setState, isCurrent: () => runId.current === id };
			void (runMode === 'batch' ? runBatch(calls, run) : runSteps(calls, from, hashes, run));
		},
		[address, config, connector, refresh]
	);

	const isRunning = state.phase === 'checking' || state.phase === 'wallet' || state.phase === 'confirming' || state.phase === 'proposed';

	const start = useCallback(
		(calls: readonly PlannedCall[]) => {
			const phase = latest.current.phase;
			if (phase !== 'idle' && phase !== 'done' && phase !== 'failed') return;
			begin(calls, 0, [], mode);
		},
		[begin, mode]
	);

	const resume = useCallback(() => {
		const stopped = latest.current;
		if (stopped.phase !== 'failed' || stopped.mode !== 'steps') return;
		begin(stopped.calls, stopped.completed, stopped.hashes.slice(0, stopped.completed), 'steps');
	}, [begin]);

	const proposes = isSafeConnector(connector);
	const canSendInSteps = state.phase === 'failed' && state.mode === 'batch' && state.failure?.kind === 'wallet' && !proposes;
	const sendInSteps = useCallback(() => {
		const stopped = latest.current;
		if (stopped.phase !== 'failed' || stopped.mode !== 'batch' || stopped.failure?.kind !== 'wallet' || proposes) return;
		begin(stopped.calls, 0, [], 'steps');
	}, [begin, proposes]);

	const reset = useCallback(() => {
		runId.current += 1;
		setState(IDLE_PLAN);
	}, []);

	// A run belongs to the account and chain that started it.
	const scope = `${chainId}:${address ?? ''}`;
	const previousScope = useRef(scope);
	useEffect(() => {
		if (previousScope.current === scope) return;
		previousScope.current = scope;
		reset();
	}, [scope, reset]);

	// Leaving the page abandons the run; nothing may set state on a hook that is gone.
	useEffect(
		() => () => {
			runId.current += 1;
		},
		[]
	);

	return { mode, state, isRunning, start, resume, canSendInSteps, sendInSteps, reset };
}
