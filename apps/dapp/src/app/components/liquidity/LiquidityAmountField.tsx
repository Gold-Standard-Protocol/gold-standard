import { Button, Input } from '@goldstandard/ui';
import { withinDecimals } from '@goldstandard/utils';
import { TokenPill } from '../TokenPill';
import { AmountReason } from '../vault/AmountReason';
import { DUST_FIGURE, isDust } from '../../lib/format';
import { tokenFigure } from './liquidityWording';

interface LiquidityAmountFieldProps {
	id: string;
	label: string;
	symbol: string;
	decimals: number;
	amount: string;
	onChangeAmount(next: string): void;
	/** What the wallet holds of this token. Undefined while unread or with no wallet. */
	balance: bigint | undefined;
	/** True with a wallet connected: a balance that is then undefined could not be read. */
	connected: boolean;
	/** The most this field can take, when Max is on offer. */
	max: bigint | undefined;
	onMax(): void;
	disabled?: boolean;
	/** Why the amount cannot be acted on yet, shown under the field. */
	reason?: string;
}

/**
 * One of the two amount fields of the liquidity form. It looks and behaves like every other
 * amount field (TokenInput), but takes its balance from the reads the form already makes, so
 * the paired token needs no entry in the token list.
 */
export function LiquidityAmountField({
	id,
	label,
	symbol,
	decimals,
	amount,
	onChangeAmount,
	balance,
	connected,
	max,
	onMax,
	disabled,
	reason,
}: LiquidityAmountFieldProps) {
	const reasonId = `${id}-reason`;
	// A remainder too small to add is stated as such and gets no Max: Max would fill in 0.
	const balanceFigure = balance !== undefined && isDust(balance, decimals) ? `${DUST_FIGURE} ${symbol}` : tokenFigure(balance, decimals, symbol);
	const balanceLine = !connected ? undefined : balance !== undefined ? `Balance: ${balanceFigure}` : 'Balance unavailable';
	const offersMax = !disabled && max !== undefined && max > 0n && !isDust(max, decimals);

	// A digit past the token's decimals is refused at the keystroke: it would otherwise be rounded.
	const handleChange = (next: string) => {
		if (!withinDecimals(next, decimals)) return;
		onChangeAmount(next);
	};

	return (
		<div className="rounded-lg border border-input bg-muted/40 p-3.5 transition-colors focus-within:border-ring/60">
			<div className="mb-2 flex items-center justify-between gap-3">
				<label htmlFor={id} className="label-mono text-xs text-muted-foreground">
					{label}
				</label>
				{offersMax ? (
					// A 44px target in its own right: axe measures the box, not the tap-target pseudo-element.
					<Button variant="link" size="xs" className="-my-3 -mr-2 min-h-11 justify-end px-2" onClick={onMax}>
						<span className="nums whitespace-nowrap">Max: {tokenFigure(max, decimals, symbol)}</span>
					</Button>
				) : (
					balanceLine && <span className="nums whitespace-nowrap text-xs text-muted-foreground">{balanceLine}</span>
				)}
			</div>
			<div className="flex items-center justify-between gap-3">
				<Input
					id={id}
					disabled={disabled}
					inputMode="decimal"
					aria-invalid={reason ? true : undefined}
					aria-describedby={reason ? reasonId : undefined}
					className="nums min-h-11 border-0 bg-transparent p-0 text-2xl font-medium shadow-none focus-visible:ring-0 disabled:opacity-100"
					placeholder="0"
					onChange={(event) => handleChange(event.target.value)}
					value={amount}
				/>
				<TokenPill symbol={symbol} />
			</div>
			<AmountReason id={reasonId} reason={reason} />
		</div>
	);
}
