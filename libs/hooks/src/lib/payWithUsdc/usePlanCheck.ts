import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { BaseError, ContractFunctionRevertedError, type Address } from 'viem';
import { useAccount, usePublicClient } from 'wagmi';
import { planSignature, type PlannedCall } from './planCalls';

/**
 * What the chain says about a whole plan before anything is signed.
 *  - `ok`: every call would be accepted, in order, each on the state the last one left.
 *  - `fails`: call `index` would be refused; `error` carries the reason.
 *  - `unknown`: the node could not be asked. Nothing is known, so nothing is blocked: in
 *    steps each call is still checked alone before its prompt, and a batch is all or nothing.
 *  - `checking`: the answer is on its way.
 */
export type PlanCheck =
	| { status: 'ok' }
	| { status: 'fails'; index: number; error: Error }
	| { status: 'unknown' }
	| { status: 'checking' };

/** How often a plan is checked again: the pool price and the debt both move under it. */
const PLAN_CHECK_INTERVAL_MS = 15_000;

interface SimulatedCall {
	status: 'success' | 'failure';
	error?: Error;
}

/** The first refusal among the simulated calls, or `ok`. Pure and exported for tests. */
export function readPlanCheck(results: readonly SimulatedCall[]): PlanCheck {
	const index = results.findIndex((result) => result.status === 'failure');
	if (index === -1) return { status: 'ok' };
	return { status: 'fails', index, error: results[index].error ?? new Error('The call would revert.') };
}

/**
 * True when a failed simulation was a call reverting, which is an answer about the plan. A
 * node without eth_simulateV1, a rate limit and a dropped request are not: they say nothing.
 */
function isRevert(error: unknown): error is BaseError {
	return error instanceof BaseError && Boolean(error.walk((cause) => cause instanceof ContractFunctionRevertedError));
}

/**
 * Simulates a whole plan from the connected account in one request (eth_simulateV1), so the
 * button that starts it can say why the plan would fail before a wallet is opened. A single
 * call cannot be simulated alone here: the deposit only works on the state the purchase
 * leaves behind.
 */
export function usePlanCheck(calls: readonly PlannedCall[], enabled: boolean): PlanCheck {
	const { address } = useAccount();
	const client = usePublicClient();
	const signature = planSignature(calls);
	const active = enabled && !!address && !!client && calls.length > 0;

	const { data } = useQuery({
		queryKey: ['planCheck', client?.chain?.id, address, signature],
		enabled: active,
		refetchInterval: PLAN_CHECK_INTERVAL_MS,
		retry: false,
		// A new quote or the deadline's next minute makes a new plan of the same shape. The last
		// verdict stands until the new one arrives, so the Confirm button does not blink off
		// every few seconds; the check is advice, and each call is checked again as it is sent.
		placeholderData: keepPreviousData,
		queryFn: async (): Promise<PlanCheck> => {
			if (!client || !address) return { status: 'unknown' };
			try {
				const { results } = await client.simulateCalls({
					account: address as Address,
					calls: calls.map((call) => ({ to: call.address, abi: call.abi, functionName: call.functionName, args: call.args })),
				});
				return readPlanCheck(results as readonly SimulatedCall[]);
			} catch (error) {
				return isRevert(error) ? { status: 'fails', index: 0, error } : { status: 'unknown' };
			}
		},
	});

	if (!active) return { status: 'unknown' };
	return data ?? { status: 'checking' };
}
