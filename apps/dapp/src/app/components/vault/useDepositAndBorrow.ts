import { useMemo } from 'react';
import { parseUnits, type Address } from 'viem';
import {
	collateralForMint,
	depositAndMintCalls,
	useAllGoldTokens,
	useCollateralParams,
	useMintCapacity,
	useOraclePrice,
	useOriginationFee,
	useTokenAllowance,
	useTokenBalance,
	useVaultContext,
	useVaultMinDebt,
	useVaultSimulation,
	type PlannedCall,
	type SimulationResult,
} from '@goldstandard/hooks';
import { getGoldVaultContractConfig, type GoldVaultChainId } from '@goldstandard/constants';
import { Token } from '@goldstandard/models';
import { canonicalAmount, checkAmount, originationFeeSplit, type AmountCheck, type MintFeeSplit } from '@goldstandard/utils';
import { formatTokenAmount } from '../../lib/format';
import { riskRatios, type RiskRatios } from '../../lib/riskDefaults';
import { describeRevertReason } from '../../lib/txError';
import { amountReason } from './vaultAmountReason';
import { borrowLimitReason } from './depositAndBorrowWording';
import { MINT_DECIMALS } from './useVaultAmount';

const NO_CALLS: readonly PlannedCall[] = [];
const WAD = 10n ** 18n;
/** The vault keeps ratios in parts per million; the collateral reads give them as a percentage. */
const RATIO_PER_PERCENT = 10_000;

/** One typed amount of the combined form, read once for the field, the preview and the plan. */
export interface TypedAmount {
	/** The amount in the unit the contract takes (collateral units, GSUSD wei), or undefined while unusable. */
	value: bigint | undefined;
	/** The exact decimal text of `value`, or an empty string while unusable. */
	canonical: string;
	/** The line under the field, once something unusable has been typed. */
	reason: string | undefined;
}

export interface DepositAndBorrow {
	chainId: GoldVaultChainId | undefined;
	/** The collateral picked for the deposit; undefined until one is chosen. */
	token: Token | undefined;
	symbol: string;
	/** True with a wallet connected: a balance that is then undefined is still being read. */
	connected: boolean;
	/** The wallet's balance of the collateral in its own units, once read. */
	balance: bigint | undefined;
	/** What the typed deposit is worth in dollars at the price loans are valued at. */
	depositUsd: number | undefined;
	/** The least of the collateral that carries the smallest loan; undefined until known, and for a vault that owes already. */
	leastDeposit: bigint | undefined;
	deposit: TypedAmount;
	borrow: TypedAmount;
	/** What the vault owes now, fees included: nothing for a first loan. */
	currentDebt: bigint;
	/** The position after both steps, from the maths the mint form previews with. */
	simulation: SimulationResult | undefined;
	ratios: RiskRatios;
	/** The most whole GSUSD this deposit can borrow now, less the margin Max leaves; undefined until known. */
	borrowMax: bigint | undefined;
	minDebtLabel: string;
	/** The origination fee and what reaches the wallet; undefined until the fee is read. */
	mintFee: MintFeeSplit | undefined;
	/** Why the plan cannot be offered although both amounts are usable; undefined when it can. */
	problem: string | undefined;
	/** The plan: approve when the allowance is short, deposit, mint. Empty while it cannot be built. */
	calls: readonly PlannedCall[];
}

const raw = (amount: { quotient: { toString(): string } } | undefined): bigint | undefined =>
	amount ? BigInt(amount.quotient.toString()) : undefined;

const typed = (text: string, check: AmountCheck, decimals: number | undefined, reason: string | undefined): TypedAmount => ({
	value: check.value,
	canonical: check.value !== undefined && decimals !== undefined ? canonicalAmount(check.value, decimals) : '',
	reason: text === '' ? undefined : reason,
});

/**
 * Everything the combined deposit and borrow form shows and sends, from the two typed
 * amounts. Every rule is the separate forms' own: the amount checks and their wording, the
 * vault simulation (minimum debt, minimum ratio), the mint capacity (ratio with its margin,
 * debt ceiling, per-block cap), the oracle's borrowing quote for the chosen token. The chain
 * gives its own verdict on the whole plan before the wallet is asked (usePlanCheck), which
 * is where a pause is caught.
 */
