/**
 * Single source of marketing and product copy for Gold Standard.
 *
 * Brand: Gold Standard. Gold Standard Protocol runs the contracts. Token: GSUSD, "Gold Standard Dollar",
 * always framed as gold-backed so it is never misread as merely "high-quality
 * USD". House style: British or American spelling, never converted from one to the
 * other, confident and precise, no invented metrics.
 *
 * ACCURACY RULE, and it binds harder than the brand rule. Every claim here is a
 * property of the protocol design (docs/SPECIFICATION.md, docs/THREAT_MODEL.md,
 * docs/PEG_ARCHITECTURE.md) or a live on-chain figure. Four claims are therefore
 * never made:
 *   1. "backed one for one" - GSUSD is OVER-collateralised, 130% to mint. One
 *      for one is the one ratio the protocol never targets.
 *   2. "backed by physical gold" without qualification - the collateral is PAXG
 *      (XAUT once governance activates it), which are issuer claims on allocated gold. Paxos and Tether sit
 *      between a holder and the metal, and that counterparty risk is documented.
 *   3. "always convertible" / "the exit is always open" - the Stability Swap is
 *      a real right, but it is priced at a utilisation spread, draws only on
 *      protocol-owned reserve gold and is pausable per asset.
 *   4. a floor deeper than the reserve - the floor holds exactly to the depth of
 *      the Stability Reserve. When the reserve is empty the swap refuses and
 *      there is no floor until it is refilled. Never imply a deeper one.
 * Overstating any of these would contradict the protocol's own risk pages.
 */

import {
  GOLD_VAULT_ADDRESSES,
  TARGET_CHAIN_ID,
  explorerAddressUrl,
} from '@goldstandard/constants';
import { ChainId } from '@goldstandard/models';

export const BRAND = {
  name: 'Gold Standard',
  protocol: 'Gold Standard Protocol',
  token: 'GSUSD',
  tokenName: 'Gold Standard Dollar',
  domain: 'goldstandard.finance',
  tagline: 'The dollar, back on the gold standard.',
  description:
    'Gold Standard lets you lock tokenised gold and mint GSUSD, the Gold Standard Dollar. It is a stablecoin over-collateralised by tokenised gold and convertible to protocol-owned gold through the Stability Reserve.',
  /** One-line origin note, used in the hero and the docs introduction. */
  origin:
    'Under the gold standard a currency was backed by gold and could be exchanged for it. The United States ended the last of that link in 1971. GSUSD puts the dollar back on gold: each token is minted against more tokenised gold than it is worth, and the collateral sits on-chain for anyone to inspect.',
} as const;

export interface NavLink {
  to: string;
  label: string;
  end?: boolean;
}

export const PRIMARY_NAV: NavLink[] = [
  { to: '/', label: 'Home', end: true },
  { to: '/vault', label: 'Borrow' },
  { to: '/pool', label: 'Earn' },
  { to: '/swap', label: 'Swap' },
  { to: '/transparency', label: 'Reserves' },
  { to: '/docs', label: 'Docs' },
];

const POINTS_NAV_LINK: NavLink = { to: '/points', label: 'Points' };

/**
 * The primary navigation of a build. With the points page off it is PRIMARY_NAV itself,
 * unchanged; with it on, Points follows Swap.
 */
export function primaryNav(pointsEnabled: boolean): readonly NavLink[] {
  if (!pointsEnabled) return PRIMARY_NAV;
  const after = PRIMARY_NAV.findIndex((link) => link.to === '/swap') + 1;
  return [...PRIMARY_NAV.slice(0, after), POINTS_NAV_LINK, ...PRIMARY_NAV.slice(after)];
}

/**
 * The annual borrowing rate at launch, in percent. Sentences that quote the rate take the
 * figure read from the chain and fall back to this one only until the chain has answered.
 * The page title and description in index.html carry it as typed text; docs/MAINNET.md
 * says when those are updated.
 */
export const LAUNCH_BORROW_RATE_PERCENT = 2;

/** A rate as the copy writes it: "2%", "2.5%". */
export function formatBorrowRate(percent: number): string {
  return `${Number(percent.toFixed(2))}%`;
}

