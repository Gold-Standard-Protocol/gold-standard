import { NavLink } from 'react-router-dom';
import { buttonVariants } from '@goldstandard/ui';
import { Reveal } from '../components/Reveal';
import { Section } from '../components/marketing/Section';
import { AGENTS } from '../content/site';

/**
 * The agent story in one sentence and two plain links. No icons and no new accent: the
 * claim is that the protocol needs no interface, so the section does not dress one up.
 */
export function ForAgents() {
  return (
    <Section surface className="py-12 sm:py-16">
      <div className="container">
        <Reveal className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl">
            <h2 className="font-serif text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">{AGENTS.title}</h2>
            <p className="mt-3 text-pretty leading-relaxed text-muted-foreground">{AGENTS.lead}</p>
          </div>
          <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center">
            <NavLink to={AGENTS.cta.to} className={buttonVariants({ variant: 'outline', size: 'lg' })}>
              {AGENTS.cta.label}
            </NavLink>
            <a
              className="label-mono inline-flex min-h-11 items-center text-xs text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground"
              href={AGENTS.manifest.href}
            >
              {AGENTS.manifest.label}
            </a>
          </div>
        </Reveal>
      </div>
    </Section>
  );
}
