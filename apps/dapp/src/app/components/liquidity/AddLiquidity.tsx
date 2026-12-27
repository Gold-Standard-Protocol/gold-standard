import { type FC, useState } from 'react';
import type { LiquidityPoolReads } from '@goldstandard/hooks';
import { ChoiceOfTwo } from '../ChoiceOfTwo';
import { AddLiquidityForm } from './AddLiquidityForm';
import { WORDING } from './liquidityWording';
import { PairOnlyForm } from './PairOnlyForm';

type What = 'both' | 'pair';

/** The two ways into the pool: both tokens around the price, or the paired token alone below it. */
export const AddLiquidity: FC<{ reads: LiquidityPoolReads }> = ({ reads }) => {
	const [what, setWhat] = useState<What>('both');
	const symbol = reads.pool?.pairSymbol ?? 'USDC';
	if (reads.status === 'off') return null;
	return (
		<div className="flex flex-col gap-4">
			<ChoiceOfTwo<What>
				label={WORDING.whatToAdd}
				options={[
					{ value: 'both', label: WORDING.both(symbol) },
					{ value: 'pair', label: WORDING.pairOnly(symbol) },
				]}
				value={what}
				onChange={setWhat}
			/>
			{what === 'both' ? <AddLiquidityForm reads={reads} /> : <PairOnlyForm reads={reads} />}
		</div>
	);
};
