import {
	amount0ToAdd,
	amount1ToAdd,
	amountsForLiquidity,
	liquidityForAmount0,
	liquidityForAmount1,
	maxDepositAmount,
	minimumAmounts,
	toleranceBounds,
	pairedDeposit,
} from './amounts';
import { getSqrtRatioAtTick, Q96 } from './tickMath';

const E18 = 10n ** 18n;
const USDC = 10n ** 6n;

/** Within one part in a billion: the vectors come from decimals, the code from the pool's integer steps. */
const close = (actual: bigint, expected: bigint): void => {
	const gap = actual > expected ? actual - expected : expected - actual;
	expect(gap * 1_000_000_000n).toBeLessThanOrEqual(expected);
};

// The mainnet order: GSUSD is token0, the band is ticks -276380 to -276270, the price is one dollar.
const first = { sqrtPrice: Q96 / 10n ** 6n, sqrtLower: getSqrtRatioAtTick(-276380), sqrtUpper: getSqrtRatioAtTick(-276270) };
// The other order: USDC is token0, the band is ticks 276270 to 276380.
const second = { sqrtPrice: Q96 * 10n ** 6n, sqrtLower: getSqrtRatioAtTick(276270), sqrtUpper: getSqrtRatioAtTick(276380) };

// Derived apart from this code with 80-digit decimals, from L = a0 * sqrtP * sqrtB / (sqrtB - sqrtP)
// and a1 = L * (sqrtP - sqrtA): 1,000 GSUSD at one dollar pairs with 1,035.989741 USDC, because
// the band rounded outward reaches a little further below a dollar than above it.
const LIQUIDITY_FOR_1000 = 370_707_851_822_607_956n;
const USDC_FOR_1000 = 1_035_989_741n;

describe('pairedDeposit', () => {
	it('pairs a GSUSD amount with its USDC when GSUSD is token0', () => {
		const deposit = pairedDeposit({ ...first, side: 0, amount: 1_000n * E18 });
		expect(deposit?.amount0).toBe(1_000n * E18);
		close(deposit?.liquidity ?? 0n, LIQUIDITY_FOR_1000);
		close(deposit?.amount1 ?? 0n, USDC_FOR_1000);
	});

	it('pairs a GSUSD amount with its USDC when GSUSD is token1', () => {
		const deposit = pairedDeposit({ ...second, side: 1, amount: 1_000n * E18 });
		expect(deposit?.amount1).toBe(1_000n * E18);
		close(deposit?.liquidity ?? 0n, LIQUIDITY_FOR_1000);
		close(deposit?.amount0 ?? 0n, USDC_FOR_1000);
	});

	it('gives the same pair whichever token is typed', () => {
		const fromUsdc = pairedDeposit({ ...first, side: 1, amount: USDC_FOR_1000 });
		close(fromUsdc?.amount0 ?? 0n, 1_000n * E18);
		close(fromUsdc?.liquidity ?? 0n, LIQUIDITY_FOR_1000);
	});

	it('never lets the computed token be what limits the position', () => {
		const deposit = pairedDeposit({ ...first, side: 0, amount: 1_234_567_891_234_567_890_123n });
		if (!deposit) throw new Error('expected a deposit');
		// The position manager mints the smaller of what each amount buys.
		expect(liquidityForAmount1(first.sqrtLower, first.sqrtPrice, deposit.amount1)).toBeGreaterThanOrEqual(deposit.liquidity);
		expect(liquidityForAmount0(first.sqrtPrice, first.sqrtUpper, deposit.amount0)).toBe(deposit.liquidity);
		// And the pool then takes no more than either stated amount.
		expect(amount0ToAdd(first.sqrtPrice, first.sqrtUpper, deposit.liquidity)).toBeLessThanOrEqual(deposit.amount0);
		expect(amount1ToAdd(first.sqrtLower, first.sqrtPrice, deposit.liquidity)).toBeLessThanOrEqual(deposit.amount1);
	});

	it('is undefined at or outside the edges of the range, where a position holds one token', () => {
		expect(pairedDeposit({ ...first, sqrtPrice: first.sqrtLower, side: 0, amount: E18 })).toBeUndefined();
		expect(pairedDeposit({ ...first, sqrtPrice: first.sqrtUpper, side: 0, amount: E18 })).toBeUndefined();
		expect(pairedDeposit({ ...first, sqrtPrice: first.sqrtUpper + 1n, side: 1, amount: USDC })).toBeUndefined();
	});

	it('is undefined for nothing, and for an amount too small to buy liquidity', () => {
		expect(pairedDeposit({ ...first, side: 0, amount: 0n })).toBeUndefined();
		expect(pairedDeposit({ ...second, side: 1, amount: 1n })).toBeUndefined();
	});
});

