import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import VaultDashboard from './VaultDashboard';

const world = vi.hoisted(() => ({
	address: undefined as string | undefined,
	position: undefined as { collateralAmount: bigint; debtAmount: bigint } | undefined,
	mounts: 0,
}));
vi.mock('@goldstandard/hooks', () => ({
	VaultProvider: ({ children }: { children: React.ReactNode }) => children,
	useVaultContext: () => ({ userAddress: world.address, position: { position: world.position, hasPosition: !!world.position && world.position.collateralAmount > 0n } }),
}));
vi.mock('./components/Reveal', () => ({ Reveal: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('./components/vault/VaultPositionCard', () => ({ VaultPositionCard: () => <i data-part="position" /> }));
vi.mock('./components/vault/VaultIntro', () => ({ VaultIntro: () => <i data-part="intro" /> }));
vi.mock('./components/vault/VaultHistory', () => ({ VaultHistory: () => <i data-part="history" /> }));
vi.mock('./components/vault/VaultActionTabs', async () => {
	const { useEffect } = await import('react');
	return {
		VaultActionTabs: () => {
			useEffect(() => {
				world.mounts += 1;
			}, []);
			return <i data-part="actions" />;
		},
	};
});

const page = () => (
	<MemoryRouter>
		<VaultDashboard />
	</MemoryRouter>
);
const parts = (container: HTMLElement) => [...container.querySelectorAll('[data-part]')].map((part) => part.getAttribute('data-part'));

describe('VaultDashboard', () => {
	beforeEach(() => {
		world.address = undefined;
		world.position = undefined;
		world.mounts = 0;
	});

	it('puts the form first for a visitor with no wallet, with no card about a vault they cannot have', () => {
		expect(parts(render(page()).container)).toEqual(['actions', 'intro', 'history']);
	});

	it('puts the form first for a wallet with no vault, and says there is none under it', () => {
		world.address = '0xaa';
		world.position = { collateralAmount: 0n, debtAmount: 0n };
		expect(parts(render(page()).container)).toEqual(['actions', 'position', 'intro', 'history']);
	});

	it.each([
		['holds a position', { collateralAmount: 1n, debtAmount: 0n }],
		['has not been read', undefined],
	])('puts the position first when the vault %s', (_case, position) => {
		world.address = '0xaa';
		world.position = position;
		expect(parts(render(page()).container)).toEqual(['position', 'actions', 'history']);
	});

	it('keeps the form itself when a loan opens the vault under it', () => {
		world.address = '0xaa';
		world.position = { collateralAmount: 0n, debtAmount: 0n };
		const { container, rerender } = render(page());
		world.position = { collateralAmount: 1n, debtAmount: 1n };
		rerender(page());
		expect(parts(container)).toEqual(['position', 'actions', 'history']);
		expect(world.mounts).toBe(1);
	});
});
