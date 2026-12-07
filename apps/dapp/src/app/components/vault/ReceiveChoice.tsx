import { type FC, type KeyboardEvent, useRef } from 'react';

interface ReceiveChoiceProps {
	/** The token the pool pays in, as the token itself names it. */
	symbol: string;
	/** True while the borrowed GSUSD is to be sold for that token. */
	usdc: boolean;
	onChange(usdc: boolean): void;
}

const MOVES: Readonly<Record<string, 1 | -1>> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/**
 * What the borrower leaves with: the GSUSD itself, or the token the GSUSD/USDC pool pays in.
 *
 * A radio group of two, built the way the tab strip is so it reads as part of the same card.
 * One stop in the tab order, on the chosen option; the arrow keys move the choice, as they do
 * between native radio buttons.
 */
export const ReceiveChoice: FC<ReceiveChoiceProps> = ({ symbol, usdc, onChange }) => {
	const options = [
		{ usdc: false, label: 'Receive GSUSD' },
		{ usdc: true, label: `Receive ${symbol}` },
	];
	const buttons = useRef<(HTMLButtonElement | null)[]>([]);
	const chosen = usdc ? 1 : 0;

	const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		const move = MOVES[event.key];
		if (move === undefined) return;
		event.preventDefault();
		const next = (chosen + move + options.length) % options.length;
		onChange(options[next].usdc);
		buttons.current[next]?.focus();
	};

	return (
		<div
			role="radiogroup"
			aria-label="What you receive"
			className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-muted p-1"
			onKeyDown={handleKeyDown}
		>
			{options.map((option, index) => {
				const checked = index === chosen;
				return (
					<button
						key={option.label}
						ref={(element) => {
							buttons.current[index] = element;
						}}
						type="button"
						role="radio"
						aria-checked={checked}
						tabIndex={checked ? 0 : -1}
						onClick={() => onChange(option.usdc)}
						className={`inline-flex min-h-11 items-center justify-center rounded-md border px-3 text-sm font-medium tracking-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
							checked ? 'border-primary bg-card text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'
						}`}
					>
						{option.label}
					</button>
				);
			})}
		</div>
	);
};
