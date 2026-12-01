import { cn } from '@goldstandard/ui';
import { Reveal } from '../components/Reveal';
import { Section, SectionHeader } from '../components/marketing/Section';
import { NavLink } from 'react-router-dom';
import { buttonVariants } from '@goldstandard/ui';
import { HERO, HOW_IT_WORKS, steps, type Step } from '../content/site';
import { useBorrowRate } from '../lib/useBorrowRate';

function StepColumn({ step, index, count }: { step: Step; index: number; count: number }) {
  return (
    <article
      className={cn(
        'relative pt-10 sm:pt-0',
        index > 0 && 'border-t border-border sm:border-l sm:border-t-0 sm:pl-10',
        index < count - 1 && 'sm:pr-10'
      )}
    >
      <div className="flex items-baseline gap-4">
        <span className="nums font-serif text-6xl font-semibold leading-none text-primary">{step.number}</span>
        <span aria-hidden className="h-px flex-1 translate-y-[-0.4rem] bg-border" />
      </div>
      <h3 className="mt-7 font-serif text-xl font-semibold tracking-tight text-foreground">{step.title}</h3>
      <p className="mt-3 text-[0.95rem] leading-relaxed text-muted-foreground">{step.detail}</p>
    </article>
  );
}

/** The three steps a borrower takes, numbered because they happen in this order. */
export function HowItWorks() {
  const rate = useBorrowRate();
  const list = steps(rate.text);
  return (
    <Section surface>
      <div className="container">
        <SectionHeader
          variant="broadsheet"
          title={HOW_IT_WORKS.title}
          lead={HOW_IT_WORKS.lead}
        />
        <Reveal className="mt-16 grid gap-0 sm:grid-cols-3">
          {list.map((step, index) => (
            <StepColumn key={step.number} step={step} index={index} count={list.length} />
          ))}
        </Reveal>
        <Reveal className="mt-14">
          <NavLink to={HERO.primaryCta.to} className={cn(buttonVariants({ size: 'lg' }), 'shadow-gold')}>
            {HERO.primaryCta.label}
          </NavLink>
        </Reveal>
      </div>
    </Section>
  );
}