export const HERO = {
  /**
   * The offer, set small above the headline. It is not a repeat of the headline. Each
   * sentence stays whole: on a phone the line breaks between them.
   */
  eyebrow: ['Don’t sell your gold.', 'Borrow against it.'],
  /** The brand line. The second line is the one set in gold. */
  titleLines: ['The dollar,', 'back on the gold standard.'],
  subtitle: (rate: string): string =>
    `Lock your gold and borrow GSUSD, the Gold Standard Dollar, at ${rate} a year. Pay back whenever you like and your gold is yours again. Every GSUSD is created against more tokenised gold than it is worth, on-chain for anyone to check.`,
  primaryCta: { label: 'Borrow now', to: '/vault' },
  secondaryCta: { label: 'See the gold', to: '/transparency' },
  stats: { goldPrice: 'Gold price', borrowRate: 'Borrow rate', backing: 'Gold backing' },
} as const;

/** The fixed lines of the price tape. The prices and ratios beside them are read live. */
export const TICKER = {
  pegTarget: 'Peg target $1.00',
  goldPerDollar: (dollars: string): string => `${dollars} of gold behind every dollar created`,
  liquidation: (percent: number): string => `Liquidation ${percent}%`,
  borrowRate: (rate: string): string => `Borrow at ${rate} a year`,
  custody: 'Only you can withdraw your gold',
  noFee: 'No protocol fee to deposit, withdraw or pay back',
} as const;

export interface TrustSignal {
  title: string;
  detail: string;
}

export const TRUST_SIGNALS: TrustSignal[] = [
  {
    title: '130% minimum collateral',
    detail: 'Every GSUSD is created against at least $1.30 of gold.',
  },
  {
    title: 'Non-custodial',
    detail: 'Your gold sits in smart contracts, never with us.',
  },
  {
    title: 'Public on-chain records',
    detail: 'Every vault and the gold in it can be inspected on Ethereum at any time.',
  },
  {
    title: '48 hour delay on changes',
    detail: 'Every parameter change waits 48 hours in public.',
  },
];

export interface Step {
  number: string;
  title: string;
  detail: string;
}

/** The three steps of a loan, quoting the borrowing rate it is given. */
export function steps(rate: string): Step[] {
  return [
    {
      number: '1',
      title: 'Lock your gold',
      detail: 'Put PAXG in your own vault. Each PAXG is a claim on one troy ounce of real gold, held by Paxos.',
    },
    {
      number: '2',
      title: 'Get dollars',
      detail: `Borrow GSUSD against your gold at ${rate} a year. Spend it, save it or put it to work.`,
    },
    {
      number: '3',
      title: 'Pay back, get your gold back',
      detail: 'There is no fixed term and no protocol fee to repay or withdraw.',
    },
  ];
}

export const HOW_IT_WORKS = {
  title: 'How borrowing works',
  lead: 'Your gold stays yours the whole way through.',
} as const;

/**
 * The cost comparison. Every rate beside this copy is read from the lender's own contracts
 * when the page loads: nothing here names a figure for another lender. The note says what the
 * comparison does not make equal, so the table is never read as like for like where it is not.
 */
export const LOAN_COST = {
  title: 'What the same loan costs elsewhere',
  /** The loan the table prices, in dollars. */
  loan: 10_000,
  lead: 'A year of interest on $10,000 borrowed against tokenised gold, at the rate each lender charges today.',
  columns: { lender: 'Lender', rate: 'Rate a year', interest: 'Interest on $10,000' },
  terms: (collateral: string, lends: string): string => `Lock ${collateral}, borrow ${lends}`,
  loading: 'Loading',
  failed: 'Read failed, retrying',
  note: 'Aave and Morpho rates move with demand and are read from their contracts as this page loads. They lend USDC, USDT or PYUSD directly. Gold Standard lends GSUSD, which trades against USDC on Uniswap, and takes 0.05% once when you borrow. Its rate is set by governance and any change waits 48 hours in public.',
  /** Added to the note in a build whose sale of the borrowed GSUSD pays the protocol a share. */
  usdcFeeNote: 'A loan taken as USDC sells the GSUSD on Uniswap, and the protocol takes 0.05% of that sale.',
  /** The button of a build that can hand the loan over as USDC, and of one that cannot. */
  usdcCta: { label: 'Borrow and receive USDC', to: '/vault?receive=usdc' },
} as const;

/** The live backing panel. Every figure beside this copy is read from the chain. */
export const CHECK_IT = {
  title: 'Live figures from the contracts',
  lead: 'This page reads them from Ethereum each time it loads. The Reserves page lists every contract address.',
  goldLocked: 'Gold locked',
  dollarsCreated: 'Dollars created',
  goldPerDollar: 'Gold behind every dollar',
  link: 'Open the Reserves page',
} as const;

/**
 * The one dark band on the page: the ask to add liquidity. The points line names a source
 * of points and nothing else (docs/TOKEN_POLICY.md section 2): it never says or suggests that
 * points lead to anything. Its rate is not written here: the band reads it from the API and
 * shows no line until the API has answered.
 */