describe('amountsForLiquidity', () => {
	it('returns what was added, less the rounding the pool keeps', () => {
		const held = amountsForLiquidity(first.sqrtPrice, first.sqrtLower, first.sqrtUpper, LIQUIDITY_FOR_1000);
		close(held.amount0, 1_000n * E18);
		close(held.amount1, USDC_FOR_1000);
		expect(held.amount1).toBeLessThanOrEqual(USDC_FOR_1000);
	});

	// Below the range everything is token0: L * (1/sqrtA - 1/sqrtB), which is 2,038.89 GSUSD
	// for this liquidity (80-digit decimals). Above it everything is token1: 2,038.69 USDC.
	it('holds one token only outside the range', () => {
		const below = amountsForLiquidity(first.sqrtLower - 1n, first.sqrtLower, first.sqrtUpper, LIQUIDITY_FOR_1000);
		expect(below.amount1).toBe(0n);
		const above = amountsForLiquidity(first.sqrtUpper + 1n, first.sqrtLower, first.sqrtUpper, LIQUIDITY_FOR_1000);
		expect(above.amount0).toBe(0n);
		close(below.amount0, 2_038_893_058_531_345_170_389n);
		close(above.amount1, 2_038_694_579n);
	});
});

describe('maxDepositAmount', () => {
	it('is the balance when the other token covers it', () => {
		expect(maxDepositAmount({ ...first, side: 0, balance: 1_000n * E18, otherBalance: 5_000n * USDC })).toBe(1_000n * E18);
	});

	it('is what the other token can pair with when that runs out first', () => {
		const max = maxDepositAmount({ ...first, side: 0, balance: 5_000n * E18, otherBalance: USDC_FOR_1000 });
		close(max, 1_000n * E18);
		// The deposit built from it fits both balances.
		const deposit = pairedDeposit({ ...first, side: 0, amount: max });
		expect(deposit?.amount1).toBeLessThanOrEqual(USDC_FOR_1000);
	});

	it('works from the token1 side and in the other order', () => {
		const max = maxDepositAmount({ ...second, side: 0, balance: 9_000n * USDC, otherBalance: 1_000n * E18 });
		close(max, USDC_FOR_1000);
		const deposit = pairedDeposit({ ...second, side: 0, amount: max });
		expect(deposit?.amount1).toBeLessThanOrEqual(1_000n * E18);
	});

	it('is nothing when the other balance is nothing or the price is outside the range', () => {
		expect(maxDepositAmount({ ...first, side: 0, balance: E18, otherBalance: 0n })).toBe(0n);
		expect(maxDepositAmount({ ...first, sqrtPrice: first.sqrtUpper, side: 0, balance: E18, otherBalance: USDC })).toBe(0n);
	});
});

