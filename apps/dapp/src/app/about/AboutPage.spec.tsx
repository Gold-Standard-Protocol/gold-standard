import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ABOUT } from '../content/about';
import { appRoutes } from '../appRoutes';
import AboutPage from './AboutPage';

vi.mock('../lib/useBorrowRate', () => ({
	useBorrowRate: () => ({ live: '2.5%', livePercent: 2.5, text: '2.5%', isLoading: false, isError: false }),
}));

afterEach(cleanup);

const open = () =>
	render(
		<MemoryRouter initialEntries={['/about']}>
			<AboutPage />
		</MemoryRouter>
	);

/** Marks that would break the house style: dashes of any kind and the contractions the body copy never uses. */
const DASHES = /[‒-―]| - /;
const CONTRACTIONS = /\b\w+(n’t|n't|’ll|'ll|’re|'re|’ve|'ve)\b|\b(it|that|there|what|who)(’s|'s)\b/i;
/** Words the note must never use: each would promise something the contracts do not. */
const PROMISES = /guarantee|risk[- ]free|safe yield|passive income|\bAPY\b|\bAPR\b/i;

describe('AboutPage', () => {
	it('opens with one first level heading, the note, then where to check it and how to get in touch', () => {
		open();
		expect(screen.getAllByRole('heading', { level: 1 }).map((heading) => heading.textContent)).toEqual(['Why I built Gold Standard']);
		expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual(['Where to check it', 'Get in touch']);
	});

	it('quotes the borrowing rate the chain answers, never a typed one', () => {
		open();
		const note = screen.getByTestId('about-note').textContent ?? '';
		expect(note).toContain('at 2.5% a year');
		expect(ABOUT.note('RATE').join(' ')).not.toMatch(/\d+(\.\d+)?% a year/);
	});

	it('is signed with a role and the project, and nothing else', () => {
		open();
		const note = screen.getByTestId('about-note');
		expect(within(note).getByText(ABOUT.signature)).toBeTruthy();
		expect(ABOUT.signature).toMatch(/^[A-Z][a-z]+, Gold Standard$/);
	});

	it('says where each return comes from and that neither is promised', () => {
		const note = ABOUT.note('2%').join(' ');
		expect(note).toContain('Neither return is fixed or promised');
		expect(note).not.toMatch(PROMISES);
	});

	it('keeps the house style: no dashes and no contractions', () => {
		const copy = [ABOUT.title, ABOUT.lead, ...ABOUT.note('2%'), ...ABOUT.checks.flatMap((check) => [check.title, check.detail, check.link.label])].join(' ');
		expect(copy).not.toMatch(DASHES);
		expect(copy).not.toMatch(CONTRACTIONS);
	});

	it('links every check to a page this build has', () => {
		open();
		const paths = appRoutes().map((route) => route.path);
		for (const check of ABOUT.checks) {
			const link = screen.getByRole('link', { name: check.link.label });
			expect(link.getAttribute('href')).toBe(check.link.to);
			expect(paths.includes(check.link.to) || check.link.to.startsWith('/docs/')).toBe(true);
		}
	});

	it('gives a way to reach the project and a way to report a vulnerability', () => {
		open();
		expect(screen.getByRole('link', { name: /@GoldStandardUSD on X/ }).getAttribute('href')).toBe('https://x.com/GoldStandardUSD');
		expect(screen.getByRole('link', { name: 'security@goldstandard.finance' }).getAttribute('href')).toBe('mailto:security@goldstandard.finance');
	});

	it('gives the community group and the contact address', () => {
		open();
		expect(screen.getByRole('link', { name: /Gold Standard on Telegram/ }).getAttribute('href')).toBe('https://t.me/GoldStandardProtocol');
		expect(screen.getByRole('link', { name: 'contact@goldstandard.finance' }).getAttribute('href')).toBe('mailto:contact@goldstandard.finance');
	});

	it('shows the token address in full when the build names one, linked to the explorer', () => {
		open();
		const shown = screen.queryByTestId('about-token-address');
		if (shown) {
			expect(shown.textContent).toMatch(/^0x[0-9a-fA-F]{40}/);
			expect(shown.getAttribute('href')).toContain(shown.textContent?.slice(0, 42) ?? 'missing');
		}
	});
});