export const POOL_BAND = {
  eyebrow: 'Early days',
  title: 'The GSUSD pool on Uniswap',
  detail:
    'GSUSD trades against USDC on Uniswap. Add both to the pool and earn its trading fees. The deeper the pool, the closer everyone gets in and out to $1.',
  /** `highest` is true only when the API's liquidity rate is above its other two rates. */
  pointsLine: (points: string, highest: boolean) => {
    const rate = `${points} ${Number(points) === 1 ? 'point' : 'points'} per dollar per day`;
    return highest
      ? `Liquidity in range earns the highest rate in the points program: ${rate}.`
      : `Liquidity in range earns ${rate} in the points program.`;
  },
  primaryCta: 'Add liquidity',
  /** The small link beside the button in a build that adds liquidity on its own Earn page. */
  poolLink: 'Open the pool on Uniswap',
  /** Shown in place of the button by a build whose chain has no GSUSD pool. */
  noPool: 'The GSUSD pool is on Ethereum mainnet.',
  pointsCta: { label: 'View points', to: '/points' },
} as const;

export const COLLATERAL = {
  title: 'Collateral accepted',
  lead: 'Gold Standard accepts tokenised gold and nothing else.',
  /** Added while PAXG is the one gold token the vault accepts. */
  paxgOnly: 'Today that is PAXG from Paxos.',
} as const;

export interface PegLine {
  title: string;
  detail: string;
}

/** The three forces that hold the peg, one line each. docs/PEG_ARCHITECTURE.md has the detail. */
export const PEG = {
  title: 'How GSUSD holds $1',
  lines: [
    {
      title: 'More gold than dollars.',
      detail: 'Every vault holds more gold than it has borrowed. If one runs low, anyone can close it.',
    },
    {
      title: 'Swap for gold.',
      detail:
        'Anyone can swap GSUSD for gold from the protocol’s reserve at the gold price, less a small fee, while the reserve holds gold, up to a daily limit.',
    },
    {
      title: 'A growing buffer.',
      detail: 'Borrowing fees build a buffer against shocks. It starts empty and fills over time.',
    },
  ] as PegLine[],
  cta: { label: 'Read the full design', to: '/docs/peg-stability' },
} as const;

export interface CollateralAsset {
  symbol: 'PAXG' | 'XAUT';
  name: string;
  issuer: string;
  image: string;
  blurb: string;
  priceApiId: string;
}

export const COLLATERAL_ASSETS: CollateralAsset[] = [
  {
    symbol: 'PAXG',
    name: 'Paxos Gold',
    issuer: 'Paxos Trust Company',
    image: '/images/paxg.png',
    blurb:
      'Each PAXG is one fine troy ounce of a London Good Delivery gold bar, held in professional vaults.',
    priceApiId: 'pax-gold',
  },
  {
    symbol: 'XAUT',
    name: 'Tether Gold',
    issuer: 'TG Commodities',
    image: '/images/xaut.png',
    blurb:
      'Each XAUT represents one troy ounce of physical gold on a specific London Good Delivery bar.',
    priceApiId: 'tether-gold',
  },
];

export interface FaqItem {
  question: string;
  answer: string;
}