describe('toleranceBounds', () => {
	// sqrt(1e-12) * 2^96 / sqrt(1.001) and * sqrt(1.001), from 80-digit decimals.
	it('moves the price, not its square root, by the tolerance each way', () => {
		const { sqrtDown, sqrtUp } = toleranceBounds(first.sqrtPrice, 10n);
		close(sqrtDown, 79_188_578_118_830_991_959_154n);
		close(sqrtUp, 79_267_766_696_949_822_951_113n);
		// A price 0.1% higher is a square root about 0.05% higher.
		expect(((sqrtUp - first.sqrtPrice) * 1_000_000n) / first.sqrtPrice).toBe(499n);
	});

	it('is the price itself at no tolerance, and never tighter than asked', () => {
		expect(toleranceBounds(first.sqrtPrice, 0n)).toEqual({ sqrtDown: first.sqrtPrice, sqrtUp: first.sqrtPrice });
		const { sqrtDown, sqrtUp } = toleranceBounds(first.sqrtPrice, 10n);
		expect(sqrtUp * sqrtUp * 10_000n).toBeGreaterThanOrEqual(first.sqrtPrice * first.sqrtPrice * 10_010n);
		expect(sqrtDown * sqrtDown * 10_010n).toBeLessThanOrEqual(first.sqrtPrice * first.sqrtPrice * 10_000n);
	});

	it('refuses a price that is not positive and a tolerance outside 0 to 100%', () => {
		expect(() => toleranceBounds(0n, 10n)).toThrow(RangeError);
		expect(() => toleranceBounds(first.sqrtPrice, -1n)).toThrow(RangeError);
		expect(() => toleranceBounds(first.sqrtPrice, 10_001n)).toThrow(RangeError);
	});
});

describe('minimumAmounts', () => {
	// Derived apart from this code with 80-digit decimals, for the liquidity of 1,000 GSUSD at
	// one dollar: token0 at the price 0.1% higher is L * (1/(sqrtP * sqrt(1.001)) - 1/sqrtB) =
	// 814.78 GSUSD, token1 at the price 0.1% lower is L * (sqrtP / sqrt(1.001) - sqrtA) = 850.77 USDC.
	it('gives what the liquidity holds 0.1% of price away, in the middle of the band', () => {
		const floor = minimumAmounts(first.sqrtPrice, first.sqrtLower, first.sqrtUpper, LIQUIDITY_FOR_1000, 10n);
		close(floor.amount0, 814_784_973_788_200_087_070n);
		close(floor.amount1, 850_774_714n);
	});

	// The other order: token0 is USDC and token1 is GSUSD, and the same two figures change places.
	it('gives the same floors with the tokens in the other order', () => {
		const floor = minimumAmounts(second.sqrtPrice, second.sqrtLower, second.sqrtUpper, LIQUIDITY_FOR_1000, 10n);
		close(floor.amount0, 850_774_714n);
		close(floor.amount1, 814_784_973_788_200_087_070n);
	});

	// Five ticks (0.05%) inside the upper edge the raised price is past the edge, where no
	// token0 is left: 0 and 1,760.11 USDC. Five ticks inside the lower edge it is token1 that
	// is gone: 1,760.28 GSUSD and 0.
	it('clamps a floor to zero where the shifted price is past an edge of the band', () => {
		const nearUpper = minimumAmounts(getSqrtRatioAtTick(-276275), first.sqrtLower, first.sqrtUpper, LIQUIDITY_FOR_1000, 10n);
		expect(nearUpper.amount0).toBe(0n);
		close(nearUpper.amount1, 1_760_113_618n);
		const nearLower = minimumAmounts(getSqrtRatioAtTick(-276375), first.sqrtLower, first.sqrtUpper, LIQUIDITY_FOR_1000, 10n);
		close(nearLower.amount0, 1_760_284_975_707_580_077_290n);
		expect(nearLower.amount1).toBe(0n);
	});

	it('clamps the same way in the other order', () => {
		const nearUpper = minimumAmounts(getSqrtRatioAtTick(276375), second.sqrtLower, second.sqrtUpper, LIQUIDITY_FOR_1000, 10n);
		expect(nearUpper.amount0).toBe(0n);
		const nearLower = minimumAmounts(getSqrtRatioAtTick(276275), second.sqrtLower, second.sqrtUpper, LIQUIDITY_FOR_1000, 10n);
		expect(nearLower.amount1).toBe(0n);
		close(nearLower.amount0, 1_760_113_618n);
	});

	it('is what the position holds at no tolerance, and a fixed single token outside its range', () => {
		const held = amountsForLiquidity(first.sqrtPrice, first.sqrtLower, first.sqrtUpper, LIQUIDITY_FOR_1000);
		expect(minimumAmounts(first.sqrtPrice, first.sqrtLower, first.sqrtUpper, LIQUIDITY_FOR_1000, 0n)).toEqual(held);
		const above = first.sqrtUpper + first.sqrtUpper / 100n;
		expect(minimumAmounts(above, first.sqrtLower, first.sqrtUpper, LIQUIDITY_FOR_1000, 10n)).toEqual(
			amountsForLiquidity(above, first.sqrtLower, first.sqrtUpper, LIQUIDITY_FOR_1000)
		);
	});
});