export function useDepositAndBorrow(depositTyped: string, borrowTyped: string): DepositAndBorrow {
	const { state, position, fees, goldPrice, chainId, userAddress, depositDecimals } = useVaultContext();
	const { data: goldTokens } = useAllGoldTokens(chainId as GoldVaultChainId);
	const token = useMemo(
		() =>
			Object.values(goldTokens ?? {}).find(
				(candidate): candidate is Token => candidate !== undefined && candidate.address.toLowerCase() === state.selectedToken?.toLowerCase()
			),
		[goldTokens, state.selectedToken]
	);
	const symbol = token?.symbol ?? 'gold';
	const vault = getGoldVaultContractConfig(chainId)?.address;

	const { data: balanceAmount } = useTokenBalance(token);
	const balance = raw(balanceAmount);
	const allowanceRead = useTokenAllowance({
		chainId: chainId as GoldVaultChainId,
		token,
		owner: userAddress,
		spender: vault,
	});
	const allowance = raw(allowanceRead.data);

	// The deposit is checked against the wallet, in the token's own decimals; the GSUSD is
	// whole dollars, as on the mint tab.
	const depositCheck: AmountCheck =
		depositDecimals === undefined ? { value: undefined, problem: 'empty' } : checkAmount(depositTyped, depositDecimals, balance);
	const borrowCheck = checkAmount(borrowTyped, MINT_DECIMALS);
	const deposit = typed(
		depositTyped,
		depositCheck,
		depositDecimals,
		amountReason(depositTyped, depositCheck, { symbol, over: 'More than your balance' })
	);
	const borrowWei = borrowCheck.value !== undefined ? parseUnits(canonicalAmount(borrowCheck.value, MINT_DECIMALS), 18) : undefined;

	// The vault as it stands: empty for a first loan, but nothing here assumes so.
	const heldCollateral = position.position?.collateralAmount ?? 0n;
	const principalDebt = position.position?.debtAmount ?? 0n;
	const currentDebt = fees.currentDebt ?? principalDebt;
	const collateralAfter = deposit.value !== undefined ? heldCollateral + deposit.value : undefined;

	// Borrowing is valued at the oracle's borrowing price of the chosen token, as the vault
	// values it; the context's price is the market's until the vault holds a collateral.
	const oracle = useOraclePrice(chainId, state.selectedToken, 'borrow');
	const price = oracle.price8 !== undefined ? Number(oracle.price8) / 1e8 : goldPrice;
	const params = useCollateralParams(chainId, state.selectedToken);
	const ratios = riskRatios(params);
	const minDebt = useVaultMinDebt(chainId);
	const minDebtLabel = `${formatTokenAmount(minDebt, 18, 0)} GSUSD`;

	// The mint form's preview, run on the collateral the deposit leaves behind.
	const simulation = useVaultSimulation(
		collateralAfter !== undefined && borrowWei !== undefined && price !== undefined && depositDecimals !== undefined
			? {
					action: 'mint',
					amount: canonicalAmount(borrowWei, 18),
					currentCollateralAmount: collateralAfter,
					collateralDecimals: depositDecimals,
					currentDebt,
					principalDebt,
					collateralPrice: price,
					minDebt,
					...ratios,
				}
			: undefined
	);

	const capacity = useMintCapacity(
		chainId,
		state.selectedToken,
		collateralAfter,
		currentDebt,
		oracle.price8,
		depositDecimals,
		principalDebt
	);
	// Whole dollars, rounded down, and the margin Max leaves under the ratio: a mint sized to
	// the last decimal can pass now and be refused in its block, after the deposit has landed.
	const borrowMax = capacity.recommended !== undefined ? capacity.recommended / WAD : undefined;
	const overLimit =
		borrowWei !== undefined && borrowMax !== undefined && borrowWei > borrowMax * WAD
			? borrowLimitReason(borrowMax, capacity.limitedBy, minDebtLabel)
			: undefined;
	const borrow = typed(
		borrowTyped,
		borrowCheck,
		MINT_DECIMALS,
		amountReason(borrowTyped, borrowCheck, { symbol: 'GSUSD', wholeOnly: true }) ?? overLimit
	);

	const leastDeposit =
		oracle.price8 !== undefined && depositDecimals !== undefined && currentDebt === 0n && params.minRatioPercent !== undefined
			? collateralForMint({
					mint: minDebt,
					minRatio: BigInt(Math.round(params.minRatioPercent * RATIO_PER_PERCENT)),
					collateralPrice: oracle.price8,
					collateralDecimals: depositDecimals,
				})
			: undefined;

	const originationFee = useOriginationFee(chainId);
	const mintFee =
		borrowWei !== undefined && originationFee.bps !== undefined
			? originationFeeSplit(borrowWei, originationFee.bps, originationFee.exempt === true)
			: undefined;

	const bothTyped = deposit.value !== undefined && borrowWei !== undefined;
	const problem = !bothTyped
		? undefined
		: oracle.refusal
			? describeRevertReason(oracle.refusal, { action: 'mint', tokenSymbol: symbol })
			: price === undefined
				? `The price of ${symbol} could not be read, so the position this would open cannot be shown. Check your connection; it is read again every few seconds.`
				: allowanceRead.isError && userAddress
					? `What the vault may already move of your ${symbol} could not be read. Check your connection; it is read again shortly.`
					: undefined;

	const ready =
		!problem && !overLimit && simulation?.isValid === true && mintFee !== undefined && allowance !== undefined && !!vault && !!token && !!userAddress;
	const depositValue = deposit.value;
	const tokenAddress = token?.address as Address | undefined;
	const calls = useMemo(() => {
		if (!ready || !vault || !tokenAddress || depositValue === undefined || borrowWei === undefined || allowance === undefined) return NO_CALLS;
		return depositAndMintCalls({ vault, collateralToken: tokenAddress, deposit: depositValue, mint: borrowWei, allowance });
	}, [ready, vault, tokenAddress, depositValue, borrowWei, allowance]);

	return {
		chainId,
		token,
		symbol,
		connected: !!userAddress,
		balance,
		// Only at the price the vault values it at: another price beside the amount would mislead.
		depositUsd: deposit.canonical !== '' && oracle.price8 !== undefined ? (Number(deposit.canonical) * Number(oracle.price8)) / 1e8 : undefined,
		leastDeposit,
		deposit,
		borrow: { ...borrow, value: borrowWei },
		currentDebt,
		simulation,
		ratios,
		borrowMax,
		minDebtLabel,
		mintFee,
		problem,
		calls,
	};
}