/** The full list, as the FAQ page of the docs shows it. */
export const FAQ: FaqItem[] = [
  {
    question: 'What is GSUSD?',
    answer:
      'GSUSD is the Gold Standard Dollar, a dollar-denominated stablecoin minted on the Gold Standard Protocol and backed by tokenised gold. It is not a claim on a bank; it is minted against tokenised gold (PAXG at launch) held in over-collateralised vaults, so the gold behind it is normally worth more than the GSUSD in issue, and the backing is visible on-chain.',
  },
  {
    question: 'What backs GSUSD?',
    answer:
      'Physical gold, in tokenised form. Every GSUSD is minted against PAXG, where each token is a claim on a troy ounce of allocated London Good Delivery gold held in professional vaults. Tether Gold (XAUT) is registered but not yet accepted; governance can add it once it meets published criteria for liquidity, price feeds and manipulation cost.',
  },
  {
    question: 'How is the dollar peg maintained?',
    answer:
      'Three forces work together. Over-collateralisation with open liquidations keeps the system solvent. The Stability Reserve lets anyone swap GSUSD for protocol-owned gold at the oracle price minus a spread, which puts a floor under the price to the depth of the reserve. A stability fee funds a buffer that absorbs bad debt. Above a dollar, borrowers lock gold, mint GSUSD and sell into the premium, so the price may sit modestly above par during a demand spike.',
  },
  {
    question: 'Is this custodial? Who holds my gold?',
    answer:
      'It is non-custodial. Your collateral sits in open-source smart contracts that release it only to you, or to a liquidator if your vault falls below the 110% liquidation ratio. Gold Standard never takes custody of your gold or your GSUSD.',
  },
  {
    question: 'What happens if the gold price falls?',
    answer:
      'Vaults are over-collateralised, so a fall in the gold price first eats into your buffer, not the peg. If a vault drops below the 110% liquidation ratio, anyone can repay its debt, and the vault gives up gold worth that debt plus a 5% penalty; you keep the GSUSD you minted and whatever gold remains. The surplus buffer absorbs a shortfall as far as its balance allows.',
  },
  {
    question: 'Can I always get my gold back?',
    answer:
      'Your own gold, yes. Repay your GSUSD to withdraw your collateral whenever you like; there is no lock-up and nobody else can draw on a healthy vault. Swapping GSUSD for gold is a separate right: it takes protocol-owned gold from the Stability Reserve at the oracle price minus a spread, never gold from another borrower’s vault, and it is available up to the reserve’s capacity.',
  },
  {
    question: 'Can software or an AI agent use Gold Standard without the website?',
    answer:
      'Yes. The protocol is a set of contracts and the website is only a view of them. The manifest at /agents.json, taken from this site or the repository, lists every address and convention with calls that check how the set is wired, the VaultRegistry lists every open vault on chain and the guide for agents gives every action as a contract call. The reference keeper in the repository runs on exactly that.',
  },
  {
    question: 'Which networks are supported?',
    answer:
      TARGET_CHAIN_ID === ChainId.MAINNET
        ? 'Gold Standard runs on Ethereum mainnet. The contract addresses are listed on the Reserves page and in the docs.'
        : 'Gold Standard targets Ethereum mainnet. This deployment runs on the Sepolia test network ahead of the mainnet launch.',
  },
];

const answerTo = (question: string): string => FAQ.find((item) => item.question === question)?.answer ?? '';

const SMALLEST_LOAN = TARGET_CHAIN_ID === ChainId.MAINNET ? '1,000 GSUSD' : '100 GSUSD on this test network';

/**
 * The ten questions of the landing page, in plain words, quoting the borrowing rate they
 * are given. The last two keep the answers of the full list.
 */
export function landingFaq(rate: string, swapFee: boolean): FaqItem[] {
  return [
    {
      question: 'What is Gold Standard?',
      answer:
        'A way to borrow dollars against your gold without selling it. You lock tokenised gold and receive GSUSD. The loan has no fixed term.',
    },
    {
      question: 'What is GSUSD?',
      answer:
        'The Gold Standard Dollar. A digital dollar that only exists when someone locks more gold than it is worth.',
    },
    {
      question: 'What does it cost?',
      answer: `${rate} a year on what you borrow, plus 0.05% each time you borrow. There is no protocol fee to deposit, withdraw or pay back.${swapFee ? ' Swapping GSUSD on this site costs 0.05% beside the pool’s own fee.' : ''} The rate is set by governance, and any change waits 48 hours in public.`,
    },
    {
      question: 'How much can I borrow?',
      answer: `Up to about $77 for every $100 of gold. Most people borrow less to leave room if the gold price falls. The smallest loan is ${SMALLEST_LOAN}.`,
    },
    {
      question: 'What happens if the gold price falls?',
      answer:
        'If your gold drops below 110% of what you owe, anyone can repay your loan and take gold worth the loan plus a 5% penalty. You keep the rest. Add gold or pay back early to stay clear.',
    },
    {
      question: 'Can I always get my gold back?',
      answer:
        'Yes, while your loan is healthy. Pay back in full and withdraw, even during a pause. There is no lock-up. You will owe a little more GSUSD than you borrowed, because of interest, so you buy the difference on the market.',
    },
    {
      question: 'Who holds my gold?',
      answer:
        'Smart contracts, not us. Only you can withdraw from your vault, unless your loan runs low and is liquidated. PAXG itself is issued by Paxos, which holds the physical gold and can freeze tokens.',
    },
    {
      question: 'How do I earn?',
      answer:
        'Two ways, both on the Earn page. Add GSUSD and USDC to the Uniswap pool and you earn its trading fees. Or deposit GSUSD in the stability pool, which takes on liquidated loans and receives their gold in return. That deposit is at risk and no return is promised.',
    },
    {
      question: 'Which networks are supported?',
      answer: answerTo('Which networks are supported?'),
    },
  ];
}

