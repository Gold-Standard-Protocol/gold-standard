import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyText } from './copyText';

const setClipboard = (clipboard: unknown) => Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });
const setExecCommand = (run: ((command: string) => boolean) | undefined) => Object.defineProperty(document, 'execCommand', { value: run, configurable: true });

afterEach(() => {
	setClipboard(undefined);
	setExecCommand(undefined);
});

describe('copyText', () => {
	it('uses the clipboard API when the browser allows it', async () => {
		const writeText = vi.fn().mockResolvedValue(undefined);
		const exec = vi.fn().mockReturnValue(true);
		setClipboard({ writeText });
		setExecCommand(exec);
		expect(await copyText('https://example.org/points?ref=0xabc')).toBe(true);
		expect(writeText).toHaveBeenCalledWith('https://example.org/points?ref=0xabc');
		expect(exec).not.toHaveBeenCalled();
	});

	it('copies by selection when the clipboard API refuses, and leaves no field behind', async () => {
		let selected = '';
		setClipboard({ writeText: vi.fn().mockRejectedValue(new Error('NotAllowedError')) });
		setExecCommand((command) => {
			selected = (document.activeElement as HTMLTextAreaElement).value;
			return command === 'copy';
		});
		const button = document.createElement('button');
		document.body.appendChild(button);
		button.focus();
		expect(await copyText('the link')).toBe(true);
		expect(selected).toBe('the link');
		expect(document.querySelector('textarea')).toBeNull();
		expect(document.activeElement).toBe(button);
		button.remove();
	});

	it('copies by selection when there is no clipboard API at all', async () => {
		setClipboard(undefined);
		setExecCommand(() => true);
		expect(await copyText('the link')).toBe(true);
	});

	it('reports a failure when both routes are refused', async () => {
		setClipboard({ writeText: vi.fn().mockRejectedValue(new Error('NotAllowedError')) });
		setExecCommand(() => false);
		expect(await copyText('the link')).toBe(false);
		setExecCommand(undefined);
		expect(await copyText('the link')).toBe(false);
		setExecCommand(() => {
			throw new Error('refused');
		});
		expect(await copyText('the link')).toBe(false);
	});
});
