import { useVaultContext } from '@goldstandard/hooks';

/**
 * True for a visitor with no wallet and for a wallet whose vault was read and holds nothing:
 * the reader the page puts the loan form in front of. A position that has not been read yet,
 * or could not be, is not assumed empty.
 */
export function useFirstLoan(): boolean {
	const { userAddress, position } = useVaultContext();
	return !userAddress || (position.position !== undefined && !position.hasPosition);
}
