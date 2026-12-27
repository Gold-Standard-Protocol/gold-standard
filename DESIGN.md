# DESIGN
status: approved

## Identity and audience
Gold Standard Protocol issues GSUSD, the Gold Standard Dollar, a dollar over-collateralised by tokenised gold. The audience is gold
holders and crypto-native borrowers who read a balance sheet before they trust a logo. The
look is a private mint's paperwork: warm paper, engraved detail, serif display type, one
gold accent. It must read as careful and verifiable, never as a trading terminal or a
growth-stage SaaS page.

## Personality and mood
Calm, exact, slightly formal. Numbers are the hero on app screens; typography is the hero
on the landing. Nothing pulses, floats or glows for attention. The page should hold up
printed.

## Palette (hex and role)
- Paper `#fcfaf8` (background) and white `#ffffff` (card): the two grounds.
- Ink `#23201a` (foreground) with muted ink `#736e64` for secondary text (4.87:1 on paper).
- Antique gold `#87651d` (primary): the single accent. Button text on it is 5.16:1.
- Control boundary `hsl(40 10% 54%)` (input): 3:1 against white and paper, for inputs and
  tooltip triggers only. Cards keep the soft hairline `#e8e5de`, which is decorative.
- Status: success `#29704f`, warning `#915812` (5.2:1 on its soft fill), danger `#c72929`,
  each with a soft fill. Status is always paired with text, never colour alone.

## Typography (faces, roles, reason)
- Fraunces (variable, optical sizing) for display and headings: an old-style serif with
  ink traps that reads as struck type, not as a tech brand.
- Hanken Grotesk for body and interface text: neutral, open and legible at 14 to 16px.
- IBM Plex Mono for figures and short labels only (`label-mono`), at 12px minimum, with
  tabular and slashed-zero figures so columns of numbers align. Not for body text.
All three are self-hosted (`apps/dapp/public/fonts`), latin and latin-ext subsets, OFL.

## Touch targets
Every control is at least 44 by 44px on every width: `min-h-11` on links, tabs, pills and
inputs, and the `tap-target` utility (a 44px pseudo-element hit area) on inline text controls
such as the Max links, where the visual must stay small. Tooltip triggers stay 16px visually
with the same hit area.

## Shape and elevation (radius scale, shadow use)
Radius scale from `--radius: 0.625rem`: sm, md, lg, xl, 2xl by role (inputs md, cards xl,
the hero stat panel 2xl). Pills only for round things: avatars, status dots. Shadows mark
real elevation only: `shadow-card` on the proof panel and hero stats, `shadow-lift` on
dialogs and the open tooltip, `shadow-gold` on the one primary call to action. Everything
else sits flat on a hairline.

## Motion
MOTION 2. One hero entrance on load (lines rise, the gold line inks its optical size once,
one sheen pass), then rest. Each later section fades and rises once when it first enters
the viewport, driven by an IntersectionObserver so content is never gated on a scroll
timeline. The live price tape is the one continuous movement; it pauses on hover and
focus. No per-item staggers, no card lift, no magnetic buttons, no parallax, no progress
rule. `prefers-reduced-motion` disables all of it; the settled state is the default.

## Voice
British or American English (never convert one to the other), no contractions outside headlines (see Recorded overrides), no Oxford comma, no dashes of any kind. Specific and
unhurried: name the mechanism, the number and the source. Never a claim the contracts do
not make (see the accuracy rule at the top of `apps/dapp/src/app/content/site.ts`). Calls to
action name the action ("Borrow now", "See the gold", "Add liquidity"). An empty or failed value says
why ("Price feed unavailable, retrying"), never a dash.

## Dials: ENERGY 2 / RHYTHM 2 / MOTION 2

## Recorded overrides
- Warm paper ground with a high-contrast serif display face: kept. It is the mint identity,
  recorded here so it is a decision and not the default.
- One headline phrase set in gold: kept, hero only, as the identity motif together with the
  gold hairline rules, the guilloche watermark, paper grain and corner registration ticks.
  The headline is the brand line, "The dollar, back on the gold standard.", with its second
  line in gold; it also closes the footer. The offer, "Don’t sell your gold. Borrow against
  it.", sits above the headline as a small tracked line in antique gold; it is not a repeat
  of the heading. (For part of 2026-12-01 the two were the other way round.)
- Tracked uppercase monospace labels: kept for figures and short data labels at 12px and
  above; removed as eyebrows that repeat a heading.
- Light theme only, `color-scheme: light`: the product is paperwork, and a dark theme would
  need its own engraved palette. Revisit if users ask.
- Contractions in headlines (2026-12-01): "Don't sell your gold." is kept because the
  landing page speaks in plain words to a first-time borrower. Headings only; body copy
  keeps the rule.
- Section headings say what the section is (2026-12-03): "How borrowing works", "Live figures
  from the contracts", "The GSUSD pool on Uniswap", "Collateral accepted", and the four
  selling points are titled with the fact itself ("130% minimum collateral"). They replaced
  slogan headings ("Three steps. That's it.", "Don't trust us. Check it yourself.", "Back the
  pool.", "Only gold."). A phrase is said once on the page, not repeated section after
  section.
- One ink band on the landing page (2026-12-01): the pool section is set on ink
  `#23201a` with paper text, so the ask to add liquidity reads as separate from the loan. It
  is the only dark surface and it is not a dark theme. On it, tracked labels use gold-300
  `#dad16a` and secondary text is paper at 80%.
- Landing order (2026-12-01, cost comparison added 2026-12-07): hero, selling points, three
  steps, what the same loan costs elsewhere (a mainnet build only: a three column table of
  rates read from Aave and Morpho beside the protocol's own, the protocol's figures in gold),
  live backing, the pool band,
  the gold, how the peg holds (three lines and a link), questions, closing. The line for
  software and agents left the landing page on 2026-12-03; the docs and the footer link
  carry it. The offer, its price and its proof come before the first scroll ends.
- Plain words on the landing page (2026-12-01): "get dollars" for mint, "your gold" for
  collateral, "Borrow" and "Earn" in the menu. The hero still names GSUSD, and the app pages
  and the docs keep the exact terms.
- The empty-value glyph is "n/a", not a dash.
- Section folio numerals ("01", "02") were removed on 2026-10-18; the step numbers inside
  "How borrowing works" stay because those are a sequence.
- The About page (2026-12-07): a signed note set in the serif face behind a gold rule, with a role and
  no name under it, then a plain list of where to check what it says. The note is the one place the
  site speaks in the first person. It names where a return comes from and never promises one.
- The vault page leads with what its reader came for (2026-12-27): a holder sees the position,
  then the form; a visitor with no vault sees the form, then how it works. The empty state is a
  short card under the form and is shown only to a connected wallet.
- A choice between two ways to use a form is a radio pair built like the tab strip
  (`components/ChoiceOfTwo.tsx`), the only control of its kind. A list of one is never a choice:
  with a single collateral the form names it and offers no picker.
- Under the footer links (2026-12-12) one quiet row gives the GSUSD token address in full and the
  contact address, so neither has to be looked for. The About page repeats both.
