import { NavLink } from 'react-router-dom';
import { GSUSD_POOL_URL, LIQUIDITY_WIDGET_ENABLED } from '@goldstandard/constants';
import { Card, CardContent, buttonVariants } from '@goldstandard/ui';
import { EARN_COPY } from './content/earn';
import { Reveal } from './components/Reveal';
import { SectionHeader } from './components/marketing/Section';
import { PoolPositionCard } from './components/pool/PoolPositionCard';
import { PoolActionTabs } from './components/pool/PoolActionTabs';
import { LiquiditySection } from './components/liquidity/LiquiditySection';

interface PoolPoint {
  numeral: string;
  title: string;
  detail: string;
}

const HOW_IT_WORKS: PoolPoint[] = [
  {
    numeral: '01',
    title: 'Deposits absorb liquidated debt',
    detail:
      'When a vault is liquidated through the pool, GSUSD from pool deposits is used to cancel the vault debt. No outside capital is needed.',
  },
  {
    numeral: '02',
    title: 'Deposits are drawn down',
    detail:
      'Your deposit shrinks in proportion to your share of the pool each time a liquidation is absorbed. A stability pool deposit is at risk and is not a savings balance.',
  },
  {
    numeral: '03',
    title: 'Seized gold is credited as gains',
    detail:
      'In exchange, the seized gold collateral is distributed to depositors as liquidation collateral gains, which you can claim at any time.',
  },
];

/**
 * The second way to earn: liquidity in the GSUSD pool on Uniswap. In a build without the
 * liquidity widget the position is opened on Uniswap itself, so this section explains it and
 * links out; a build whose chain has no pool says so and shows no button. A build with the
 * widget shows LiquiditySection in its place.
 */
function UniswapLiquidity() {
  const copy = EARN_COPY.liquidity;
  return (
    <section className="mt-12 border-t border-border pt-10">
      <h2 className="font-serif text-2xl font-semibold tracking-tight text-foreground">{copy.title}</h2>
      <p className="mt-2 text-pretty leading-relaxed text-muted-foreground">{copy.lead}</p>
      <Reveal className="mt-5">
        <Card>
          <CardContent className="p-5 sm:p-6">
            <ul className="space-y-3">
              {copy.points.map((point) => (
                <li key={point} className="border-l border-primary/40 pl-3.5 text-pretty text-sm leading-relaxed text-muted-foreground">
                  {point}
                </li>
              ))}
            </ul>
            <div className="mt-6 flex flex-col items-start gap-3 border-t border-border pt-5 sm:flex-row sm:items-center">
              {GSUSD_POOL_URL ? (
                <a href={GSUSD_POOL_URL} target="_blank" rel="noopener noreferrer" className={buttonVariants({ size: 'lg' })}>
                  {copy.cta}
                  <span className="sr-only">, opens in a new tab</span>
                </a>
              ) : (
                <p className="text-sm text-muted-foreground">{copy.noPool}</p>
              )}
              <NavLink to={copy.guide.to} className={buttonVariants({ variant: 'outline', size: 'lg' })}>
                {copy.guide.label}
              </NavLink>
            </div>
          </CardContent>
        </Card>
      </Reveal>
    </section>
  );
}

export default function StabilityPoolPage() {
  return (
    <div className="mx-auto w-full max-w-2xl animate-rise">
      <div className="mb-6">
        <SectionHeader
          title={EARN_COPY.title}
          lead={EARN_COPY.lead}
          as="h1"
          variant="stack"
          align="left"
        />
      </div>

      <div className="mb-5">
        <h2 className="font-serif text-2xl font-semibold tracking-tight text-foreground">{EARN_COPY.stabilityPool.title}</h2>
        <p className="mt-2 text-pretty leading-relaxed text-muted-foreground">{EARN_COPY.stabilityPool.lead}</p>
      </div>

      <Reveal className="mb-6">
        <Card>
          <CardContent className="p-5 sm:p-6">
            <h3 className="label-mono mb-5 text-xs text-primary">
              How the pool works
            </h3>
            <ol className="space-y-4">
              {HOW_IT_WORKS.map((point) => (
                <li key={point.title} className="flex gap-3.5">
                  <span
                    className="shrink-0 font-serif text-lg font-semibold leading-none text-primary"
                    aria-hidden
                  >
                    {point.numeral}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground">
                      {point.title}
                    </p>
                    <p className="mt-0.5 text-pretty text-sm leading-relaxed text-muted-foreground">
                      {point.detail}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
            <p className="mt-5 border-t border-border pt-4 text-pretty text-xs leading-relaxed text-muted-foreground">
              Liquidation collateral gains depend entirely on liquidations
              occurring. The protocol promises no yield and quotes no rate of
              return.
            </p>
          </CardContent>
        </Card>
      </Reveal>

      <Reveal className="mb-6" delay={80}>
        <PoolPositionCard />
      </Reveal>

      <Reveal delay={120}>
        <PoolActionTabs />
      </Reveal>

      {LIQUIDITY_WIDGET_ENABLED ? <LiquiditySection /> : <UniswapLiquidity />}
    </div>
  );
}
