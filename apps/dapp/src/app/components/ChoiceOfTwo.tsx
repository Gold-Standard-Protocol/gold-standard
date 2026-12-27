import { type KeyboardEvent, useRef } from 'react';

interface Option<T extends string> {
	value: T;
	label: string;
}

interface ChoiceOfTwoProps<T extends string> {
	/** What is being chosen, for a screen reader: the group itself shows no heading. */
	label: string;
	options: readonly [Option<T>, Option<T>];
	value: T;
	onChange(value: T): void;
}

const MOVES: Readonly<Record<string, 1 | -1>> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/**
 * A choice between two ways to use the form under it.
 *
 * A radio group of two, built the way the tab strip is so it reads as part of the same card.
 * One stop in the tab order, on the chosen option; the arrow keys move the choice, as they do
 * between native radio buttons.
 */
export function ChoiceOfTwo<T extends string>({ label, options, value, onChange }: ChoiceOfTwoProps<T>) {
	const buttons = useRef<(HTMLButtonElement | null)[]>([]);
	const chosen = options[1].value === value ? 1 : 0;

	const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		const move = MOVES[event.key];
		if (move === undefined) return;
		event.preventDefault();
		const next = (chosen + move + options.length) % options.length;
		onChange(options[next].value);
		buttons.current[next]?.focus();
	};

	return (
		<div
			role="radiogroup"
			aria-label={label}
			className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-muted p-1"
			onKeyDown={handleKeyDown}
		>
			{options.map((option, index) => {
				const checked = index === chosen;
				return (
					<button
						key={option.value}
						ref={(element) => {
							buttons.current[index] = element;
						}}
						type="button"
						role="radio"
						aria-checked={checked}
						tabIndex={checked ? 0 : -1}
						onClick={() => onChange(option.value)}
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
}
