/**
 * Hand-written subset of the Uniswap v3 QuoterV2 ABI: the two single-hop quotes the dapp
 * needs, by amount paid in and by amount received.
 *
 * Both quotes are deliberately non-view on-chain (they perform the swap and revert
 * inside the pool callback to read the result), so they must be read through a
 * simulation (wagmi useSimulateContract) rather than useReadContract. A pool with no
 * liquidity reverts with "swaps entirely within 0-liquidity regions are not supported",
 * and a pool that does not exist reverts with no data; both mean "no route".
 */
export const uniswapQuoterV2Abi = [
	{
		inputs: [
			{
				components: [
					{ internalType: 'address', name: 'tokenIn', type: 'address' },
					{ internalType: 'address', name: 'tokenOut', type: 'address' },
					{ internalType: 'uint256', name: 'amountIn', type: 'uint256' },
					{ internalType: 'uint24', name: 'fee', type: 'uint24' },
					{ internalType: 'uint160', name: 'sqrtPriceLimitX96', type: 'uint160' },
				],
				internalType: 'struct IQuoterV2.QuoteExactInputSingleParams',
				name: 'params',
				type: 'tuple',
			},
		],
		name: 'quoteExactInputSingle',
		outputs: [
			{ internalType: 'uint256', name: 'amountOut', type: 'uint256' },
			{ internalType: 'uint160', name: 'sqrtPriceX96After', type: 'uint160' },
			{ internalType: 'uint32', name: 'initializedTicksCrossed', type: 'uint32' },
			{ internalType: 'uint256', name: 'gasEstimate', type: 'uint256' },
		],
		stateMutability: 'nonpayable',
		type: 'function',
	},
	{
		inputs: [
			{
				components: [
					{ internalType: 'address', name: 'tokenIn', type: 'address' },
					{ internalType: 'address', name: 'tokenOut', type: 'address' },
					{ internalType: 'uint256', name: 'amount', type: 'uint256' },
					{ internalType: 'uint24', name: 'fee', type: 'uint24' },
					{ internalType: 'uint160', name: 'sqrtPriceLimitX96', type: 'uint160' },
				],
				internalType: 'struct IQuoterV2.QuoteExactOutputSingleParams',
				name: 'params',
				type: 'tuple',
			},
		],
		name: 'quoteExactOutputSingle',
		outputs: [
			{ internalType: 'uint256', name: 'amountIn', type: 'uint256' },
			{ internalType: 'uint160', name: 'sqrtPriceX96After', type: 'uint160' },
			{ internalType: 'uint32', name: 'initializedTicksCrossed', type: 'uint32' },
			{ internalType: 'uint256', name: 'gasEstimate', type: 'uint256' },
		],
		stateMutability: 'nonpayable',
		type: 'function',
	},
] as const;

/**
 * The same two functions declared as reads. The quoter is written to be called and never
 * sent: it swaps, reads the outcome and undoes it. wagmi's simulation hook runs only with a
 * wallet connected, so a price shown to a visitor who has none is asked for as a read.
 */
export const uniswapQuoterV2ReadAbi = [
	{ ...uniswapQuoterV2Abi[0], stateMutability: 'view' },
	{ ...uniswapQuoterV2Abi[1], stateMutability: 'view' },
] as const;
