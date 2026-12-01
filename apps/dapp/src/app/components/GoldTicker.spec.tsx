import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GoldTicker } from './GoldTicker';

vi.mock('@goldstandard/hooks', async (importOriginal) => ({
	...(await importOriginal<typeof import('@goldstandard/hooks')>()),
	useGoldPrices: () => ({ paxg: 4000, xaut: 3990, isLoading: false, isError: false }),
	useCollateralParams: () => ({ minRatioPercent: 130, liquidationRatioPercent: 110 }),
	useActiveCollateralTokens: () => undefined,
	useStabilityFeeRate: () => ({ annualPercent: 2, isLoading: false, isError: false }),
}));

afterEach(cleanup);

/**
 * WCAG 2.2.2: the tape paused only on hover and focus, so a
 * touch reader had no way to stop it.
 */
describe('GoldTicker pause control', () => {
	it('pauses and resumes the tape from a button, naming the action each time', () => {
		const { container } = render(<GoldTicker />);
		const tape = container.querySelector('.ticker');
		expect(tape?.hasAttribute('data-paused')).toBe(false);

		fireEvent.click(screen.getByRole('button', { name: 'Pause the price tape' }));
		expect(tape?.hasAttribute('data-paused')).toBe(true);

		fireEvent.click(screen.getByRole('button', { name: 'Play the price tape' }));
		expect(tape?.hasAttribute('data-paused')).toBe(false);
	});
});

describe('GoldTicker rows', () => {
	it('quotes the rate and the ratios it read, and leaves XAUT off until the vault accepts it', () => {
		const { container } = render(<GoldTicker />);
		const reading = container.querySelector('.animate-marquee:not([aria-hidden])')?.textContent ?? '';
		expect(reading).toContain('PAXG $4,000.00 / oz');
		expect(reading).not.toContain('XAUT');
		expect(reading).toContain('$1.30 of gold behind every dollar created');
		expect(reading).toContain('Liquidation 110%');
		expect(reading).toContain('Borrow at 2% a year');
		expect(reading).toContain('No protocol fee to deposit, withdraw or pay back');
	});
});
