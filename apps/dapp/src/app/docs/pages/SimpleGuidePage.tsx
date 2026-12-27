import { type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  GSUSD_BUY_URL,
  GSUSD_POOL_URL,
  LIQUIDITY_FORM_PATH,
  LIQUIDITY_WIDGET_ENABLED,
  TARGET_CHAIN_ID,
  getUsdcRoute,
} from '@goldstandard/constants';
import {
  BAND_HIGH,
  BAND_LOW,
} from '../../components/liquidity/liquidityWording';
import { Callout, Lead, Prose, Steps } from '../components/DocComponents';

/** A link to another site: new tab, no referrer, and the new tab is announced. */
function Outside({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

/**
 * The guide for a first-time visitor: no jargon left unexplained, one action per step. The
 * two outside links exist only in a build whose chain has the GSUSD pool, so the steps name
 * Uniswap in words where a link is missing.
 */
export default function SimpleGuidePage() {
  // A build that swaps on its own page sends nobody to Uniswap for GSUSD.
  const buyGsusd = getUsdcRoute(TARGET_CHAIN_ID) ? (
    <>
      the <Link to="/swap">Swap</Link> page
    </>
  ) : GSUSD_BUY_URL ? (
    <Outside href={GSUSD_BUY_URL}>this Uniswap page</Outside>
  ) : (
    'Uniswap'
  );
  const pool = GSUSD_POOL_URL ? (
    <Outside href={GSUSD_POOL_URL}>the GSUSD pool on Uniswap</Outside>
  ) : (
    'the GSUSD pool on Uniswap'
  );

  // With the liquidity form in the app the steps happen on the Earn page, in the app's one
  // price band; without it they happen on Uniswap, where the range is typed by hand.
  const addSteps = LIQUIDITY_WIDGET_ENABLED
    ? [
        {
          title: 'Open the liquidity form',
          detail: (
            <>
              Open <Link to={LIQUIDITY_FORM_PATH}>Liquidity on Uniswap</Link> on
              the Earn page and connect your wallet. The form adds to the GSUSD
              and USDC pool on Uniswap for you.
            </>
          ),
        },
        {
          title: 'There is no range to set',
          detail: (
            <>
              A position of both tokens covers one price band: one GSUSD
              between {BAND_LOW} and {BAND_HIGH}. Your tokens are used for
              swaps, and share in the fee, only while the price of GSUSD is
              inside that band.
            </>
          ),
        },
        {
          title: 'Enter an amount and confirm',
          detail: (
            <>
              Type an amount for one token and the form fills in the other. Your
              wallet then asks you to confirm up to three times: once to allow
              each token to be used, and once to add the liquidity. A wallet
              that can send several steps together asks once. To skip buying
              GSUSD, choose &ldquo;USDC only&rdquo; above the form: your USDC
              then waits below the price and earns no trading fees until GSUSD
              trades down to it.
            </>
          ),
        },
        {
          title: 'Check that it is there',
          detail: (
            <>
              Your position appears under &ldquo;Your positions&rdquo; below the
              form, marked &ldquo;In range&rdquo;. The{' '}
              <Link to="/points">Points</Link> page shows the points of your
              wallet once it has caught up.
            </>
          ),
        },
      ]
    : [
        {
          title: 'Open the pool and start a new position',
          detail: (
            <>
              Open {pool}, connect your wallet and choose &ldquo;Add
              liquidity&rdquo;. Check that the two tokens are GSUSD and USDC and
              that the fee tier is 0.05%.
            </>
          ),
        },
        {
          title: 'Set the price range to 0.99 and 1.01',
          detail: (
            <>
              Uniswap suggests a narrow range of its own. Choose &ldquo;Custom
              range&rdquo; instead and type 0.99 as the min price and 1.01 as
              the max price. Your tokens are used for swaps, and share in the
              fee, only while the price of GSUSD is inside that range.
            </>
          ),
        },
        {
          title: 'Enter an amount and confirm',
          detail: (
            <>
              Type an amount for one token and Uniswap fills in the other. Your
              wallet then asks you to confirm up to three times: once to allow
              each token to be used, and once to add the liquidity.
            </>
          ),
        },
        {
          title: 'Check that it is there',
          detail: (
            <>
              Your position appears under &ldquo;Positions&rdquo; on Uniswap,
              marked &ldquo;In range&rdquo;. The{' '}
              <Link to="/points">Points</Link> page shows the points of your
              wallet once it has caught up.
            </>
          ),
        },
      ];

  return (
    <Prose>
      <Lead>
        This page assumes you have never used an app like this. It covers the
        two things people do here: borrow GSUSD against gold, and add liquidity
        to the GSUSD pool on Uniswap. Each is a short list of steps, and each
        can be undone.
      </Lead>

      <h2>The words, in plain terms</h2>
      <ul>
        <li>
          <strong>GSUSD.</strong> A token meant to be worth one US dollar.
        </li>
        <li>
          <strong>PAXG.</strong> A token backed by physical gold. One PAXG is
          one troy ounce.
        </li>
        <li>
          <strong>Vault.</strong> Your own locker in the protocol. You put gold
          in it and borrow GSUSD against that gold.
        </li>
        <li>
          <strong>Liquidity.</strong> Two tokens placed side by side in a pool
          so that other people can swap one for the other.
        </li>
        <li>
          <strong>Gas.</strong> The fee the Ethereum network charges for every
          action, paid in ETH. It goes to the network, not to Gold Standard.
        </li>
      </ul>

      <h2>What you need first</h2>
      <ul>
        <li>
          <strong>A wallet.</strong> MetaMask in your browser is the usual
          choice. It gives you a secret recovery phrase: write it on paper and
          never type it into a website or send it to anyone. Nobody from Gold
          Standard will ever ask for it.
        </li>
        <li>
          <strong>Some ETH in that wallet.</strong> Every step below that says
          &ldquo;confirm in your wallet&rdquo; costs gas. Buy ETH on an exchange
          and withdraw it to your wallet address on the Ethereum network.
        </li>
        <li>
          <strong>USDC or PAXG in that wallet.</strong> USDC for the liquidity
          pool, PAXG for a vault. Both can be bought on an exchange or swapped
          for on Uniswap.
        </li>
      </ul>

      <h2>Path one: add liquidity to the GSUSD pool</h2>
      <p>
        The pool holds GSUSD and USDC. Anyone swapping between the two pays a
        0.05% fee, and that fee is shared among the people whose tokens are in
        the pool. You need both tokens, in roughly equal dollar amounts.
      </p>

      <Steps
        steps={[
          {
            title: 'Get USDC into your wallet',
            detail: (
              <>
                Buy USDC on an exchange and withdraw it to your wallet address,
                choosing the Ethereum network (sometimes shown as ERC-20).
              </>
            ),
          },
          {
            title: 'Turn about half of it into GSUSD',
            detail: (
              <>
                Open {buyGsusd}, connect your wallet and swap USDC for GSUSD.
                You should receive close to one GSUSD for each USDC. The pool is
                small, so a large swap gets a worse price: if the quote is far
                from one for one, swap less. For larger amounts, borrow GSUSD
                with path two instead.
              </>
            ),
          },
          ...addSteps,
        ]}
      />

      <h3>Taking it back out</h3>
      {LIQUIDITY_WIDGET_ENABLED ? (
        <p>
          Under &ldquo;Your positions&rdquo; on the Earn page, choose
          &ldquo;Remove liquidity&rdquo;. Your tokens and any fees collected
          return to your wallet. There is no lock and no waiting period.
        </p>
      ) : (
        <p>
          On Uniswap, open &ldquo;Positions&rdquo;, choose the position and
          remove the liquidity. Your tokens and any fees collected return to
          your wallet. There is no lock and no waiting period.
        </p>
      )}

      <h3>What can go wrong</h3>
      <ul>
        <li>
          If the price of GSUSD moves, the pool swaps your tokens along the way.
          If GSUSD fell below {LIQUIDITY_WIDGET_ENABLED ? BAND_LOW : '0.99'} you
          would be left holding only GSUSD, at a time when it is worth less than
          a dollar.
        </li>
        <li>
          Fees depend on how much other people trade. With little trading there
          is little to share, and it can be nothing.
        </li>
      </ul>

      <h2>Path two: borrow GSUSD against gold</h2>
      <p>
        You lock PAXG in your vault and the protocol lets you create GSUSD
        against it. The gold stays yours and comes back when you repay. The
        smallest loan is 1,000 GSUSD, and the gold behind a loan must be worth
        at least 130% of it, so 1,000 GSUSD needs at least 1,300 dollars of
        PAXG.
      </p>

      <Steps
        steps={[
          {
            title: 'Get PAXG into your wallet',
            detail: (
              <>
                Buy PAXG on an exchange and withdraw it on the Ethereum network,
                or swap for it on Uniswap. Bring more than the bare minimum: see
                the note on the safety margin below.
              </>
            ),
          },
          {
            title: 'Open the vault page and connect',
            detail: (
              <>
                Open the <Link to="/vault">vault page</Link> and press the
                connect button. Your wallet asks whether to connect: accept.
              </>
            ),
          },
          {
            title: 'Deposit your gold',
            detail: (
              <>
                Type the amount of PAXG and press deposit. Your wallet asks
                twice: first to allow the vault to move your PAXG, then to make
                the deposit. Some wallets show a warning for a contract they
                have not seen before. Compare the address in the warning with
                the <Link to="/docs/contracts">Contracts</Link> page before you
                confirm.
              </>
            ),
          },
          {
            title: 'Borrow GSUSD',
            detail: (
              <>
                Type how much GSUSD to mint, 1,000 or more, and confirm. The
                page shows your collateral ratio before you confirm. A one-off
                fee of 0.05% is taken from what you receive.
              </>
            ),
          },
          {
            title: 'Keep an eye on the ratio',
            detail: (
              <>
                The ratio falls when the gold price falls. Below 110% anyone may
                repay your loan and take gold from your vault to cover it, plus
                a 5% penalty. Adding gold or repaying some GSUSD raises the
                ratio again. The{' '}
                <Link to="/docs/liquidations">Liquidations</Link> page has the
                detail.
              </>
            ),
          },
        ]}
      />

      <Callout variant="tip" title="Leave yourself a safety margin">
        <p>
          A loan at exactly 130% has almost no room before 110%. As an example,
          2,000 dollars of gold behind 1,000 GSUSD is a ratio of 200%, and the
          gold price would have to fall by nearly half before that vault could
          be liquidated.
        </p>
      </Callout>

      <h3>Getting your gold back</h3>
      <p>
        On the vault page, repay the GSUSD you owe and then withdraw the PAXG.
        The loan grows by a 2% yearly fee while it is open, so you repay
        slightly more GSUSD than you borrowed. If you are short, the difference
        can be bought on Uniswap.
      </p>

      <h2>If you get stuck</h2>
      <ul>
        <li>
          <strong>A step fails with &ldquo;insufficient funds&rdquo;.</strong>{' '}
          The wallet does not hold enough ETH for gas. Add ETH and try again.
        </li>
        <li>
          <strong>A swap or deposit sits on &ldquo;pending&rdquo;.</strong> The
          network is busy. Wait for it to finish before pressing anything again.
        </li>
        <li>
          <strong>You do not see GSUSD in your wallet.</strong> The tokens are
          there, but the wallet does not list them until told to. Add the token
          using the GSUSD address on the{' '}
          <Link to="/docs/contracts">Contracts</Link> page.
        </li>
        <li>
          <strong>Someone messages you offering help.</strong> Treat it as a
          scam. Nobody from the project will ask for your recovery phrase or ask
          you to send them tokens.
        </li>
      </ul>

      <h2>Where to go next</h2>
      <ul>
        <li>
          <Link to="/docs/getting-started">Getting started</Link>. The same
          vault steps with the mechanics spelled out.
        </li>
        <li>
          <Link to="/docs/faq">FAQ</Link>. Answers to the questions we hear
          most.
        </li>
        <li>
          <Link to="/docs/glossary">Glossary</Link>. Every term on this site,
          defined.
        </li>
      </ul>
    </Prose>
  );
}
