// The parts of Uniswap v3 the liquidity widget calls: the NonfungiblePositionManager that
// holds positions, the factory that names a pair's pool, and the pool's own price.

const MINT_PARAMS = {
	name: 'params',
	type: 'tuple',
	components: [
		{ name: 'token0', type: 'address' },
		{ name: 'token1', type: 'address' },
		{ name: 'fee', type: 'uint24' },
		{ name: 'tickLower', type: 'int24' },
		{ name: 'tickUpper', type: 'int24' },
		{ name: 'amount0Desired', type: 'uint256' },
		{ name: 'amount1Desired', type: 'uint256' },
		{ name: 'amount0Min', type: 'uint256' },
		{ name: 'amount1Min', type: 'uint256' },
		{ name: 'recipient', type: 'address' },
		{ name: 'deadline', type: 'uint256' },
	],
} as const;

export const uniswapPositionManagerAbi = [
	{ type: 'function', name: 'factory', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'address' }] },
	{
		type: 'function',
		name: 'balanceOf',
		stateMutability: 'view',
		inputs: [{ name: 'owner', type: 'address' }],
		outputs: [{ name: '', type: 'uint256' }],
	},
	{
		type: 'function',
		name: 'tokenOfOwnerByIndex',
		stateMutability: 'view',
		inputs: [
			{ name: 'owner', type: 'address' },
			{ name: 'index', type: 'uint256' },
		],
		outputs: [{ name: '', type: 'uint256' }],
	},
	{
		type: 'function',
		name: 'positions',
		stateMutability: 'view',
		inputs: [{ name: 'tokenId', type: 'uint256' }],
		outputs: [
			{ name: 'nonce', type: 'uint96' },
			{ name: 'operator', type: 'address' },
			{ name: 'token0', type: 'address' },
			{ name: 'token1', type: 'address' },
			{ name: 'fee', type: 'uint24' },
			{ name: 'tickLower', type: 'int24' },
			{ name: 'tickUpper', type: 'int24' },
			{ name: 'liquidity', type: 'uint128' },
			{ name: 'feeGrowthInside0LastX128', type: 'uint256' },
			{ name: 'feeGrowthInside1LastX128', type: 'uint256' },
			{ name: 'tokensOwed0', type: 'uint128' },
			{ name: 'tokensOwed1', type: 'uint128' },
		],
	},
	{
		type: 'function',
		name: 'mint',
		stateMutability: 'payable',
		inputs: [MINT_PARAMS],
		outputs: [
			{ name: 'tokenId', type: 'uint256' },
			{ name: 'liquidity', type: 'uint128' },
			{ name: 'amount0', type: 'uint256' },
			{ name: 'amount1', type: 'uint256' },
		],
	},
	{
		type: 'function',
		name: 'decreaseLiquidity',
		stateMutability: 'payable',
		inputs: [
			{
				name: 'params',
				type: 'tuple',
				components: [
					{ name: 'tokenId', type: 'uint256' },
					{ name: 'liquidity', type: 'uint128' },
					{ name: 'amount0Min', type: 'uint256' },
					{ name: 'amount1Min', type: 'uint256' },
					{ name: 'deadline', type: 'uint256' },
				],
			},
		],
		outputs: [
			{ name: 'amount0', type: 'uint256' },
			{ name: 'amount1', type: 'uint256' },
		],
	},
	{
		type: 'function',
		name: 'collect',
		stateMutability: 'payable',
		inputs: [
			{
				name: 'params',
				type: 'tuple',
				components: [
					{ name: 'tokenId', type: 'uint256' },
					{ name: 'recipient', type: 'address' },
					{ name: 'amount0Max', type: 'uint128' },
					{ name: 'amount1Max', type: 'uint128' },
				],
			},
		],
		outputs: [
			{ name: 'amount0', type: 'uint256' },
			{ name: 'amount1', type: 'uint256' },
		],
	},
	{
		type: 'function',
		name: 'multicall',
		stateMutability: 'payable',
		inputs: [{ name: 'data', type: 'bytes[]' }],
		outputs: [{ name: 'results', type: 'bytes[]' }],
	},
] as const;

export const uniswapV3FactoryAbi = [
	{
		type: 'function',
		name: 'getPool',
		stateMutability: 'view',
		inputs: [
			{ name: 'tokenA', type: 'address' },
			{ name: 'tokenB', type: 'address' },
			{ name: 'fee', type: 'uint24' },
		],
		outputs: [{ name: 'pool', type: 'address' }],
	},
] as const;

export const uniswapV3PoolAbi = [
	{
		type: 'function',
		name: 'slot0',
		stateMutability: 'view',
		inputs: [],
		outputs: [
			{ name: 'sqrtPriceX96', type: 'uint160' },
			{ name: 'tick', type: 'int24' },
			{ name: 'observationIndex', type: 'uint16' },
			{ name: 'observationCardinality', type: 'uint16' },
			{ name: 'observationCardinalityNext', type: 'uint16' },
			{ name: 'feeProtocol', type: 'uint8' },
			{ name: 'unlocked', type: 'bool' },
		],
	},
	{ type: 'function', name: 'tickSpacing', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'int24' }] },
] as const;
