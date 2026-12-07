import { NavLink } from 'react-router-dom';
import { TARGET_CHAIN_ID, getUsdcRoute } from '@goldstandard/constants';
import { useGoldLoanRates, yearlyInterest, type LoanRateRead } from '@goldstandard/hooks';
import { buttonVariants, cn } from '@goldstandard/ui';
import { Reveal } from '../components/Reveal';
import { Section, SectionHeader } from '../components/marketing/Section';
import { BRAND, HERO, LOAN_COST, formatBorrowRate } from '../content/site';
import { formatUsd } from '../lib/format';
import { useBorrowRate } from '../lib/useBorrowRate';

interface Row {
	lender: string;
	terms: string;
	rate: LoanRateRead;
	/** The protocol's own row: set apart, and the one the eye should land on. */
	own: boolean;
}

/** A rate and the interest it charges, or what stands in for them while a read is out or has failed. */
function figures(rate: LoanRateRead): { rate: string; interest: string; missing: boolean } {
	if (rate.status === 'live') {
		return {
			rate: formatBorrowRate(rate.annualPercent),
			interest: formatUsd(yearlyInterest(LOAN_COST.loan, rate.annualPercent), { minimumFractionDigits: 0, maximumFractionDigits: 0 }),
			missing: false,
		};
	}
	const text = rate.status === 'loading' ? LOAN_COST.loading : LOAN_COST.failed;
	return { rate: text, interest: text, missing: true };
}

/**
 * What a year of the same loan costs here and at the other lenders against tokenised gold,
 * every rate read from the chain as the page loads. It exists only in a build for Ethereum
 * mainnet, where those lenders are; the protocol's own row shows the rate its contracts
 * answer and never the typed launch figure.
 */
export function LoanCost() {
	const others = useGoldLoanRates();
	const own = useBorrowRate();
	if (!others.available) return null;

	const ownRate: LoanRateRead =
		own.livePercent !== undefined ? { status: 'live', annualPercent: own.livePercent } : own.isError ? { status: 'error' } : { status: 'loading' };
	const rows: Row[] = [
		{ lender: BRAND.name, terms: LOAN_COST.terms('PAXG', BRAND.token), rate: ownRate, own: true },
		...others.rates.map((entry) => ({
			lender: entry.lender === 'Aave' ? 'Aave v3' : entry.lender,
			terms: LOAN_COST.terms(entry.collateral, entry.lends),
			rate: entry.rate,
			own: false,
		})),
	];
	const route = getUsdcRoute(TARGET_CHAIN_ID);
	const cta = route ? LOAN_COST.usdcCta : HERO.primaryCta;

	return (
		<Section>
			<div className="container">
				<SectionHeader variant="broadsheet" title={LOAN_COST.title} lead={LOAN_COST.lead} />
				<Reveal className="mt-12">
					<table className="w-full border-collapse text-left" data-testid="loan-cost">
						<thead>
							<tr className="border-b border-border">
								<th scope="col" className="label-mono py-3 pr-4 text-xs font-normal text-muted-foreground">
									{LOAN_COST.columns.lender}
								</th>
								<th scope="col" className="label-mono py-3 pr-4 text-right text-xs font-normal text-muted-foreground">
									{LOAN_COST.columns.rate}
								</th>
								<th scope="col" className="label-mono py-3 text-right text-xs font-normal text-muted-foreground">
									{LOAN_COST.columns.interest}
								</th>
							</tr>
						</thead>
						<tbody>
							{rows.map((row) => {
								const shown = figures(row.rate);
								const figure = cn(
									'py-5 text-right align-baseline',
									shown.missing ? 'text-sm text-muted-foreground' : 'nums font-serif text-2xl font-semibold sm:text-3xl',
									!shown.missing && (row.own ? 'text-primary' : 'text-foreground')
								);
								return (
									<tr key={`${row.lender} ${row.terms}`} className="border-b border-border" data-own={row.own || undefined}>
										<th scope="row" className="py-5 pr-4 align-baseline font-normal">
											<span className={cn('block whitespace-nowrap font-serif text-lg tracking-tight text-foreground sm:text-xl', row.own && 'font-semibold')}>
												{row.lender}
											</span>
											<span className="mt-1 block text-sm text-muted-foreground">{row.terms}</span>
										</th>
										<td className={cn(figure, 'pr-4')}>{shown.rate}</td>
										<td className={figure}>{shown.interest}</td>
									</tr>
								);
							})}
						</tbody>
					</table>
					<p className="mt-6 max-w-3xl text-pretty text-sm leading-relaxed text-muted-foreground">{LOAN_COST.note}
						{route?.saleFeeRecipient && ` ${LOAN_COST.usdcFeeNote}`}
					</p>
					<NavLink to={cta.to} className={cn(buttonVariants({ variant: 'outline', size: 'lg' }), 'mt-8')}>
						{cta.label}
					</NavLink>
				</Reveal>
			</div>
		</Section>
	);
}
