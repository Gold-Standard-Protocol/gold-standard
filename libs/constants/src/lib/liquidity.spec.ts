import {
	LIQUIDITY_BAND_LOWER,
	LIQUIDITY_BAND_UPPER,
	LIQUIDITY_FORM_PATH,
	LIQUIDITY_WIDGET_ENABLED,
	getLiquidityConfig,
	resolveLiquidityConfig,
} from './liquidity';

const MANAGER = '0xC36442b4a4522E871399CD717aBDD847Ab11FE88';
const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const GSUSD = '0x24C3597eF975bdB565fd146f61438Ef14e15601D';
const ZERO = '0x0000000000000000000000000000000000000000';

const complete = { positionManager: MANAGER, pairToken: USDC, gsusd: GSUSD, poolFee: 500 };

describe('resolveLiquidityConfig', () => {
	it('returns the configuration when every address is real', () => {
		expect(resolveLiquidityConfig(complete)).toEqual({ positionManager: MANAGER, pairToken: USDC, gsusd: GSUSD, poolFee: 500 });
	});

	it.each(['positionManager', 'pairToken', 'gsusd'] as const)('is off when %s is unset, zero or malformed', (key) => {
		expect(resolveLiquidityConfig({ ...complete, [key]: undefined })).toBeUndefined();
		expect(resolveLiquidityConfig({ ...complete, [key]: ZERO })).toBeUndefined();
		expect(resolveLiquidityConfig({ ...complete, [key]: '0x1234' })).toBeUndefined();
	});

	it('is off when the paired token is GSUSD itself', () => {
		expect(resolveLiquidityConfig({ ...complete, pairToken: GSUSD.toLowerCase() })).toBeUndefined();
	});
});

describe('the build without the variables', () => {
	it('carries no widget on any chain', () => {
		expect(LIQUIDITY_WIDGET_ENABLED).toBe(false);
		expect(getLiquidityConfig(1)).toBeUndefined();
		expect(getLiquidityConfig(undefined)).toBeUndefined();
	});
});

describe('the price band', () => {
	it('runs from 0.995 to 1.005 of the paired token per GSUSD', () => {
		expect(Number(LIQUIDITY_BAND_LOWER.numerator) / Number(LIQUIDITY_BAND_LOWER.denominator)).toBe(0.995);
		expect(Number(LIQUIDITY_BAND_UPPER.numerator) / Number(LIQUIDITY_BAND_UPPER.denominator)).toBe(1.005);
	});

	it('names the form by the Earn page and its anchor', () => {
		expect(LIQUIDITY_FORM_PATH).toBe('/pool#liquidity');
	});
});
