import { type Address } from 'viem';
import { useReadContract, useReadContracts } from 'wagmi';
import {
	AAVE_V3_BORROWED_TOKEN,
	AAVE_V3_POOL,
	MORPHO_BLUE,
	MORPHO_GOLD_MARKETS,
	TARGET_CHAIN_ID,
	aaveV3PoolAbi,
	morphoBlueAbi,
	morphoIrmAbi,
} from '@goldstandard/constants';
import { ChainId } from '@goldstandard/models';
import { annualPercentFromPerSecondWad, annualPercentFromRay } from './rateMath';

/** A rate that is still being read, could not be read, or was read. */
export type LoanRateRead =
	| { status: 'loading' }
	| { status: 'error' }
	| { status: 'live'; annualPercent: number };

export interface GoldLoanRate {
	lender: 'Aave' | 'Morpho';
	collateral: 'PAXG' | 'XAUT';
	lends: string;
	rate: LoanRateRead;
}

export interface GoldLoanRates {
	/** False in a build for any chain but Ethereum mainnet: the other lenders are not there. */
	available: boolean;
	rates: readonly GoldLoanRate[];
}

/** The other lenders move with every block of borrowing; a minute is fresh enough for a page that compares costs. */
const QUERY = { staleTime: 60_000, refetchInterval: 60_000 } as const;

const AVAILABLE = TARGET_CHAIN_ID === ChainId.MAINNET;
const NONE: GoldLoanRates = { available: false, rates: [] };

const read = (isLoading: boolean, annualPercent: number | undefined): LoanRateRead =>
	annualPercent !== undefined ? { status: 'live', annualPercent } : isLoading ? { status: 'loading' } : { status: 'error' };

interface MarketParams {
	loanToken: Address;
	collateralToken: Address;
	oracle: Address;
	irm: Address;
	lltv: bigint;
}

interface MarketState {
	totalSupplyAssets: bigint;
	totalSupplyShares: bigint;
	totalBorrowAssets: bigint;
	totalBorrowShares: bigint;
	lastUpdate: bigint;
	fee: bigint;
}

const isAddressText = (value: unknown): value is Address => typeof value === 'string' && value.startsWith('0x');

/** idToMarketParams as the interest rate model takes it, or undefined for anything else the read returned. */
function marketParams(result: unknown): MarketParams | undefined {
	if (!Array.isArray(result) || result.length !== 5) return undefined;
	const [loanToken, collateralToken, oracle, irm, lltv] = result;
	if (!isAddressText(loanToken) || !isAddressText(collateralToken) || !isAddressText(oracle) || !isAddressText(irm) || typeof lltv !== 'bigint') return undefined;
	return { loanToken, collateralToken, oracle, irm, lltv };
}

/** market(id) as the interest rate model takes it, or undefined for anything else the read returned. */
function marketState(result: unknown): MarketState | undefined {
	if (!Array.isArray(result) || result.length !== 6 || !result.every((value) => typeof value === 'bigint')) return undefined;
	const [totalSupplyAssets, totalSupplyShares, totalBorrowAssets, totalBorrowShares, lastUpdate, fee] = result;
	return { totalSupplyAssets, totalSupplyShares, totalBorrowAssets, totalBorrowShares, lastUpdate, fee };
}

/**
 * What it costs today to borrow dollars against tokenised gold at the other lenders on
 * Ethereum: Aave v3 (USDC against XAUT) and the Morpho markets in MORPHO_GOLD_MARKETS. Each
 * figure is a nominal annual rate read from that lender's own contracts, the basis the Gold
 * Standard rate is quoted on. A figure that cannot be read is reported as such, never guessed.
 */
export function useGoldLoanRates(): GoldLoanRates {
	const aave = useReadContract({
		chainId: ChainId.MAINNET,
		address: AAVE_V3_POOL,
		abi: aaveV3PoolAbi,
		functionName: 'getReserveData',
		args: [AAVE_V3_BORROWED_TOKEN],
		query: { ...QUERY, enabled: AVAILABLE },
	});

	const markets = useReadContracts({
		allowFailure: true,
		contracts: MORPHO_GOLD_MARKETS.flatMap((market) => [
			{ chainId: ChainId.MAINNET, address: MORPHO_BLUE, abi: morphoBlueAbi, functionName: 'idToMarketParams', args: [market.id] } as const,
			{ chainId: ChainId.MAINNET, address: MORPHO_BLUE, abi: morphoBlueAbi, functionName: 'market', args: [market.id] } as const,
		]),
		query: { ...QUERY, enabled: AVAILABLE },
	});

	// Morpho keeps a market's rate in its interest rate model, which is asked with the market's
	// own parameters and state: a second read, once the first has answered.
	const models = MORPHO_GOLD_MARKETS.map((_market, index) => {
		const params = marketParams(markets.data?.[index * 2]?.result);
		const state = marketState(markets.data?.[index * 2 + 1]?.result);
		if (!params || !state) return undefined;
		return { chainId: ChainId.MAINNET, address: params.irm, abi: morphoIrmAbi, functionName: 'borrowRateView', args: [params, state] } as const;
	});
	const ready = models.filter((model) => model !== undefined);
	const allModels = ready.length === models.length;
	const modelRates = useReadContracts({
		allowFailure: true,
		contracts: ready,
		query: { ...QUERY, enabled: AVAILABLE && allModels },
	});

	if (!AVAILABLE) return NONE;

	const aaveRate = aave.data ? annualPercentFromRay(aave.data.currentVariableBorrowRate) : undefined;
	const morphoLoading = markets.isLoading || (allModels && modelRates.isLoading);
	return {
		available: true,
		rates: [
			{ lender: 'Aave', collateral: 'XAUT', lends: 'USDC', rate: read(aave.isLoading, aaveRate) },
			...MORPHO_GOLD_MARKETS.map((market, index): GoldLoanRate => {
				const answer = allModels ? modelRates.data?.[index]?.result : undefined;
				const rate = typeof answer === 'bigint' ? annualPercentFromPerSecondWad(answer) : undefined;
				return { lender: 'Morpho', collateral: market.collateral, lends: market.lends, rate: read(morphoLoading, rate) };
			}),
		],
	};
}
