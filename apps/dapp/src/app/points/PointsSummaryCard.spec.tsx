import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PointsAccountResponse } from '@goldstandard/trpc';
import { PointsSummaryCard } from './PointsSummaryCard';
import { answered, failed, LIQUIDITY_PROGRAM, loading, okAccount, PROGRAM, REFERRER, WALLET } from './testSupport';

vi.mock('../components/ConnectButton', () => ({
	ConnectButton: () => <button type="button">Connect Wallet</button>,
}));

afterEach(cleanup);

const NO_WALLET = 'none';

const view = (account: Parameters<typeof PointsSummaryCard>[0]['account'], address: typeof WALLET | typeof NO_WALLET = WALLET, startsOn?: string) =>
	render(<PointsSummaryCard address={address === NO_WALLET ? undefined : address} account={account} startsOn={startsOn} />);

describe('PointsSummaryCard', () => {
	it('asks for a wallet, with the connect control, when none is connected', () => {
		const { container } = view(loading(), NO_WALLET);
		expect(screen.getByText('Connect a wallet to see your points.')).toBeTruthy();
		expect(screen.getByRole('button', { name: 'Connect Wallet' })).toBeTruthy();
		expect(container.textContent).not.toMatch(/\d/);
	});

	it('announces loading and shows no figure', () => {
		const { container } = view(loading());
		expect(screen.getByRole('status', { name: 'Loading your points' })).toBeTruthy();
		// One loading message for the card: the bars inside the named region are decoration.
		expect(screen.getAllByRole('status')).toHaveLength(1);
		expect(container.textContent).not.toMatch(/\d/);
	});

	it('says the service cannot be reached when the request failed', () => {
		const { container } = view(failed());
		expect(screen.getByText('The points service cannot be reached. Retrying.')).toBeTruthy();
		expect(container.textContent).not.toMatch(/\d/);
	});

	it('never shows a zero while points are recalculated', () => {
		const { container } = view(answered<PointsAccountResponse>({ status: 'unavailable' }));
		expect(screen.getByText('Points are being recalculated from on-chain activity. Check back shortly.')).toBeTruthy();
		expect(container.textContent).not.toMatch(/\d/);
		expect(screen.queryByTestId('points-total')).toBeNull();
	});

	it('says the program is not running when the API has it off', () => {
		view(answered<PointsAccountResponse>({ status: 'disabled' }));
		expect(screen.getByText('The points program is not running at present.')).toBeTruthy();
	});

	it('shows the total, the four lines, the counted balances and the index time', () => {
		const { container } = view(answered<PointsAccountResponse>(okAccount()));
		expect(screen.getByTestId('points-total').textContent).toBe('7,887.76');
		const lines = [...container.querySelectorAll('dl')[0].querySelectorAll('div')].map((row) => row.textContent);
		expect(lines).toEqual(['Stability pool4,500.25', 'Borrowing3,000.00', 'Referral bonus375.01', 'From referrals12.50']);
		expect(container.textContent).toContain('Debt counted1,000.00GSUSD');
		expect(container.textContent).toContain('Pool deposit counted500.00GSUSD');
		// The counted debt is the vault's own principal, so no caveat stands beside it.
		expect(container.textContent).not.toContain('slightly below');
		expect(screen.getByText('Counted to block 4321, 14 Nov 2026, 12:00 UTC.')).toBeTruthy();
	});

	it('shows nothing about liquidity while the source is off, whatever the answer carries', () => {
		const account = okAccount({
			points: { borrow: '3000.00', pool: '4500.25', liquidity: '9.99', waiting: '0.00', referralBonus: '375.01', referralIncome: '12.50', total: '7897.75' },
			balances: { debt: '1000000000000000000000', poolDeposit: '500000000000000000000', liquidity: '2000000000000000000000', waiting: '0' },
		});
		const { container } = view(answered<PointsAccountResponse>(account));
		expect(container.textContent).not.toMatch(/liquidity/i);
		expect(container.textContent).not.toContain('USD2');
		expect(container.querySelectorAll('dl')[0].querySelectorAll('div')).toHaveLength(4);
	});

	it('shows liquidity as a third source, with the value counted in range, while the source is on', () => {
		const account = okAccount({
			points: { borrow: '3000.00', pool: '4500.25', liquidity: '10000.50', waiting: '0.00', referralBonus: '375.01', referralIncome: '12.50', total: '17888.26' },
			balances: { debt: '1000000000000000000000', poolDeposit: '500000000000000000000', liquidity: '2000500000000000000000', waiting: '0' },
		});
		const { container } = render(<PointsSummaryCard address={WALLET} account={answered<PointsAccountResponse>(account)} liquidity />);
		const lines = [...container.querySelectorAll('dl')[0].querySelectorAll('div')].map((row) => row.textContent);
		expect(lines).toEqual(['Liquidity10,000.50', 'Stability pool4,500.25', 'Borrowing3,000.00', 'Referral bonus375.01', 'From referrals12.50']);
		expect(container.textContent).toContain('Liquidity counted, in range2,000.50USD');
		expect(screen.getByTestId('points-total').textContent).toBe('17,888.26');
	});

	it('names liquidity among the ways to earn for a wallet with nothing yet, only while the source is on', () => {
		const zero = okAccount({
			points: { borrow: '0.00', pool: '0.00', liquidity: '0.00', waiting: '0.00', referralBonus: '0.00', referralIncome: '0.00', total: '0.00' },
			balances: { debt: '0', poolDeposit: '0', liquidity: '0', waiting: '0' },
		});
		const { container } = render(<PointsSummaryCard address={WALLET} account={answered<PointsAccountResponse>(zero)} liquidity />);
		expect(container.textContent).toContain('Points accrue while it holds a position that counts in the GSUSD pool on Uniswap, keeps GSUSD');
		expect(container.textContent).toContain('Liquidity counted, in range0.00USD');
	});

	it('says in words that a wallet has earned nothing yet, beside its real zero', () => {
		const zero = okAccount({
			points: { borrow: '0.00', pool: '0.00', liquidity: '0.00', waiting: '0.00', referralBonus: '0.00', referralIncome: '0.00', total: '0.00' },
			balances: { debt: '0', poolDeposit: '0', liquidity: '0', waiting: '0' },
		});
		const { container } = view(answered<PointsAccountResponse>(zero));
		expect(screen.getByTestId('points-total').textContent).toBe('0.00');
		expect(container.textContent).toContain('This wallet has not earned points yet.');
		expect(screen.queryByText('Borrowing')).toBeNull();
	});

	it('says when the program starts while it has not', () => {
		view(answered<PointsAccountResponse>(okAccount()), WALLET, 'The program starts on 13 Nov 2026, 12:00 UTC.');
		expect(screen.getByText('The program starts on 13 Nov 2026, 12:00 UTC.')).toBeTruthy();
	});

	it('does not print a balance it cannot read', () => {
		const { container } = view(answered<PointsAccountResponse>(okAccount({ balances: { debt: 'NaN', poolDeposit: '500000000000000000000', liquidity: '0', waiting: '0' } })));
		expect(container.textContent).toContain('Debt countedNot readable');
		expect(container.textContent).not.toContain('NaN');
	});

	describe('what the wallet earns per day', () => {
		const earning = (account: PointsAccountResponse, view: Parameters<typeof PointsSummaryCard>[0]['earning'], ended = false) =>
			render(<PointsSummaryCard address={WALLET} account={answered<PointsAccountResponse>(account)} earning={view} ended={ended} liquidity />);
		const balances = { debt: '1000000000000000000000', poolDeposit: '500000000000000000000', liquidity: '2000000000000000000000', waiting: '0' };

		it('is worked out from the counted balances and the rates', () => {
			earning(okAccount({ balances }), { kind: 'known', program: LIQUIDITY_PROGRAM });
			expect(screen.getByTestId('points-earning').textContent).toBe('12,000.00points per day');
			expect(screen.getByLabelText('Earning now')).toBe(screen.getByTestId('points-earning'));
			expect(screen.getByText('From the balances counted below. Points from wallets you referred come on top.')).toBeTruthy();
		});

		it('carries the bonus of a wallet that confirmed a referral', () => {
			earning(okAccount({ balances, referral: { referrer: REFERRER, boundAt: 1, referredWallets: 0 } }), { kind: 'known', program: LIQUIDITY_PROGRAM });
			expect(screen.getByTestId('points-earning').textContent).toBe('12,600.00points per day');
		});

		it('says in words that a wallet with no balance earns nothing, and prints no zero rate', () => {
			earning(okAccount({ balances: { debt: '0', poolDeposit: '0', liquidity: '0', waiting: '0' } }), { kind: 'known', program: LIQUIDITY_PROGRAM });
			expect(screen.queryByTestId('points-earning')).toBeNull();
			expect(screen.getByText('This wallet is not earning points at present: it has no balance that counts.')).toBeTruthy();
		});

		it('says so instead of printing a figure when a balance cannot be read', () => {
			earning(okAccount({ balances: { ...balances, debt: 'NaN' } }), { kind: 'known', program: PROGRAM });
			expect(screen.queryByTestId('points-earning')).toBeNull();
			expect(screen.getByText('The daily figure cannot be worked out, because a balance or a rate is not readable.')).toBeTruthy();
		});

		it('announces loading while the rates have not arrived', () => {
			earning(okAccount({ balances }), { kind: 'loading' });
			expect(screen.getByRole('status', { name: 'Loading the rates' })).toBeTruthy();
			expect(screen.queryByTestId('points-earning')).toBeNull();
		});

		it('shows nothing of it when nothing accrues: by default, before the start and after the end', () => {
			view(answered<PointsAccountResponse>(okAccount({ balances })));
			expect(screen.queryByTestId('points-earning')).toBeNull();
			cleanup();
			earning(okAccount({ balances }), { kind: 'none' });
			expect(screen.queryByTestId('points-earning')).toBeNull();
			cleanup();
			earning(okAccount({ balances, final: true }), { kind: 'known', program: LIQUIDITY_PROGRAM }, true);
			expect(screen.queryByTestId('points-earning')).toBeNull();
		});
	});

	it('names the card with a second level heading and labels the total', () => {
		view(answered<PointsAccountResponse>(okAccount()));
		expect(screen.getByRole('heading', { level: 2, name: 'Your points' })).toBeTruthy();
		expect(screen.getByLabelText('Total points').textContent).toBe('7,887.76');
	});
});
