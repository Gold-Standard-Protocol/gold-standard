import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GoldLoanRates } from '@goldstandard/hooks';
import { LOAN_COST } from '../content/site';
import { LoanCost } from './LoanCost';

const state = vi.hoisted(() => ({
	others: undefined as unknown,
	own: { live: '2%', livePercent: 2 as number | undefined, text: '2%', isLoading: false, isError: false },
	route: undefined as unknown,
}));

vi.mock('@goldstandard/hooks', async (original) => ({
	...(await original<typeof import('@goldstandard/hooks')>()),
	useGoldLoanRates: () => state.others,
}));
vi.mock('../lib/useBorrowRate', () => ({ useBorrowRate: () => state.own }));
vi.mock('@goldstandard/constants', async (original) => ({
	...(await original<typeof import('@goldstandard/constants')>()),
	getUsdcRoute: () => state.route,
}));

afterEach(() => {
	cleanup();
	state.own = { live: '2%', livePercent: 2, text: '2%', isLoading: false, isError: false };
	state.route = undefined;
});

const LIVE: GoldLoanRates = {
	available: true,
	rates: [
		{ lender: 'Aave', collateral: 'XAUT', lends: 'USDC', rate: { status: 'live', annualPercent: 4.46 } },
		{ lender: 'Morpho', collateral: 'XAUT', lends: 'USDT', rate: { status: 'loading' } },
		{ lender: 'Morpho', collateral: 'PAXG', lends: 'PYUSD', rate: { status: 'error' } },
	],
};

const show = (others: GoldLoanRates) => {
	state.others = others;
	render(
		<MemoryRouter>
			<LoanCost />
		</MemoryRouter>
	);
};

const cells = (row: HTMLElement): string[] => within(row).getAllByRole('cell').map((cell) => cell.textContent ?? '');

describe('LoanCost', () => {
	it('says what a loan taken as USDC also pays, only in a build that takes it', () => {
		state.route = { payToken: '0x1' };
		show(LIVE);
		expect(screen.queryByText(/the protocol takes 0.05% of that sale/)).toBeNull();
		cleanup();
		state.route = { payToken: '0x1', saleFeeRecipient: '0x2' };
		show(LIVE);
		expect(screen.getByText(/A loan taken as USDC sells the GSUSD on Uniswap, and the protocol takes 0.05% of that sale\./)).toBeTruthy();
	});

	it('is absent from a build whose chain has no other lenders', () => {
		show({ available: false, rates: [] });
		expect(screen.queryByTestId('loan-cost')).toBeNull();
		expect(screen.queryByRole('heading', { name: LOAN_COST.title })).toBeNull();
	});

	it('prices the loan at the rate each lender answers, the protocol first', () => {
		show(LIVE);
		const [, own, aave] = screen.getAllByRole('row');
		expect(within(own).getByRole('rowheader').textContent).toBe('Gold StandardLock PAXG, borrow GSUSD');
		expect(cells(own)).toEqual(['2%', '$200']);
		expect(within(aave).getByRole('rowheader').textContent).toBe('Aave v3Lock XAUT, borrow USDC');
		expect(cells(aave)).toEqual(['4.46%', '$446']);
	});

	it('names a rate that is still being read or could not be read, and shows no figure for it', () => {
		show(LIVE);
		const [, , , loading, failed] = screen.getAllByRole('row');
		expect(cells(loading)).toEqual(['Loading', 'Loading']);
		expect(cells(failed)).toEqual(['Read failed, retrying', 'Read failed, retrying']);
	});

	it('never prices its own row at the typed launch rate while the chain has not answered', () => {
		state.own = { live: undefined as unknown as string, livePercent: undefined, text: '2%', isLoading: true, isError: false };
		show(LIVE);
		expect(cells(screen.getAllByRole('row')[1])).toEqual(['Loading', 'Loading']);
	});

	it('sends the reader to the loan, as USDC only in a build that can hand it over as USDC', () => {
		show(LIVE);
		expect(screen.getByRole('link', { name: 'Borrow now' }).getAttribute('href')).toBe('/vault');
		cleanup();
		state.route = { payToken: '0x1' };
		show(LIVE);
		expect(screen.getByRole('link', { name: 'Borrow and receive USDC' }).getAttribute('href')).toBe('/vault?receive=usdc');
	});
});
