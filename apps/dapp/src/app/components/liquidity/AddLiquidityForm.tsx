import { type FC, useEffect, useMemo, useRef, useState } from 'react';
import { useAccount } from 'wagmi';
import { TARGET_CHAIN_ID } from '@goldstandard/constants';
import {
	addLiquidityCalls,
	useCallPlan,
	usePlanCheck,
	useSwapDeadline,
	type LiquidityPoolReads,
	type PlannedCall,
} from '@goldstandard/hooks';
import { Button } from '@goldstandard/ui';
import * as Guard from '../Guard';
import { PlanDialog } from '../plan/PlanDialog';
import { toInputAmount } from '../../lib/format';
import { LiquidityAmountField } from './LiquidityAmountField';
import { draftLiquidity, type DraftSide } from './liquidityDraft';
import { addSummary, WORDING } from './liquidityWording';
import { PairValue } from './PairValue';

const NO_CALLS: readonly PlannedCall[] = [];
const GSUSD_INPUT_DECIMALS = 6;

interface Typed {
	side: DraftSide;
	text: string;
}

const EMPTY: Typed = { side: 'gsusd', text: '' };

const Notice: FC<{ tone: 'muted' | 'warning'; children: string }> = ({ tone, children }) => (
	<p
		role="status"
		className={
			tone === 'warning'
				? 'rounded-lg border border-warning/20 bg-warning-soft px-3 py-2 text-sm leading-relaxed text-warning'
				: 'rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm leading-relaxed text-muted-foreground'
		}
	>
		{children}
	</p>
);

/**
 * Adds liquidity to the GSUSD pool in the one price band the page offers. The user types one
 * amount; the other follows from the pool's price. The plan is at most three steps: an
 * approval of each token the position manager cannot yet move, then the deposit.
 */
