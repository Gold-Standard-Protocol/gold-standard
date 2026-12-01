import { NavLink } from 'react-router-dom';
import { buttonVariants } from '@goldstandard/ui';
import { Reveal } from '../components/Reveal';
import { Section, SectionHeader } from '../components/marketing/Section';
import { PEG, type PegLine } from '../content/site';

function Line({ line }: { line: PegLine }) {
  return (
    <li className="border-t border-border pt-6">
      <h3 className="font-serif text-xl font-semibold tracking-tight text-foreground">{line.title}</h3>
      <p className="mt-3 text-[0.95rem] leading-relaxed text-muted-foreground">{line.detail}</p>
    </li>
  );
}

/** The three forces that hold the GSUSD peg, one line each, with the full design a link away. */
export function PegMechanisms() {
  return (
    <Section>
      <div className="container">
        <SectionHeader title={PEG.title} />
        <Reveal className="mt-12">
          <ul className="grid gap-x-10 gap-y-8 sm:grid-cols-3">
            {PEG.lines.map((line) => (
              <Line key={line.title} line={line} />
            ))}
          </ul>
          <NavLink to={PEG.cta.to} className={`${buttonVariants({ variant: 'outline', size: 'lg' })} mt-12`}>
            {PEG.cta.label}
          </NavLink>
        </Reveal>
      </div>
    </Section>
  );
}
