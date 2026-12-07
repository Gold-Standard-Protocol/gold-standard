import { Hero } from './Hero';
import { TrustBar } from './TrustBar';
import { ReservesTeaser } from './ReservesTeaser';
import { HowItWorks } from './HowItWorks';
import { PegMechanisms } from './PegMechanisms';
import { CollateralStrip } from './CollateralStrip';
import { Faq } from './Faq';
import { FinalCta } from './FinalCta';
import { PoolBand } from './PoolBand';
import { LoanCost } from './LoanCost';

/**
 * The marketing landing page. The offer, its price and its proof come first: the hero, the
 * selling points, the three steps of a loan, what the same loan costs at other lenders
 * (a mainnet build only) and the live backing. The ask to add liquidity
 * follows, then what the gold is and how the peg holds. Every figure is live or
 * labelled Pre-launch. The hero paints immediately; each later section reveals once
 * on scroll.
 */
export default function LandingPage() {
  return (
    <div>
      <Hero />
      <TrustBar />
      <HowItWorks />
      <LoanCost />
      <ReservesTeaser />
      <PoolBand />
      <CollateralStrip />
      <PegMechanisms />
      <Faq />
      <FinalCta />
    </div>
  );
}
