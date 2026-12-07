import { type Address } from 'viem';

// Other places on Ethereum mainnet that lend dollars against tokenised gold, for the landing
// page's comparison of what the same loan costs. Each rate is read from that protocol's own
// contracts when the page loads; nothing here is a typed figure. A market belongs in this
// list only while it lends against PAXG or XAUT, holds real borrowing and answers a rate.

/** Aave v3, the core market on Ethereum: it accepts XAUT as collateral and lends USDC. */
export const AAVE_V3_POOL: Address = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2';
export const AAVE_V3_BORROWED_TOKEN: Address = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';

/** Morpho Blue: one contract, a market per pair of collateral and lent token. */
export const MORPHO_BLUE: Address = '0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb';

export interface MorphoGoldMarket {
	id: `0x${string}`;
	collateral: 'PAXG' | 'XAUT';
	lends: string;
}

export const MORPHO_GOLD_MARKETS: readonly MorphoGoldMarket[] = [
	{ id: '0xb7843fe78e7e7fd3106a1b939645367967d1f986c2e45edb8932ad1896450877', collateral: 'XAUT', lends: 'USDT' },
	{ id: '0xeea9a2431eba248f1cc4d8d3d2a34b31cbf4884ecc602f9270372f892a2ba185', collateral: 'PAXG', lends: 'PYUSD' },
];

/** Pool.getReserveData of Aave v3: only currentVariableBorrowRate is read, a nominal annual rate with 27 decimals. */
export const aaveV3PoolAbi = [
	{
		type: 'function',
		name: 'getReserveData',
		stateMutability: 'view',
		inputs: [{ name: 'asset', type: 'address' }],
		outputs: [
			{
				name: '',
				type: 'tuple',
				components: [
					{ name: 'configuration', type: 'tuple', components: [{ name: 'data', type: 'uint256' }] },
					{ name: 'liquidityIndex', type: 'uint128' },
					{ name: 'currentLiquidityRate', type: 'uint128' },
					{ name: 'variableBorrowIndex', type: 'uint128' },
					{ name: 'currentVariableBorrowRate', type: 'uint128' },
					{ name: 'currentStableBorrowRate', type: 'uint128' },
					{ name: 'lastUpdateTimestamp', type: 'uint40' },
					{ name: 'id', type: 'uint16' },
					{ name: 'aTokenAddress', type: 'address' },
					{ name: 'stableDebtTokenAddress', type: 'address' },
					{ name: 'variableDebtTokenAddress', type: 'address' },
					{ name: 'interestRateStrategyAddress', type: 'address' },
					{ name: 'accruedToTreasury', type: 'uint128' },
					{ name: 'unbacked', type: 'uint128' },
					{ name: 'isolationModeTotalDebt', type: 'uint128' },
				],
			},
		],
	},
] as const;

const MARKET_PARAMS = [
	{ name: 'loanToken', type: 'address' },
	{ name: 'collateralToken', type: 'address' },
	{ name: 'oracle', type: 'address' },
	{ name: 'irm', type: 'address' },
	{ name: 'lltv', type: 'uint256' },
] as const;

const MARKET_STATE = [
	{ name: 'totalSupplyAssets', type: 'uint128' },
	{ name: 'totalSupplyShares', type: 'uint128' },
	{ name: 'totalBorrowAssets', type: 'uint128' },
	{ name: 'totalBorrowShares', type: 'uint128' },
	{ name: 'lastUpdate', type: 'uint128' },
	{ name: 'fee', type: 'uint128' },
] as const;

export const morphoBlueAbi = [
	{ type: 'function', name: 'idToMarketParams', stateMutability: 'view', inputs: [{ name: 'id', type: 'bytes32' }], outputs: MARKET_PARAMS },
	{ type: 'function', name: 'market', stateMutability: 'view', inputs: [{ name: 'id', type: 'bytes32' }], outputs: MARKET_STATE },
] as const;

/** A Morpho interest rate model: the borrowing rate a market charges now, per second with 18 decimals. */
export const morphoIrmAbi = [
	{
		type: 'function',
		name: 'borrowRateView',
		stateMutability: 'view',
		inputs: [
			{ name: 'marketParams', type: 'tuple', components: MARKET_PARAMS },
			{ name: 'market', type: 'tuple', components: MARKET_STATE },
		],
		outputs: [{ name: '', type: 'uint256' }],
	},
] as const;
