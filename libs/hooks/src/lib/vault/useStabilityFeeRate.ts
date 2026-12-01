import { useReadContract } from 'wagmi';
import { type Address, encodePacked, keccak256 } from 'viem';
import { getStabilityModuleContractConfig, type GoldVaultChainId } from '@goldstandard/constants';

/** StabilityModule.PRECISION: a per-second rate of exactly 1e18 charges nothing. */
const PRECISION = 10n ** 18n;
/** StabilityModule.SECONDS_PER_YEAR (365 days). */
const SECONDS_PER_YEAR = 31_536_000n;

/**
 * The nominal annual rate, in percent, behind a per-second rate as StabilityModule stores it
 * (`PRECISION + annualBps * PRECISION / (10000 * SECONDS_PER_YEAR)`). The contract's division
 * rounds down, so the figure is rounded to the nearest basis point to give back the rate
 * governance set: 200 bps reads as 2, never 1.9999. Undefined for a value below PRECISION,
 * which the contract never stores for an initialised collateral.
 */
export function annualPercentFromPerSecondRate(perSecondRate: bigint): number | undefined {
	if (perSecondRate < PRECISION) return undefined;
	const scaled = (perSecondRate - PRECISION) * 10_000n * SECONDS_PER_YEAR;
	const bps = (scaled + PRECISION / 2n) / PRECISION;
	return Number(bps) / 100;
}

export interface StabilityFeeRate {
	/** Nominal annual borrowing rate in percent (2 for 2%); undefined until the read lands. */
	annualPercent: number | undefined;
	isLoading: boolean;
	isError: boolean;
}

/**
 * The annual borrowing rate of one collateral, read from StabilityModule. Governance sets it
 * through the timelock, so the pages that quote it read the chain and never a typed figure.
 */
export function useStabilityFeeRate(
	chainId: GoldVaultChainId | undefined,
	collateralToken: Address | undefined
): StabilityFeeRate {
	const config = getStabilityModuleContractConfig(chainId);
	const collateralId = collateralToken ? keccak256(encodePacked(['address'], [collateralToken])) : undefined;

	const { data, isLoading, isError } = useReadContract({
		...config,
		functionName: 'stabilityFeeRate',
		args: collateralId ? [collateralId] : undefined,
		// The rate moves only through the 48 hour timelock, so the read is deliberately slow.
		query: { enabled: Boolean(config && collateralId), staleTime: 60_000 },
	});

	const raw = typeof data === 'bigint' ? data : undefined;
	return {
		annualPercent: raw === undefined ? undefined : annualPercentFromPerSecondRate(raw),
		isLoading,
		isError,
	};
}
