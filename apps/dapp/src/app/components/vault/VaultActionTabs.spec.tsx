import { fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { VaultActionTabs } from './VaultActionTabs';

const world = vi.hoisted(() => ({
	address: '0x00000000000000000000000000000000000000aa' as string | undefined,
	position: { collateralAmount: 0n, debtAmount: 0n } as { collateralAmount: bigint; debtAmount: bigint } | undefined,
	phase: 'idle' as 'idle' | 'confirming' | 'failed',
	tab: 'deposit',
}));

vi.mock('@goldstandard/hooks', () => ({
	useVaultContext: () => ({
		state: { activeTab: world.tab, typedAmount: '', selectedToken: undefined },
		position: {
			position: world.position,
			hasPosition: world.position ? world.position.collateralAmount > 0n || world.position.debtAmount > 0n : false,
		},
		userAddress: world.address,
	}),
	useVaultStateActions: () => ({ setActiveTab: vi.fn() }),
	useCallPlan: () => ({ mode: 'steps', state: { phase: world.phase } }),
}));

vi.mock('./VaultDepositBorrowForm', () => ({
	VaultDepositBorrowForm: ({ onDepositOnly }: { onDepositOnly(): void }) => (
		<button type="button" onClick={onDepositOnly}>
			combined form
		</button>
	),
}));
vi.mock('./VaultDepositForm', () => ({ VaultDepositForm: () => <p>deposit form</p> }));
vi.mock('./VaultMintForm', () => ({ VaultMintForm: () => <p>mint form</p> }));
vi.mock('./VaultRepayForm', () => ({ VaultRepayForm: () => <p>repay form</p> }));
vi.mock('./VaultWithdrawForm', () => ({ VaultWithdrawForm: () => <p>withdraw form</p> }));
vi.mock('./VaultButton', () => ({ VaultButton: () => <p>vault button</p> }));

const combined = () => screen.queryByRole('button', { name: 'combined form' });
const HINT = 'Deposit tokenised gold and borrow GSUSD against it in one go.';

describe('VaultActionTabs', () => {
	beforeEach(() => {
		world.address = '0x00000000000000000000000000000000000000aa';
		world.position = { collateralAmount: 0n, debtAmount: 0n };
		world.phase = 'idle';
		world.tab = 'deposit';
	});

	it('offers a wallet with no vault the deposit and the loan together, in place of the deposit form and its button', () => {
		render(<VaultActionTabs />);
		expect(combined()).toBeTruthy();
		expect(screen.getByText(HINT)).toBeTruthy();
		expect(screen.queryByText('deposit form')).toBeNull();
		expect(screen.queryByText('vault button')).toBeNull();
	});

	it('offers the same to a visitor with no wallet', () => {
		world.address = undefined;
		world.position = undefined;
		render(<VaultActionTabs />);
		expect(combined()).toBeTruthy();
	});

	it('goes to the plain deposit and back at a press', () => {
		render(<VaultActionTabs />);
		fireEvent.click(screen.getByRole('button', { name: 'combined form' }));
		expect(combined()).toBeNull();
		expect(screen.getByText('deposit form')).toBeTruthy();
		expect(screen.getByText('vault button')).toBeTruthy();
		expect(screen.getByText('Add tokenised gold to your vault as collateral.')).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: 'Deposit and borrow together' }));
		expect(combined()).toBeTruthy();
	});

	it('keeps the separate forms for a vault that holds a position, with no way to the combined one', () => {
		world.position = { collateralAmount: 10n ** 18n, debtAmount: 0n };
		render(<VaultActionTabs />);
		expect(combined()).toBeNull();
		expect(screen.getByText('deposit form')).toBeTruthy();
		expect(screen.queryByRole('button', { name: 'Deposit and borrow together' })).toBeNull();
	});

	it('assumes nothing about a position that has not been read: the separate forms stay', () => {
		world.position = undefined;
		render(<VaultActionTabs />);
		expect(combined()).toBeNull();
		expect(screen.getByText('deposit form')).toBeTruthy();
	});

	it('keeps the combined form on the page while its run is under way or stopped, after the deposit has opened the vault', () => {
		world.position = { collateralAmount: 10n ** 18n, debtAmount: 0n };
		world.phase = 'confirming';
		const { rerender } = render(<VaultActionTabs />);
		expect(combined()).toBeTruthy();
		world.phase = 'failed';
		rerender(<VaultActionTabs />);
		expect(combined()).toBeTruthy();
		world.phase = 'idle';
		rerender(<VaultActionTabs />);
		expect(combined()).toBeNull();
	});

	it('leaves the other tabs as they were', () => {
		world.tab = 'mint';
		render(<VaultActionTabs />);
		expect(combined()).toBeNull();
		expect(screen.getByText('mint form')).toBeTruthy();
		expect(screen.getByText('vault button')).toBeTruthy();
		expect(screen.queryByRole('button', { name: 'Deposit and borrow together' })).toBeNull();
	});
});
