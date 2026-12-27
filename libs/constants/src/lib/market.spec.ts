import { gsusdBuyUrl, gsusdPoolUrl, uniswapSwapUrl } from './market';

const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const GSUSD = '0x24C3597eF975bdB565fd146f61438Ef14e15601D';
const ZERO = '0x0000000000000000000000000000000000000000';

describe('gsusdBuyUrl', () => {
	it('opens the Uniswap swap of the paired token for GSUSD on mainnet', () => {
		expect(gsusdBuyUrl({ chainId: 1, marketToken: USDC, gsusd: GSUSD })).toBe(
			`https://app.uniswap.org/swap?chain=mainnet&inputCurrency=${USDC}&outputCurrency=${GSUSD}`
		);
	});

	it.each([
		['the build is not for mainnet', { chainId: 11155111, marketToken: USDC, gsusd: GSUSD }],
		['no paired token is set', { chainId: 1, marketToken: undefined, gsusd: GSUSD }],
		['the paired token is the unset address', { chainId: 1, marketToken: ZERO, gsusd: GSUSD }],
		['the paired token is not an address', { chainId: 1, marketToken: '0x1234', gsusd: GSUSD }],
		['GSUSD is not deployed', { chainId: 1, marketToken: USDC, gsusd: ZERO }],
		['the paired token is GSUSD itself', { chainId: 1, marketToken: GSUSD, gsusd: GSUSD.toLowerCase() }],
	])('offers no link when %s', (_case, market) => {
		expect(gsusdBuyUrl(market)).toBeUndefined();
	});
});

describe('uniswapSwapUrl', () => {
	const PAXG = '0x45804880De22913dAFE09f4980848ECE6EcbAf78';

	it('opens the swap of USDC for a collateral on mainnet', () => {
		expect(uniswapSwapUrl(1, USDC, PAXG)).toBe(`https://app.uniswap.org/swap?chain=mainnet&inputCurrency=${USDC}&outputCurrency=${PAXG}`);
	});

	it('offers no link off mainnet, without both tokens or between a token and itself', () => {
		expect(uniswapSwapUrl(11155111, USDC, PAXG)).toBeUndefined();
		expect(uniswapSwapUrl(1, undefined, PAXG)).toBeUndefined();
		expect(uniswapSwapUrl(1, USDC, ZERO)).toBeUndefined();
		expect(uniswapSwapUrl(1, PAXG, PAXG.toLowerCase())).toBeUndefined();
	});
});

describe('gsusdPoolUrl', () => {
	it('opens the page of the GSUSD pool on mainnet', () => {
		expect(gsusdPoolUrl(1)).toBe('https://app.uniswap.org/explore/pools/ethereum/0xf153226e4e7C5e2E269Bd2668509cfcC6b003c99');
	});

	it('offers no link on a chain without the pool', () => {
		expect(gsusdPoolUrl(11155111)).toBeUndefined();
		expect(gsusdPoolUrl(31337)).toBeUndefined();
	});
});
