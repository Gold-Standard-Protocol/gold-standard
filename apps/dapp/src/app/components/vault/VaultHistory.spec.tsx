import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VaultHistory } from './VaultHistory';

const WALLET = '0x00000000000000000000000000000000000000b2';

const state = vi.hoisted(() => ({ history: {} as Record<string, unknown> }));

vi.mock('wagmi', async (importOriginal) => ({
	...(await importOriginal<typeof import('wagmi')>()),
	useAccount: () => ({ address: WALLET }),
}));

vi.mock('@goldstandard/hooks', async (importOriginal) => ({
	...(await importOriginal<typeof import('@goldstandard/hooks')>()),
	useVaultContext: () => ({ chainId: 1, position: {}, collateralDecimals: 18, collateralSymbol: 'PAXG' }),
	useVaultHistory: () => state.history,
}));

describe('VaultHistory', () => {
	beforeEach(() => {
		state.history = { isLoading: false, isError: false, data: [] };
	});

	it('says a failed read will be retried and links to the wallet on Etherscan', () => {
		state.history = { isLoading: false, isError: true, error: new Error('rate limit exceeded') };
		render(<VaultHistory />);
		expect(screen.getByRole('alert').textContent).toContain("Could not load this wallet's history. It will retry shortly.");
		expect(screen.getByRole('link', { name: 'See this wallet on Etherscan' })).toHaveProperty(
			'href',
			expect.stringMatching(new RegExp(`etherscan\\.io/address/${WALLET}$`))
		);
	});

	it('does not promise a retry when the endpoint keeps no old history', () => {
		state.history = { isLoading: false, isError: true, error: new Error('Archive requests require a personal token.') };
		render(<VaultHistory />);
		expect(screen.getByRole('alert').textContent).toContain('does not keep event history');
		expect(screen.getByRole('alert').textContent).not.toContain('retry');
	});

	it('lists what the wallet did', () => {
		state.history = {
			...state.history,
			data: [{ kind: 'mint', amount: 1_000n * 10n ** 18n, token: undefined, goldAmount: undefined, txHash: `0x${'1'.repeat(64)}`, blockNumber: 1n, logIndex: 0, timestamp: 1_795_778_147 }],
		};
		render(<VaultHistory />);
		expect(screen.getByRole('listitem').textContent).toContain('1,000');
		expect(screen.queryByRole('alert')).toBeNull();
	});
});