export const AddLiquidityForm: FC<{ reads: LiquidityPoolReads }> = ({ reads }) => {
	const { address } = useAccount();
	const { config, pool, wallet, status } = reads;
	const [typed, setTyped] = useState<Typed>(EMPTY);
	const deadline = useSwapDeadline();
	const plan = useCallPlan();

	// A typed amount belongs to the account that typed it: a wallet switch starts afresh.
	const previousAccount = useRef(address);
	useEffect(() => {
		if (previousAccount.current === address) return;
		previousAccount.current = address;
		setTyped(EMPTY);
	}, [address]);

	const draft = useMemo(
		() => (pool ? draftLiquidity({ pool, wallet, connected: !!address, side: typed.side, typed: typed.text }) : undefined),
		[pool, wallet, address, typed]
	);

	const calls = useMemo(() => {
		if (!config || !pool || !address || !draft?.ready || !draft.deposit || draft.liquidity === undefined) return NO_CALLS;
		if (wallet.gsusdAllowance === undefined || wallet.pairAllowance === undefined) return NO_CALLS;
		return addLiquidityCalls({
			positionManager: config.positionManager,
			gsusd: config.gsusd,
			pairToken: config.pairToken,
			poolFee: config.poolFee,
			range: draft.range,
			sqrtPriceX96: pool.sqrtPriceX96,
			liquidity: draft.liquidity,
			gsusdAmount: draft.deposit.gsusd,
			pairAmount: draft.deposit.pair,
			gsusdAllowance: wallet.gsusdAllowance,
			pairAllowance: wallet.pairAllowance,
			account: address,
			deadline,
		});
	}, [config, pool, address, draft, wallet.gsusdAllowance, wallet.pairAllowance, deadline]);
	const check = usePlanCheck(calls, calls.length > 0);

	if (status === 'off') return null;

	const pairSymbol = pool?.pairSymbol ?? 'USDC';
	const pairDecimals = pool?.tokens.pairDecimals ?? 6;
	const figures = (amounts: { gsusd: bigint; pair: bigint }) => ({ ...amounts, pairDecimals, pairSymbol });
	const usable = status === 'ready' && !!draft?.inBand;
	const fieldText = (side: DraftSide) => (typed.side === side ? typed.text : draft?.otherText ?? '');
	const reasonFor = (side: DraftSide) => (draft?.reason?.field === side ? draft.reason.text : undefined);
	const fillMax = (side: DraftSide) => {
		const max = draft?.max[side];
		if (max === undefined) return;
		const decimals = side === 'gsusd' ? pool?.tokens.gsusdDecimals ?? 18 : pairDecimals;
		setTyped({ side, text: toInputAmount(max, decimals, side === 'gsusd' ? GSUSD_INPUT_DECIMALS : decimals) });
	};

	const summary = addSummary(figures(draft?.deposit ?? { gsusd: 0n, pair: 0n }));
	const notice =
		status === 'loading'
			? ({ tone: 'muted', text: WORDING.reading } as const)
			: status === 'error'
				? ({ tone: 'warning', text: WORDING.readFailed } as const)
				: status === 'no-pool'
					? ({ tone: 'muted', text: WORDING.noPool } as const)
					: draft && !draft.inBand
						? ({ tone: 'warning', text: WORDING.outOfBand(draft.priceE6) } as const)
						: draft?.blocker
							? ({ tone: 'warning', text: draft.blocker } as const)
							: undefined;

	return (
		<div className="flex flex-col gap-3">
			<p className="text-pretty text-sm leading-relaxed text-muted-foreground">{WORDING.bandSentence}</p>
			{notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
			<LiquidityAmountField
				id="liquidity-gsusd-amount"
				label={WORDING.gsusdLabel}
				symbol="GSUSD"
				decimals={pool?.tokens.gsusdDecimals ?? 18}
				amount={fieldText('gsusd')}
				onChangeAmount={(text) => setTyped({ side: 'gsusd', text })}
				balance={wallet.gsusdBalance}
				connected={!!address}
				max={draft?.max.gsusd}
				onMax={() => fillMax('gsusd')}
				disabled={!usable}
				reason={reasonFor('gsusd')}
			/>
			<LiquidityAmountField
				id="liquidity-pair-amount"
				label={WORDING.pairLabel(pairSymbol)}
				symbol={pairSymbol}
				decimals={pairDecimals}
				amount={fieldText('pair')}
				onChangeAmount={(text) => setTyped({ side: 'pair', text })}
				balance={wallet.pairBalance}
				connected={!!address}
				max={draft?.max.pair}
				onMax={() => fillMax('pair')}
				disabled={!usable}
				reason={reasonFor('pair')}
			/>

			{draft && status === 'ready' && (
				<dl className="space-y-1.5 text-sm">
					<div className="flex items-baseline justify-between gap-4">
						<dt className="text-muted-foreground">{WORDING.priceLabel}</dt>
						<dd className="nums text-right font-medium text-foreground">{WORDING.priceValue(draft.priceE6, pairSymbol)}</dd>
					</div>
					<div className="flex items-baseline justify-between gap-4">
						<dt className="text-muted-foreground">{WORDING.bandLabel}</dt>
						<dd className="nums text-right font-medium text-foreground">{WORDING.bandValue}</dd>
					</div>
					{draft.deposit && (
						<div className="flex items-baseline justify-between gap-4">
							<dt className="text-muted-foreground">{WORDING.depositLabel}</dt>
							<dd className="nums text-right font-medium text-foreground">
								<PairValue figures={figures(draft.deposit)} />
							</dd>
						</div>
					)}
				</dl>
			)}

			<PlanDialog
				calls={calls}
				summary={summary}
				plan={plan}
				check={check}
				wording={{ paySymbol: pairSymbol }}
				onClosed={() => setTyped(EMPTY)}
			>
				{({ open, blocked }) => (
					<Guard.Connection>
						<Guard.Chain chainId={TARGET_CHAIN_ID}>
							<Button size="lg" fullWidth disabled={calls.length === 0 || Boolean(blocked)} onClick={open}>
								{WORDING.action}
							</Button>
							{blocked && calls.length > 0 && (
								<p role="alert" className="text-sm leading-relaxed text-destructive">
									{blocked}
								</p>
							)}
						</Guard.Chain>
					</Guard.Connection>
				)}
			</PlanDialog>

			<p className="text-pretty text-xs leading-relaxed text-muted-foreground">{WORDING.risk(pairSymbol)}</p>
		</div>
	);
};
