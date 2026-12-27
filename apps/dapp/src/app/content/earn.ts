/**
 * Copy for the Earn page: the stability pool and liquidity on Uniswap. The accuracy rule of
 * site.ts binds here too. Neither way promises a return, and each names its risk beside
 * what it can earn.
 */
export const EARN_COPY = {
	title: 'Earn',
	lead: 'Two ways to put GSUSD to work: the stability pool and liquidity on Uniswap. Neither promises a return.',
	stabilityPool: {
		title: 'Stability pool',
		lead: 'Deposit GSUSD to absorb liquidated debt and receive liquidation collateral gains in tokenised gold.',
	},
	liquidity: {
		title: 'Liquidity on Uniswap',
		lead: 'GSUSD trades against USDC in a Uniswap v3 pool. Add both tokens and you earn the pool’s trading fees on the trades your position fills.',
		points: [
			'You choose a price range. Your position earns fees only while the pool price is inside it.',
			'A position can lose value against simply holding the two tokens, and it can end up entirely in one of them.',
			'The position is yours, held in your wallet. You add and remove it on Uniswap, not here.',
		],
		cta: 'Add liquidity on Uniswap',
		/** Shown in place of the button by a build whose chain has no GSUSD pool. */
		noPool: 'The GSUSD pool is on Ethereum mainnet. This build has no pool to link to.',
		guide: { label: 'Read the step-by-step guide', to: '/docs/simple-guide' },
	},
	/**
	 * The same section in a build that carries the liquidity widget: the position is opened,
	 * listed and removed on this page. Sentences that carry a figure or a token's symbol are
	 * built in components/liquidity/liquidityWording.ts, from what the chain returns.
	 */
	liquidityWidget: {
		title: 'Liquidity on Uniswap',
		lead: 'GSUSD trades against USDC in a Uniswap v3 pool. Add both tokens here, or USDC alone, and you earn the pool’s trading fees on the trades your position fills.',
		formTitle: 'Add liquidity',
		positionsTitle: 'Your positions',
		poolLink: 'Open the pool on Uniswap',
		poolLinkHint: ', opens in a new tab',
	},
} as const;
