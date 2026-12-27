import type { FC } from 'react';
import { ChoiceOfTwo } from '../ChoiceOfTwo';

interface ReceiveChoiceProps {
	/** The token the pool pays in, as the token itself names it. */
	symbol: string;
	/** True while the borrowed GSUSD is to be sold for that token. */
	usdc: boolean;
	onChange(usdc: boolean): void;
}

/** What the borrower leaves with: the GSUSD itself, or the token the GSUSD/USDC pool pays in. */
export const ReceiveChoice: FC<ReceiveChoiceProps> = ({ symbol, usdc, onChange }) => (
	<ChoiceOfTwo
		label="What you receive"
		options={[
			{ value: 'gsusd', label: 'Receive GSUSD' },
			{ value: 'pair', label: `Receive ${symbol}` },
		]}
		value={usdc ? 'pair' : 'gsusd'}
		onChange={(value) => onChange(value === 'pair')}
	/>
);
