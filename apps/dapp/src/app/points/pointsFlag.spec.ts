import { describe, expect, it } from 'vitest';
import { POINTS_ENABLED, pointsEnabled } from './pointsFlag';

describe('pointsEnabled', () => {
	it('is on only for the exact text true', () => {
		expect(pointsEnabled({ VITE_LEDGER_ENABLED: 'true' })).toBe(true);
	});

	it.each([undefined, '', 'false', 'TRUE', 'True', ' true', '1', 'yes', true])('is off for %j', (value) => {
		expect(pointsEnabled({ VITE_LEDGER_ENABLED: value })).toBe(false);
	});

	it('is off in a build that does not name the variable, which is how the tests run', () => {
		expect(pointsEnabled({})).toBe(false);
		expect(POINTS_ENABLED).toBe(false);
	});
});
