import { render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { Token } from '@goldstandard/models';
import { TokenSelectionDialog } from './TokenSelectionDialog';

const world = vi.hoisted(() => ({ connected: false }));
vi.mock('wagmi', () => ({ useAccount: () => ({ isConnected: world.connected }) }));
vi.mock('@goldstandard/hooks', () => ({ useTokenBalance: () => ({ data: undefined, isLoading: false }) }));

const PAXG = new Token({ chainId: 1, address: '0x45804880De22913dAFE09f4980848ECE6EcbAf78', decimals: 18, symbol: 'PAXG', name: 'Paxos Gold', image: '', gold: true, priceApiId: 'PAXG' });
const dialog = () => render(<TokenSelectionDialog open setOpen={vi.fn()} onTokenSelected={vi.fn()} title="Select" description="Pick one" tokens={{ PAXG }} />);

describe('TokenSelectionDialog', () => {
	it('says nothing of a balance to a visitor with no wallet', () => {
		world.connected = false;
		dialog();
		expect(screen.getByText('Paxos Gold')).toBeTruthy();
		expect(screen.queryByText('Balance unavailable')).toBeNull();
	});

	it('says when a connected wallet could not be read', () => {
		world.connected = true;
		dialog();
		expect(screen.getByText('Balance unavailable')).toBeTruthy();
	});
});
