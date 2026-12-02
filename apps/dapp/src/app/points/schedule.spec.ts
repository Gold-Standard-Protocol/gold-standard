import { describe, expect, it } from 'vitest';
import type { PointsLeaderboardResponse, PointsProgram } from '@goldstandard/trpc';
import { hasStarted, isAccruing, seasonOf } from './schedule';

const START = 1_794_571_200;
const DAY = 86_400;

const PROGRAM: PointsProgram = {
	startTimestamp: START,
	endTimestamp: null,
	borrowPointsPerGsusdDay: '1',
	poolPointsPerGsusdDay: '2',
	liquidityPointsPerDollarDay: null,
	referrerShareBps: 1_000,
	referredBonusBps: 500,
};

describe('hasStarted', () => {
	it('is true from the second the program starts', () => {
		expect(hasStarted(PROGRAM, START - 1)).toBe(false);
		expect(hasStarted(PROGRAM, START)).toBe(true);
		expect(hasStarted(PROGRAM, START + 1_000 * DAY)).toBe(true);
	});
});

describe('seasonOf', () => {
	const program = { ...PROGRAM, endTimestamp: START + 30 * DAY };
	const ok = { status: 'ok' as const, asOfBlock: '1', asOfTimestamp: START, participants: 0, incomplete: false, entries: [] };

	it('is undefined with no answer, while the program is off and for a program with no end', () => {
		expect(seasonOf(undefined)).toBeUndefined();
		expect(seasonOf({ status: 'disabled' })).toBeUndefined();
		expect(seasonOf({ ...ok, program: PROGRAM, ended: false, final: false })).toBeUndefined();
	});

	it('carries the end and what the API says of it', () => {
		expect(seasonOf({ ...ok, program, ended: false, final: false })).toEqual({ endTimestamp: START + 30 * DAY, ended: false, final: false });
		expect(seasonOf({ ...ok, program, ended: true, final: false })).toEqual({ endTimestamp: START + 30 * DAY, ended: true, final: false });
		expect(seasonOf({ ...ok, program, ended: true, final: true })).toEqual({ endTimestamp: START + 30 * DAY, ended: true, final: true });
		// While the scores are recalculated nothing is final, and the end is still known.
		expect(seasonOf({ status: 'unavailable', program, ended: true })).toEqual({ endTimestamp: START + 30 * DAY, ended: true, final: false });
	});
});

describe('isAccruing', () => {
	const ok: Extract<PointsLeaderboardResponse, { status: 'ok' }> = {
		status: 'ok',
		program: PROGRAM,
		ended: false,
		final: false,
		asOfBlock: '1',
		asOfTimestamp: START,
		participants: 0,
		incomplete: false,
		entries: [],
	};

	it('is true once the program has started and until the API says it has ended', () => {
		expect(isAccruing(ok, START)).toBe(true);
		expect(isAccruing(ok, START + 1_000 * DAY)).toBe(true);
		expect(isAccruing({ ...ok, program: { ...PROGRAM, endTimestamp: START + 30 * DAY } }, START + 20 * DAY)).toBe(true);
	});

	it('is false before the start', () => {
		expect(isAccruing(ok, START - 1)).toBe(false);
		expect(isAccruing({ status: 'unavailable', program: PROGRAM, ended: false }, START - DAY)).toBe(false);
	});

	it('holds while the scores are recalculated, as the program itself is still known', () => {
		expect(isAccruing({ status: 'unavailable', program: PROGRAM, ended: false }, START + 50 * DAY)).toBe(true);
	});

	it('is false without an answer, while the program is off and once it has ended', () => {
		expect(isAccruing(undefined, START)).toBe(false);
		expect(isAccruing({ status: 'disabled' }, START)).toBe(false);
		expect(isAccruing({ ...ok, ended: true }, START)).toBe(false);
		expect(isAccruing({ status: 'unavailable', program: PROGRAM, ended: true }, START)).toBe(false);
	});

	it('takes the end from the API and compares no clock for it', () => {
		const program = { ...PROGRAM, endTimestamp: START + 30 * DAY };
		expect(isAccruing({ ...ok, program, ended: false }, START + 31 * DAY)).toBe(true);
	});
});
