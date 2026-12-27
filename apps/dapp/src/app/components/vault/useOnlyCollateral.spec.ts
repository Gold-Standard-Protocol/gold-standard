import { renderHook } from '@testing-library/react';
import { vi } from 'vitest';
import { Token } from '@goldstandard/models';
import { useOnlyCollateral } from './useOnlyCollateral';

const world = vi.hoisted(() => ({ selected: undefined as string | undefined, setSelectedToken: vi.fn() }));
vi.mock('@goldstandard/hooks', () => ({
	useVaultContext: () => ({ state: { selectedToken: world.selected } }),
	useVaultStateActions: () => ({ setSelectedToken: world.setSelectedToken }),
}));

const token = (address: string, symbol: string) => new Token({ chainId: 1, address, decimals: 18, symbol, name: symbol, image: '', gold: true, priceApiId: symbol });
const PAXG = token('0x45804880De22913dAFE09f4980848ECE6EcbAf78', 'PAXG');
const XAUT = token('0x68749665FF8D2d112Fa859AA293F07A622782F38', 'XAUT');

describe('useOnlyCollateral', () => {
	beforeEach(() => {
		world.selected = undefined;
		world.setSelectedToken.mockClear();
	});

	it('picks the one collateral the vault accepts', () => {
		const { result } = renderHook(() => useOnlyCollateral({ PAXG }));
		expect(result.current).toBe(true);
		expect(world.setSelectedToken).toHaveBeenCalledWith(PAXG.address);
	});

	it('leaves a token already picked alone', () => {
		world.selected = PAXG.address;
		const { result } = renderHook(() => useOnlyCollateral({ PAXG }));
		expect(result.current).toBe(true);
		expect(world.setSelectedToken).not.toHaveBeenCalled();
	});

	it.each([
		['two are accepted', { PAXG, XAUT }],
		['none is', {}],
		['the list is still being read', undefined],
	])('picks nothing while %s', (_case, tokens) => {
		const { result } = renderHook(() => useOnlyCollateral(tokens));
		expect(result.current).toBe(false);
		expect(world.setSelectedToken).not.toHaveBeenCalled();
	});
});
