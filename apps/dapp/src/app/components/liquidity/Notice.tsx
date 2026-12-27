import type { FC } from 'react';

/** A line that says why the form is off, or that it is still reading the pool. */
export const Notice: FC<{ tone: 'muted' | 'warning'; children: string }> = ({ tone, children }) => (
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
