import { EARN_COPY } from '../../content/earn';
import { addSummary, BAND_HIGH, BAND_LOW, collectSummary, formatDollarPrice, removeSummary, WORDING, type PairFigures } from './liquidityWording';

const E18 = 10n ** 18n;
const figures = (gsusd: bigint, pair: bigint): PairFigures => ({ gsusd, pair, pairDecimals: 6, pairSymbol: 'USDC' });

describe('the band as stated', () => {
	it('comes from the constants the ticks are computed from', () => {
		expect(BAND_LOW).toBe('$0.995');
		expect(BAND_HIGH).toBe('$1.005');
		expect(WORDING.bandSentence).toBe('Every position opened here covers one price band: one GSUSD between $0.995 and $1.005.');
	});

	it('prints a price with four decimals', () => {
		expect(formatDollarPrice(1_000_000n)).toBe('$1.0000');
		expect(formatDollarPrice(994_419n)).toBe('$0.9944');
	});

	it('says a range that runs to an end of the scale in words', () => {
		expect(WORDING.rangeValue(994_419n, 1_005_417n)).toBe('$0.9944 to $1.0054');
		expect(WORDING.rangeValue(0n, 10n ** 40n)).toBe('Every price');
		expect(WORDING.rangeValue(0n, 1_005_417n)).toBe('Up to $1.0054');
		expect(WORDING.rangeValue(994_419n, 10n ** 40n)).toBe('From $0.9944 up');
	});
});

describe('addSummary', () => {
	const summary = addSummary(figures(1_000n * E18, 1_035_989_742n));

	it('heads the review with the GSUSD and lists the rest', () => {
		expect(summary).toMatchObject({ noun: 'liquidity', verb: 'Adding', doneVerb: 'Added', amount: '1000', unit: 'GSUSD' });
		expect(summary.lines).toEqual([
			{ label: 'Together with', value: '1,035.99 USDC' },
			{ label: 'Earns fees between', value: '$0.995 and $1.005' },
		]);
	});

	it('names each step by what it moves', () => {
		expect(summary.stepLabels).toEqual({
			'approve-gsusd': 'Allow Uniswap to take 1,000.00 GSUSD',
			'approve-pair': 'Allow Uniswap to take 1,035.99 USDC',
			'add-liquidity': 'Add 1,000.00 GSUSD and 1,035.99 USDC to the pool',
		});
		expect(summary.done).toBe('The liquidity is in the pool and the position is in your wallet.');
	});

	it('says what a price move does to the deposit, and what the floor is', () => {
		expect(summary.note).toBe(
			'If the pool price moves before this confirms, slightly less of one token goes in and the rest stays in your wallet. A larger move stops the deposit and nothing is added.'
		);
	});
});

describe('removeSummary', () => {
	it('states what comes back, the fees and the floor', () => {
		const summary = removeSummary(figures(400n * E18, 600_000_000n), figures(398n * E18, 597_000_000n), figures(E18 / 4n, 310_000n));
		expect(summary).toMatchObject({ noun: 'removal', verb: 'Removing', doneVerb: 'Removed', amount: '400.00', unit: 'GSUSD' });
		expect(summary.lines).toEqual([
			{ label: 'Together with', value: '600.00 USDC' },
			{ label: 'Plus uncollected fees', value: '0.25 GSUSD and 0.31 USDC' },
			{ label: 'At least', value: '398.00 GSUSD and 597.00 USDC' },
		]);
		expect(summary.stepLabels['remove-liquidity']).toBe('Remove the liquidity and send both tokens and the fees to your wallet');
		expect(summary.note).toBe(
			'All of the position is removed, and its empty Uniswap token stays in your wallet. If the pool price moves first, you receive more of one token and less of the other. A move that would pay less than the amounts beside "At least" stops the removal.'
		);
	});

	it('heads a position that holds no GSUSD with the paired token, and leaves out fees it does not have', () => {
		const summary = removeSummary(figures(0n, 2_038_000_000n), figures(0n, 2_027_810_000n), undefined);
		expect(summary).toMatchObject({ amount: '2038.00', unit: 'USDC' });
		expect(summary.lines).toEqual([{ label: 'At least', value: '0.00 GSUSD and 2,027.81 USDC' }]);
	});
});

describe('collectSummary', () => {
	it('states the fees, and never shows a small one as zero', () => {
		const summary = collectSummary(figures(123_000_000_000n, 42n));
		expect(summary).toMatchObject({ noun: 'collection', verb: 'Collecting', doneVerb: 'Collected', amount: '0.000000123', unit: 'GSUSD' });
		expect(summary.lines).toEqual([{ label: 'Together with', value: '0.000042 USDC' }]);
		expect(summary.done).toBe('The fees are in your wallet.');
	});

	it('states ordinary fees with two decimals, and a fee below a cent with more', () => {
		expect(collectSummary(figures(15_800_000_000_000_000n, 310_000n))).toMatchObject({ amount: '0.02', unit: 'GSUSD' });
		expect(collectSummary(figures(1_580_000_000_000_000n, 0n))).toMatchObject({ amount: '0.00158', unit: 'GSUSD', lines: [] });
	});
});

describe('the copy rules', () => {
	const sentences = (value: unknown): string[] => {
		if (typeof value === 'string') return [value];
		if (typeof value === 'function') return [];
		if (value && typeof value === 'object') return Object.values(value).flatMap(sentences);
		return [];
	};
	const built = [
		WORDING.risk('USDC'),
		WORDING.outOfBand(1_006_423n),
		WORDING.missingToken(['GSUSD', 'USDC']),
		WORDING.otherShort('1.00 USDC', '0.50 USDC'),
		WORDING.inRange(true),
		WORDING.inRange(false),
		WORDING.outOfRange(true),
		WORDING.outOfRange(false),
		...sentences(addSummary(figures(E18, 1n), figures(E18, 1n))),
		...sentences(removeSummary(figures(E18, 1n), figures(E18, 1n), figures(1n, 1n))),
		...sentences(collectSummary(figures(1n, 1n))),
	];
	const all = [...sentences(WORDING), ...sentences(EARN_COPY.liquidityWidget), ...built];

	it('keeps to the house style', () => {
		for (const sentence of all) {
			expect(sentence).not.toMatch(/[–—]/);
			expect(sentence).not.toMatch(/\b\w+n['’]t\b|\b(it|that|you|we|they)['’](s|re|ll|ve|d)\b/i);
			expect(sentence).not.toMatch(new RegExp(['au', 'dit'].join(''), 'i'));
		}
	});
});