describe('a price move between the quote and the block', () => {
	const deposit = pairedDeposit({ ...first, side: 0, amount: 1_000n * E18 });
	if (!deposit) throw new Error('expected a deposit');
	const floor = minimumAmounts(first.sqrtPrice, first.sqrtLower, first.sqrtUpper, deposit.liquidity, 10n);
	/** The pool's square root price after the PRICE has moved by `bps` hundredths of a percent. */
	const moved = (bps: bigint): bigint => {
		const bounds = toleranceBounds(first.sqrtPrice, bps < 0n ? -bps : bps);
		return bps < 0n ? bounds.sqrtDown : bounds.sqrtUp;
	};
	/**
	 * What NonfungiblePositionManager.mint takes at the moved price: the liquidity both stated
	 * amounts can buy there, and the two amounts the pool charges for it. It then requires
	 * each to be at least its minimum ("Price slippage check").
	 */
	const mintAt = (sqrtPrice: bigint) => {
		const fromToken0 = liquidityForAmount0(sqrtPrice, first.sqrtUpper, deposit.amount0);
		const fromToken1 = liquidityForAmount1(first.sqrtLower, sqrtPrice, deposit.amount1);
		const liquidity = fromToken0 < fromToken1 ? fromToken0 : fromToken1;
		return { amount0: amount0ToAdd(sqrtPrice, first.sqrtUpper, liquidity), amount1: amount1ToAdd(first.sqrtLower, sqrtPrice, liquidity) };
	};
	const accepted = (taken: { amount0: bigint; amount1: bigint }) => taken.amount0 >= floor.amount0 && taken.amount1 >= floor.amount1;

	it('lets a deposit through when the price has moved 0.05%, up or down', () => {
		expect(accepted(mintAt(moved(5n)))).toBe(true);
		expect(accepted(mintAt(moved(-5n)))).toBe(true);
		expect(accepted(mintAt(first.sqrtPrice))).toBe(true);
	});

	it('refuses a deposit when the price has moved 0.2%, up or down', () => {
		expect(accepted(mintAt(moved(20n)))).toBe(false);
		expect(accepted(mintAt(moved(-20n)))).toBe(false);
	});

	it('lets a removal through at 0.05% and refuses it at 0.2%', () => {
		const removeAt = (sqrtPrice: bigint) => amountsForLiquidity(sqrtPrice, first.sqrtLower, first.sqrtUpper, deposit.liquidity);
		expect(accepted(removeAt(moved(5n)))).toBe(true);
		expect(accepted(removeAt(moved(-5n)))).toBe(true);
		expect(accepted(removeAt(moved(20n)))).toBe(false);
		expect(accepted(removeAt(moved(-20n)))).toBe(false);
	});

	// The old rule, 0.5% off each amount, refused even this: the split turns far faster than the price.
	it('would have been refused at 0.05% by a tolerance of 0.5% on the amounts', () => {
		const taken = mintAt(moved(5n));
		expect(taken.amount0 * 1000n).toBeLessThan(deposit.amount0 * 995n);
	});
});
