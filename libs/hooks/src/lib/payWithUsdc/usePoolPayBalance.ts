import { erc20Abi, parseAbi, zeroAddress } from 'viem';
import { useReadContract } from 'wagmi';
import { getUsdcRoute, uniswapV3FactoryAbi, type GoldVaultChainId } from '@goldstandard/constants';

/** The quoter names the factory its pools come from, so no address of it is configured or assumed. */
const factoryOfAbi = parseAbi(['function factory() view returns (address)']);
const BALANCE_INTERVAL_MS = 30_000;

/**
 * How much of the paid token the GSUSD/USDC pool holds: a ceiling on what any sale of GSUSD
 * can bring in, whatever its price. Needs no wallet. Undefined while unread, without a pool
 * and in a build without the route.
 */
export function usePoolPayBalance(chainId: GoldVaultChainId | undefined, enabled = true): bigint | undefined {
	const route = getUsdcRoute(chainId);
	const on = enabled && !!route;
	const factory = useReadContract({
		address: route?.quoter.address,
		abi: factoryOfAbi,
		functionName: 'factory',
		query: { enabled: on, staleTime: Infinity },
	});
	const pool = useReadContract({
		address: factory.data,
		abi: uniswapV3FactoryAbi,
		functionName: 'getPool',
		args: route ? [route.gsusd, route.payToken, route.poolFee] : undefined,
		query: { enabled: on && !!factory.data, staleTime: 60_000 },
	});
	const poolAddress = pool.data !== undefined && pool.data !== zeroAddress ? pool.data : undefined;
	const balance = useReadContract({
		address: route?.payToken,
		abi: erc20Abi,
		functionName: 'balanceOf',
		args: poolAddress ? [poolAddress] : undefined,
		query: { enabled: on && !!poolAddress, refetchInterval: BALANCE_INTERVAL_MS },
	});
	return on ? balance.data : undefined;
}
