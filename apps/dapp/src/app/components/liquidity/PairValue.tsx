import { gsusdFigure, pairFigure, type PairFigures } from './liquidityWording';

/**
 * The two amounts of a position or a deposit, as one value. Each amount stays on one line; on
 * a narrow screen the second moves under the first, never a symbol alone.
 */
export function PairValue({ figures }: { figures: PairFigures }) {
	return (
		<>
			<span className="whitespace-nowrap">{gsusdFigure(figures.gsusd)}</span>{' '}
			<span className="whitespace-nowrap">and {pairFigure(figures)}</span>
		</>
	);
}
