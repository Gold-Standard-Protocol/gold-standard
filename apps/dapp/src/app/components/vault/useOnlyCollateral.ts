import { useEffect } from 'react';
import type { Address } from 'viem';
import { useVaultContext, useVaultStateActions } from '@goldstandard/hooks';
import type { Token } from '@goldstandard/models';

/**
 * Picks the collateral when the vault accepts exactly one, so nobody is asked to choose from
 * a list of one. Returns true in that case: the form then names the token and offers no
 * picker. With two or more, the choice stays with the user.
 */
export function useOnlyCollateral(activeTokens: Readonly<Record<string, Token | undefined>> | undefined): boolean {
	const { state } = useVaultContext();
	const { setSelectedToken } = useVaultStateActions();
	const listed = Object.values(activeTokens ?? {}).filter((token): token is Token => token !== undefined);
	const only = listed.length === 1 ? (listed[0].address as Address) : undefined;
	const picked = state.selectedToken !== undefined;

	useEffect(() => {
		if (only && !picked) setSelectedToken(only);
	}, [only, picked, setSelectedToken]);

	return only !== undefined;
}
