import type { LedgerStatusResponse, PointsAccountResponse, PointsLeaderboardResponse, PointsProgram } from '@goldstandard/trpc';
import type { QueryView } from './usePoints';

/** Fixtures for the points specs: the shapes the API sends, with figures chosen to be recognisable. */
export const WALLET = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
export const REFERRER = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';
export const OTHER = '0x90F79bf6EB2c4f870365E785982E1f101E93b906';
export const START = 1_794_571_200;

export const PROGRAM: PointsProgram = {
	startTimestamp: START,
	endTimestamp: null,
	borrowPointsPerGsusdDay: '1',
	poolPointsPerGsusdDay: '2',
	liquidityPointsPerDollarDay: null,
	waitingPointsPerDollarDay: null,
	referrerShareBps: 1_000,
	referredBonusBps: 500,
};

/** The program while the API scores liquidity, in range and waiting below the price. */
export const LIQUIDITY_PROGRAM: PointsProgram = { ...PROGRAM, liquidityPointsPerDollarDay: '5', waitingPointsPerDollarDay: '3' };

export type OkAccount = Extract<PointsAccountResponse, { status: 'ok' }>;
export type OkLeaderboard = Extract<PointsLeaderboardResponse, { status: 'ok' }>;

export const okAccount = (overrides: Partial<OkAccount> = {}): OkAccount => ({
	status: 'ok',
	address: WALLET,
	final: false,
	asOfBlock: '4321',
	asOfTimestamp: START + 86_400,
	points: { borrow: '3000.00', pool: '4500.25', liquidity: '0.00', waiting: '0.00', referralBonus: '375.01', referralIncome: '12.50', total: '7887.76' },
	balances: { debt: '1000000000000000000000', poolDeposit: '500000000000000000000', liquidity: '0', waiting: '0' },
	referral: { referrer: null, boundAt: null, referredWallets: 2 },
	...overrides,
});

export const okLeaderboard = (overrides: Partial<OkLeaderboard> = {}): OkLeaderboard => ({
	status: 'ok',
	program: PROGRAM,
	ended: false,
	final: false,
	asOfBlock: '4321',
	asOfTimestamp: START + 86_400,
	participants: 3,
	incomplete: false,
	entries: [
		{ rank: 1, address: OTHER.toLowerCase(), points: '1234567.89' },
		{ rank: 2, address: WALLET.toLowerCase(), points: '7887.76' },
		{ rank: 3, address: REFERRER.toLowerCase(), points: '0.01' },
	],
	...overrides,
});

export type OkRecordStatus = Extract<LedgerStatusResponse, { status: 'ok' }>;

export const SHA256 = '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08';

/** What describes the downloadable file, as the status answer of the record carries it. */
export const RECORD_FILE: NonNullable<OkRecordStatus['record']> = {
	chainId: 11155111,
	vault: '0x5FbDB2315678afecb367f032d93F642f64180aa3',
	startTimestamp: START,
	liquidity: false,
	asOfBlock: '4321',
	asOfTimestamp: START + 86_400,
	records: 240,
	complete: true,
	sha256: SHA256,
	bytes: 31_337,
};

export const okRecordStatus = (overrides: Partial<OkRecordStatus> = {}): OkRecordStatus => ({
	status: 'ok',
	terms: { startTimestamp: START, liquidity: false },
	asOfBlock: '4321',
	asOfTimestamp: START + 86_400,
	addresses: 240,
	incomplete: false,
	record: RECORD_FILE,
	...overrides,
});

export const answered = <T>(data: T): QueryView<T> => ({ data, isLoading: false, isError: false });
export const loading = <T>(): QueryView<T> => ({ data: undefined, isLoading: true, isError: false });
export const failed = <T>(): QueryView<T> => ({ data: undefined, isLoading: false, isError: true });

/** A season of ninety days from the start, for the specs of the season end. */
export const END = START + 90 * 86_400;
export const SEASON_PROGRAM: PointsProgram = { ...PROGRAM, endTimestamp: END };

/** The leaderboard of a season that is still running. */
export const runningSeason = (overrides: Partial<OkLeaderboard> = {}): OkLeaderboard =>
	okLeaderboard({ program: SEASON_PROGRAM, ...overrides });

/** The leaderboard once the season is over; final by default, as it is a few minutes after the end. */
export const endedSeason = (overrides: Partial<OkLeaderboard> = {}): OkLeaderboard =>
	okLeaderboard({ program: SEASON_PROGRAM, ended: true, final: true, asOfTimestamp: END, ...overrides });
