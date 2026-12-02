import { DEFAULT_USDC_ROUTE_POOL_FEE, parseUsdcRoutePoolFee, resolveUsdcRoute } from './usdcRoute';

const ROUTER = '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45';
const QUOTER = '0x61fFE014bA17989E743c5F6cB21bF9697530B21e';
const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const GSUSD = '0x24C3597eF975bdB565fd146f61438Ef14e15601D';
const ZERO = '0x0000000000000000000000000000000000000000';

const complete = { router: ROUTER, quoter: QUOTER, payToken: USDC, gsusd: GSUSD, poolFee: 500 };

describe('parseUsdcRoutePoolFee', () => {
	it('defaults to the 0.05% tier when unset or blank', () => {
		expect(parseUsdcRoutePoolFee(undefined)).toBe(DEFAULT_USDC_ROUTE_POOL_FEE);
		expect(parseUsdcRoutePoolFee('  ')).toBe(DEFAULT_USDC_ROUTE_POOL_FEE);
	});

	it('accepts each standard tier', () => {
		expect(parseUsdcRoutePoolFee('100')).toBe(100);
		expect(parseUsdcRoutePoolFee(' 3000 ')).toBe(3000);
	});

	it('falls back, with a warning, on a tier no factory enables', () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		expect(parseUsdcRoutePoolFee('250')).toBe(DEFAULT_USDC_ROUTE_POOL_FEE);
		expect(warn).toHaveBeenCalledOnce();
		warn.mockRestore();
	});
});

describe('resolveUsdcRoute', () => {
	it('returns the route when every address is real', () => {
		const route = resolveUsdcRoute(complete);
		expect(route?.router.address).toBe(ROUTER);
		expect(route?.quoter.address).toBe(QUOTER);
		expect(route?.payToken).toBe(USDC);
		expect(route?.gsusd).toBe(GSUSD);
		expect(route?.poolFee).toBe(500);
	});

	it.each(['router', 'quoter', 'payToken', 'gsusd'] as const)('is off when %s is unset', (key) => {
		expect(resolveUsdcRoute({ ...complete, [key]: undefined })).toBeUndefined();
		expect(resolveUsdcRoute({ ...complete, [key]: ZERO })).toBeUndefined();
		expect(resolveUsdcRoute({ ...complete, [key]: '0x1234' })).toBeUndefined();
	});

	it('is off when the paid token is GSUSD itself', () => {
		expect(resolveUsdcRoute({ ...complete, payToken: GSUSD.toLowerCase() })).toBeUndefined();
	});
});
