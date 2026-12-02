/**
 * The older way to copy: a field off the screen is selected and the browser is asked to copy
 * the selection. It works where the clipboard API is refused or missing: wallet browsers,
 * embedded pages and pages that are not focused. True when the browser says it copied.
 */
function copyBySelection(text: string): boolean {
	const field = document.createElement('textarea');
	field.value = text;
	field.setAttribute('readonly', '');
	field.setAttribute('aria-hidden', 'true');
	field.style.position = 'fixed';
	field.style.top = '0';
	field.style.left = '-9999px';
	field.style.opacity = '0';
	const focused = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
	document.body.appendChild(field);
	try {
		field.focus();
		field.select();
		field.setSelectionRange(0, text.length);
		return typeof document.execCommand === 'function' && document.execCommand('copy');
	} catch {
		return false;
	} finally {
		field.remove();
		focused?.focus();
	}
}

/** Copies text with the clipboard API and, where that is refused or missing, by selection. True when one of them copied it. */
export async function copyText(text: string): Promise<boolean> {
	try {
		if (navigator.clipboard?.writeText) {
			await navigator.clipboard.writeText(text);
			return true;
		}
	} catch {
		// Refused: fall through to the selection route.
	}
	return copyBySelection(text);
}
