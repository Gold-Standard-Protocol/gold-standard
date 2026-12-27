import { useChainId } from 'wagmi';
import { Card, CardContent } from '@goldstandard/ui';
import { getDexConfig, getStabilityReserveContractConfig, getUsdcRoute, TARGET_CHAIN_ID, type GoldVaultChainId } from '@goldstandard/constants';
import { Reveal } from './components/Reveal';
import { SectionHeader } from './components/marketing/Section';
import { GsusdMarketForm } from './components/swap/GsusdMarketForm';
import { OutsideMarketLink } from './components/swap/OutsideMarketLink';
import { SwapPanel } from './components/swap/SwapPanel';
import { GSUSD_MARKET_COPY, swapPageCopy } from './content/swap';

export default function SwapPage() {
  const chainId = useChainId() as GoldVaultChainId;
  const reserveConfig = getStabilityReserveContractConfig(chainId);
  const dexConfig = getDexConfig(chainId);
  const anyVenue = Boolean(reserveConfig || dexConfig);
  // The words follow the routes this build offers (content/swap.ts).
  const copy = swapPageCopy(Boolean(dexConfig));
  const hasRoute = Boolean(getUsdcRoute(TARGET_CHAIN_ID));
  // Under the gold swap's own heading when there is one, straight under the page title otherwise.
  const HowHeading = hasRoute ? 'h3' : 'h2';

  return (
    <div className="mx-auto w-full max-w-2xl animate-rise">
      <div className="mb-6">
        <SectionHeader
          title={hasRoute ? GSUSD_MARKET_COPY.title : copy.title}
          lead={hasRoute ? [GSUSD_MARKET_COPY.lead, ...(reserveConfig ? [GSUSD_MARKET_COPY.reserveBelow] : [])].join(' ') : copy.lead}
          as="h1"
          variant="stack"
          align="left"
        />
      </div>

      {hasRoute && (
        <>
          <Reveal>
            <Card>
              <CardContent className="p-5 sm:p-6">
                <GsusdMarketForm />
              </CardContent>
            </Card>
          </Reveal>
          <div className="mb-6 mt-12 border-t border-border pt-10">
            <h2 className="font-serif text-2xl font-semibold tracking-tight text-foreground">{copy.title}</h2>
            <p className="mt-2 text-pretty leading-relaxed text-muted-foreground">{copy.lead}</p>
          </div>
        </>
      )}

      <Reveal className="mb-6">
        <Card>
          <CardContent className="p-5 sm:p-6">
            <HowHeading className="label-mono mb-5 text-xs text-primary">
              How swapping works
            </HowHeading>
            <ol className="space-y-4">
              {copy.points.map((point) => (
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
          </CardContent>
        </Card>
      </Reveal>

      {anyVenue ? (
        <Reveal delay={80}>
          <SwapPanel chainId={chainId} />
        </Reveal>
      ) : (
        <Reveal delay={80}>
          <Card>
            <CardContent className="p-5 sm:p-6">
              <p className="text-sm leading-relaxed text-muted-foreground">
                Swaps open with the protocol launch. Market quotes from Uniswap
                v3, the reserve&apos;s live spread and capacity, and your expected
                gold output will appear here once the contracts are deployed.
              </p>
            </CardContent>
          </Card>
        </Reveal>
      )}

      {/* Renders nothing unless the build names an outside market (content/swap.ts). A build that
          swaps on this page has no need to send anyone to Uniswap for it. */}
      {!hasRoute && (
        <div className="mt-6">
          <OutsideMarketLink />
        </div>
      )}
    </div>
  );
}