export const FINAL_CTA = {
  title: 'Borrow against your gold.',
  detail: (rate: string): string => `${rate} a year, with no fixed term. Your gold stays in your own vault.`,
} as const;

/**
 * Documented protocol design parameters, sourced from docs/SPECIFICATION.md.
 * These are confirmed against the live contract on the reserves page once
 * deployed; before launch they describe the intended configuration.
 */
export interface ProtocolParameter {
  label: string;
  value: string;
  detail: string;
}

export const PROTOCOL_PARAMETERS: ProtocolParameter[] = [
  {
    label: 'Minimum collateral ratio',
    value: '≥ 130%',
    detail: 'Vaults must hold at least 1.3× their debt in gold to mint.',
  },
  {
    label: 'Liquidation ratio',
    value: '110%',
    detail: 'Below this, a vault can be liquidated by anyone.',
  },
  {
    label: 'Liquidation penalty',
    value: '5%',
    detail: 'Taken in gold from a liquidated vault. The liquidator earns 3% and the protocol keeps 2% for the reserve and the surplus buffer.',
  },
  {
    label: 'Stability swap spread',
    value: '0.5% to 2%',
    detail: '0.5% while the reserve is deep, rising in steps to 2% as it thins. Governance can reset the steps only between 0.5% and 5%.',
  },
  {
    label: 'Stability Reserve',
    value: 'Live on-chain',
    detail:
      'Protocol-owned gold GSUSD can be swapped for; swaps never touch a borrower’s vault.',
  },
  {
    label: 'Stability fee',
    value: '2% APR',
    detail: 'Per-second interest on debt, routed to the surplus buffer.',
  },
  {
    label: 'Origination fee',
    value: '0.05%',
    detail: 'Taken once from the GSUSD each mint delivers; the debt is the full amount minted. Governance can set it between 0 and 1%.',
  },
  // A mainnet build names only the mainnet figure.
  TARGET_CHAIN_ID === ChainId.MAINNET
    ? {
        label: 'Minimum debt',
        value: '1,000 GSUSD at launch',
        detail: 'The smallest position a vault may hold, set by governance so the smallest liquidation still pays for its gas.',
      }
    : {
        label: 'Minimum debt',
        value: '100 GSUSD on Sepolia',
        detail: 'The smallest position a vault may hold, set by governance so the smallest liquidation still pays for its gas; mainnet opens at 1,000 GSUSD.',
      },
  {
    label: 'Governance delay',
    value: '48 hours',
    detail: 'Delay on every parameter change, 48 hours at launch; changing it waits out the delay in force.',
  },
];

/** The project's one account on X. The profile there links back to this site. */
export const X_ACCOUNT = {
  handle: '@GoldStandardUSD',
  url: 'https://x.com/GoldStandardUSD',
} as const;

/** The project's one community group on Telegram. */
export const TELEGRAM = {
  label: 'Gold Standard on Telegram',
  url: 'https://t.me/GoldStandardProtocol',
} as const;

/** The project's assistant on Telegram. A private chat opened with an address starts vault alerts for it. */
export const ALERTS = {
  label: 'Get a Telegram warning before liquidation',
  url: (owner: string): string => `https://t.me/element_gs_bot?start=${owner}`,
} as const;

/** The project's address for general enquiries; vulnerability reports go to the security address. */
export const CONTACT_EMAIL = 'contact@goldstandard.finance';

export const FOOTER = {
  blurb: BRAND.tagline,
  tokenLabel: 'GSUSD token contract',
  contactLabel: 'Contact',
  links: [
    { label: 'Docs', to: '/docs', internal: true },
    { label: 'Reserves', to: '/transparency', internal: true },
    { label: 'Liquidate', to: '/vault/liquidate', internal: true },
    { label: 'Swap', to: '/swap', internal: true },
    { label: 'For agents', to: '/docs/agents', internal: true },
    { label: 'About', to: '/about', internal: true },
    { label: 'Terms', to: '/terms', internal: true },
    {
      label: 'Contracts',
      href: explorerAddressUrl(
        TARGET_CHAIN_ID,
        GOLD_VAULT_ADDRESSES[TARGET_CHAIN_ID] ?? ''
      ),
      internal: false,
    },
    { label: 'X', href: X_ACCOUNT.url, ariaLabel: 'Gold Standard on X', internal: false },
    { label: 'Telegram', href: TELEGRAM.url, ariaLabel: TELEGRAM.label, internal: false },
  ],
} as const;
