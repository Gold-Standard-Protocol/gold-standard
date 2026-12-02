import { describe, expect, it } from 'vitest';
import { POINTS_COPY } from './points';

/** Every string the page can show: plain entries, and each sentence builder called with one and with several. */
function everyString(node: unknown): string[] {
	if (typeof node === 'string') return [node];
	if (typeof node === 'function') {
		const build = node as (...args: unknown[]) => unknown;
		return [1, 2].map((sample) => String(build(...Array.from({ length: build.length }, () => sample))));
	}
	if (typeof node === 'object' && node !== null) return Object.values(node).flatMap(everyString);
	return [];
}

const STRINGS = everyString(POINTS_COPY);
/** The three sentences that name a token, each to say that there is none. */
const TOKEN_STATEMENTS: readonly string[] = [POINTS_COPY.notice, POINTS_COPY.noticeEnded, POINTS_COPY.record.clause];
const OTHER_STRINGS = STRINGS.filter((text) => !TOKEN_STATEMENTS.includes(text));

const FORBIDDEN: readonly [string, RegExp][] = [
	['airdrop', /air\s?drop/i],
	['token reward', /token\s+reward/i],
	['redeemable for', /redeemable\s+for/i],
	['a reward or a distribution', /\b(rewards?|distribution|distributed|allocation|eligib\w*|claim\w*|earn\w* value)\b/i],
	['a hint of what comes later', /\b(future|soon|upcoming|stay tuned|season|snapshot|convert\w*|retroactive\w*)\b/i],
	['a named campaign', /rewards? program|\bcampaign\b/i],
	['a contraction', /\b(\w+n['’]t|it['’]s|that['’]s|there['’]s|what['’]s|let['’]s|\w+['’]re|\w+['’]ll|\w+['’]ve|\w+['’]d|i['’]m)\b/i],
	['an em or en dash', /[—–]/],
	['a hyphen used as a dash', /\s-\s|--/],
	['an exclamation mark', /!/],
];

describe('points copy', () => {
	it('covers a useful number of strings', () => {
		expect(STRINGS.length).toBeGreaterThan(60);
	});

	it.each(FORBIDDEN)('never contains %s', (_name, pattern) => {
		expect(STRINGS.filter((text) => pattern.test(text))).toEqual([]);
	});

	it('names a token nowhere but in the statements that say there is none', () => {
		expect(OTHER_STRINGS.filter((text) => /\btokens?\b/i.test(text))).toEqual([]);
		for (const text of [POINTS_COPY.notice, POINTS_COPY.noticeEnded]) expect(text).toContain('No token exists and none is promised.');
		expect(POINTS_COPY.record.clause).toBe('No token exists, no token is promised, the ledger confers no rights and may never confer any.');
	});

	it('says plainly that points are a record, have no monetary value and cannot be redeemed', () => {
		expect(POINTS_COPY.lead).toContain('They have no monetary value and are not redeemable.');
		expect(POINTS_COPY.leadWithLiquidity).toContain('They have no monetary value and are not redeemable.');
		expect(POINTS_COPY.notice).toBe(
			'Points are a record of participation. They have no monetary value and cannot be redeemed. No token exists and none is promised. Points cannot be transferred or sold and give no right or entitlement of any kind. The rates can change and the program can end at any time.'
		);
	});

	it('says that every point is computed from the published record', () => {
		expect(POINTS_COPY.record.title).toBe('Check the record');
		expect(POINTS_COPY.record.body).toMatch(/^Every point is computed from this published record of on-chain usage/);
		expect(POINTS_COPY.record.count(1, '9', 'now')).toBe('It holds 1 address, recorded to block 9, now.');
		expect(POINTS_COPY.record.count(240, '9', 'now')).toBe('It holds 240 addresses, recorded to block 9, now.');
	});

	it('agrees in number with what it counts', () => {
		expect(POINTS_COPY.schedule.perGsusdDay('1')).toBe('point per GSUSD per day');
		expect(POINTS_COPY.schedule.perGsusdDay('2')).toBe('points per GSUSD per day');
		expect(POINTS_COPY.schedule.perDollarDay('5')).toBe('points per dollar per day');
		expect(POINTS_COPY.leaderboard.showAll(100)).toBe('Show all 100 wallets');
		expect(POINTS_COPY.referral.referred(1)).toBe('1 wallet has confirmed your link.');
		expect(POINTS_COPY.referral.referred(0)).toBe('0 wallets have confirmed your link.');
		expect(POINTS_COPY.leaderboard.shown(100, 240)).toBe('The first 100 of 240 wallets with points.');
		expect(POINTS_COPY.leaderboard.shown(1, 1)).toBe('1 wallet has points.');
	});

	it('ends every visible progress and status sentence of the referral section with a full stop', () => {
		const { walletWait, submitting, loading, declined, signFailed, incomplete, safeSetup, bindUnreachable, permanent, noGas } = POINTS_COPY.referral;
		for (const sentence of [walletWait, submitting, loading, declined, signFailed, incomplete, safeSetup, bindUnreachable, permanent, noGas]) {
			expect(sentence).toMatch(/\.$/);
		}
		expect(submitting).toBe('Checking the signature.');
	});

	it('says how ties are ranked and that a newer link replaced an earlier one', () => {
		expect(POINTS_COPY.leaderboard.ties).toBe('Wallets with equal points share a rank and are listed in address order.');
		expect(POINTS_COPY.referral.replaced('0x7099…79C8')).toBe(
			'This link replaced an earlier referral link from 0x7099…79C8. Only the newest link you open is kept.'
		);
	});

	it('says when the program ends in the visitor own time, with UTC beside it when that differs', () => {
		const { programEnds, programEnded } = POINTS_COPY.states;
		expect(programEnds('11 Feb 2027, 13:00 CET', '11 Feb 2027, 12:00 UTC')).toBe(
			'The program ends on 11 Feb 2027, 13:00 CET. That is 11 Feb 2027, 12:00 UTC.'
		);
		expect(programEnds('11 Feb 2027, 12:00 UTC')).toBe('The program ends on 11 Feb 2027, 12:00 UTC.');
		expect(programEnded('11 Feb 2027, 13:00 CET', '11 Feb 2027, 12:00 UTC')).toBe(
			'The program ended on 11 Feb 2027, 13:00 CET. That is 11 Feb 2027, 12:00 UTC. Points no longer accrue.'
		);
		expect(programEnded('11 Feb 2027, 12:00 UTC')).toBe('The program ended on 11 Feb 2027, 12:00 UTC. Points no longer accrue.');
	});

	it('states the end of the program plainly, with no urgency and no word of anything after it', () => {
		const ended = [
			POINTS_COPY.states.programEnds('a', 'b'),
			POINTS_COPY.states.programEnded('a', 'b'),
			POINTS_COPY.summary.finalTotal,
			POINTS_COPY.summary.endedFinal,
			POINTS_COPY.summary.endedConfirming,
			POINTS_COPY.summary.noneEnded,
			POINTS_COPY.referral.linkEnded,
			POINTS_COPY.referral.arrivedEndedFrom,
			POINTS_COPY.referral.arrivedEndedReason,
			POINTS_COPY.referral.noneEnded,
			POINTS_COPY.referral.reasons.ended,
			POINTS_COPY.schedule.titleEnded,
			POINTS_COPY.schedule.liquidityRuleEnded,
			POINTS_COPY.schedule.perSecondEnded,
			POINTS_COPY.schedule.referralTermsEnded('10', '5'),
			POINTS_COPY.leaderboard.final,
			POINTS_COPY.leaderboard.confirming,
			POINTS_COPY.leaderboard.emptyEnded,
		];
		for (const text of ended) {
			expect(text).not.toMatch(/\b(hurry|last chance|only|left|remaining|countdown|deadline|next|later|another|new|before it|do not miss)\b/i);
		}
		expect(POINTS_COPY.summary.endedFinal).toBe('These are the final points of this wallet.');
		expect(POINTS_COPY.leaderboard.final).toBe('These are the final standings.');
		expect(POINTS_COPY.referral.linkEnded).toBe('The program has ended, so referral links are no longer accepted.');
		expect(POINTS_COPY.referral.reasons.ended).toBe('The program has ended, so referrals are no longer accepted.');
	});

	it('describes the schedule in the past tense once the program has ended', () => {
		const { schedule } = POINTS_COPY;
		expect(schedule.titleEnded).toBe('How points accrued');
		expect(schedule.perSecondEnded).toBe('Both were counted by the second.');
		expect(schedule.referralTermsEnded('10', '5')).toBe(
			'When a referred wallet earned points, the wallet that referred it earned 10% of them on top. A referred wallet earned a 5% bonus on its own points. Both applied from the moment the referral was confirmed.'
		);
		// Nothing in the ended schedule says a wallet earns, can confirm or that the program can still end.
		for (const text of [schedule.titleEnded, schedule.liquidityRuleEnded, schedule.perSecondEnded, schedule.referralTermsEnded('10', '5'), POINTS_COPY.noticeEnded]) {
			expect(text).not.toMatch(/\b(earns?|accrue|are counted|can confirm|can end|can change)\b/);
		}
		expect(POINTS_COPY.notice.startsWith(POINTS_COPY.noticeEnded)).toBe(true);
		expect(POINTS_COPY.noticeEnded).toMatch(/of any kind\.$/);
	});

	it('states the end once, at the top, and not again in every card', () => {
		const cards = [POINTS_COPY.summary.endedFinal, POINTS_COPY.summary.endedConfirming, POINTS_COPY.leaderboard.final, POINTS_COPY.leaderboard.confirming];
		for (const text of cards) expect(text).not.toMatch(/program (has )?ended/);
	});

	it('gives every refusal of the API a sentence', () => {
		const reasons = ['disabled', 'wrong-chain', 'ended', 'self-referral', 'invalid-referrer', 'expired', 'bad-signature', 'cycle', 'capacity', 'busy'] as const;
		for (const reason of reasons) expect(POINTS_COPY.referral.reasons[reason]).toMatch(/\.$/);
		expect(Object.keys(POINTS_COPY.referral.reasons).sort()).toEqual([...reasons].sort());
	});
});
