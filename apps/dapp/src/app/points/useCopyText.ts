import { useCallback, useEffect, useRef, useState } from 'react';
import { copyText } from './copyText';

export type CopyState = 'idle' | 'copied' | 'failed';

/** How long the control says the text was copied. */
export const COPIED_FOR_MS = 2_000;

/**
 * Copies text to the clipboard and reports the outcome. Both routes of copyText can be
 * refused, so a failure is a state the caller shows, not an exception.
 */
export function useCopyText(): { state: CopyState; copy: (text: string) => Promise<void> } {
	const [state, setState] = useState<CopyState>('idle');
	const timer = useRef<ReturnType<typeof setTimeout>>();

	useEffect(() => () => clearTimeout(timer.current), []);

	const copy = useCallback(async (text: string): Promise<void> => {
		clearTimeout(timer.current);
		if (await copyText(text)) {
			setState('copied');
			timer.current = setTimeout(() => setState('idle'), COPIED_FOR_MS);
		} else {
			setState('failed');
		}
	}, []);

	return { state, copy };
}
