import { NavLink } from 'react-router-dom';
import { GSUSD_POOL_URL } from '@goldstandard/constants';
import { buttonVariants, cn } from '@goldstandard/ui';
import { Reveal } from '../components/Reveal';
import { POOL_BAND } from '../content/site';
import { LEDGER_ENABLED } from '../ledger/ledgerFlag';

/** An outlined button on the ink ground: the page's outline variant is drawn for paper. */
const OUTLINE_ON_INK =
  'inline-flex h-12 min-h-11 items-center justify-center rounded-lg border border-background/45 px-6 text-[0.95rem] font-medium text-background transition-colors hover:bg-background/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-300 focus-visible:ring-offset-2 focus-visible:ring-offset-foreground';

/**
 * The ask to add liquidity, on the page's one ink band so it reads as a separate request
 * from the loan. The button leaves for the pool's own page on Uniswap; a build whose chain
 * has no pool says where the pool is and shows no button. The ledger link exists only in a
 * build that has the ledger page.
 */
export function PoolBand() {
  return (
    <section className="relative bg-foreground py-16 text-background sm:py-24">
      <div className="container">
        <Reveal className="grid gap-10 lg:grid-cols-12 lg:items-end">
          <div className="lg:col-span-7">
            <p className="mb-5 text-[0.8rem] font-semibold uppercase tracking-[0.2em] text-gold-300">{POOL_BAND.eyebrow}</p>
            <h2
              className="text-balance font-serif font-semibold leading-[1.06] tracking-[-0.01em]"
              style={{ fontSize: 'var(--step-title)' }}
            >
              {POOL_BAND.title}
            </h2>
            <p className="mt-5 max-w-xl text-pretty text-[1.05rem] leading-relaxed text-background/80">{POOL_BAND.detail}</p>
            {LEDGER_ENABLED && <p className="mt-3 max-w-xl text-pretty leading-relaxed text-background/80">{POOL_BAND.ledgerLine}</p>}
          </div>
          <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center lg:col-span-5 lg:justify-end">
            {GSUSD_POOL_URL ? (
              <a
                href={GSUSD_POOL_URL}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(
                  buttonVariants({ size: 'lg' }),
                  'ring-1 ring-inset ring-gold-300/50 focus-visible:ring-2 focus-visible:ring-gold-300 focus-visible:ring-offset-2 focus-visible:ring-offset-foreground'
                )}
              >
                {POOL_BAND.primaryCta}
                <span className="sr-only"> on Uniswap, opens in a new tab</span>
              </a>
            ) : (
              <p className="text-background/80">{POOL_BAND.noPool}</p>
            )}
            {LEDGER_ENABLED && (
              <NavLink to={POOL_BAND.ledgerCta.to} className={OUTLINE_ON_INK}>
                {POOL_BAND.ledgerCta.label}
              </NavLink>
            )}
          </div>
        </Reveal>
      </div>
    </section>
  );
}
