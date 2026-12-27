/**
 * All copy for the points page.
 *
 * ACCURACY RULE for this file (docs/TOKEN_POLICY.md section 2, revision of 1 December 2026).
 * Points are a record of participation and nothing else. No sentence here may say or suggest
 * that points carry value, can be exchanged for anything or lead to anything later. A token
 * is named in one place only, to say that there is none: the ledger's own clause on the record
 * card, which the page shows at all times. Every number shown
 * beside this copy comes from the API; none is written here. House style as in site.ts: no
 * contractions and no dashes.
 */

const plural = (count: number | string, one: string, many: string): string => (Number(count) === 1 ? one : many);

export const POINTS_COPY = {
	title: 'Points',
	lead: 'Points record how much GSUSD you keep in the stability pool and how much you borrow, over time. They have no monetary value and are not redeemable.',
	// Shown instead of `lead` while the API scores liquidity as a third source.
	leadWithLiquidity:
		'Points record how much liquidity you provide to the GSUSD pool on Uniswap, how much GSUSD you keep in the stability pool and how much you borrow, over time. They have no monetary value and are not redeemable.',

	states: {
		unavailable: 'Points are being recalculated from on-chain activity. Check back shortly.',
		unreachable: 'The points service cannot be reached. Retrying.',
		off: 'The points program is not running at present.',
		startsOn: (date: string) => `The program starts on ${date}.`,
		// `local` is the visitor's own date and time; `utc` is given when that differs from UTC.
		programEnds: (local: string, utc?: string) =>
			utc ? `The program ends on ${local}. That is ${utc}.` : `The program ends on ${local}.`,
		programEnded: (local: string, utc?: string) =>
			utc
				? `The program ended on ${local}. That is ${utc}. Points no longer accrue.`
				: `The program ended on ${local}. Points no longer accrue.`,
	},

	summary: {
		title: 'Your points',
		connect: 'Connect a wallet to see your points.',
		loading: 'Loading your points',
		total: 'Total points',
		earning: 'Earning now',
		perDay: 'points per day',
		earningBasis: 'From the balances counted below. Points from wallets you referred come on top.',
		earningNothing: 'This wallet is not earning points at present: it has no balance that counts.',
		earningLoading: 'Loading the rates',
		earningUnread: 'The daily figure cannot be worked out, because a balance or a rate is not readable.',
		borrow: 'Borrowing',
		pool: 'Stability pool',
		liquidity: 'Liquidity',
		referralBonus: 'Referral bonus',
		referralIncome: 'From referrals',
		debtCounted: 'Debt counted',
		poolCounted: 'Pool deposit counted',
		waiting: 'USDC waiting',
		// The value at the peg of the positions that are in range, in dollars.
		liquidityCounted: 'Liquidity counted, in range',
		// The same for the positions that hold USDC alone, below the price.
		waitingCounted: 'USDC counted, waiting below the price',
		liquidityUnit: 'USD',
		unreadBalance: 'Not readable',
		none: 'This wallet has not earned points yet. Points accrue while it keeps GSUSD in the stability pool or owes GSUSD on a vault.',
		noneWithLiquidity:
			'This wallet has not earned points yet. Points accrue while it holds a position that counts in the GSUSD pool on Uniswap, keeps GSUSD in the stability pool or owes GSUSD on a vault.',
		asOf: (block: string, time: string) => `Counted to block ${block}, ${time}.`,
		finalTotal: 'Final points',
		// The line at the top of the page states the end; these say only what is true of the card.
		endedFinal: 'These are the final points of this wallet.',
		endedConfirming: 'The final points of this wallet are being confirmed. Check back shortly.',
		noneEnded: 'This wallet earned no points while the program ran.',
	},

	referral: {
		title: 'Referral',
		linkLabel: 'Your referral link',
		linkConnect: 'Connect a wallet to get your referral link.',
		copy: 'Copy link',
		copied: 'Link copied',
		copyFailed: 'Copy failed. Select the link and copy it by hand.',
		referred: (count: number) =>
			`${count} ${plural(count, 'wallet has', 'wallets have')} confirmed your link.`,
		statusLabel: 'Your referrer',
		statusConnect: 'Connect a wallet to see the referral it has confirmed.',
		loading: 'Loading your referral.',
		none: 'This wallet has not confirmed a referral. To confirm one, open the referral link of another wallet and sign the message it asks for.',
		confirmed: (referrer: string, date: string) => `Referral confirmed. This wallet was referred by ${referrer} on ${date}.`,
		confirmedNoDate: (referrer: string) => `Referral confirmed. This wallet was referred by ${referrer}.`,
		arrived: (referrer: string) => `You arrived with a referral link from ${referrer}.`,
		arrivedFrom: 'You arrived with a referral link from this wallet:',
		replaced: (earlier: string) =>
			`This link replaced an earlier referral link from ${earlier}. Only the newest link you open is kept.`,
		permanent: 'A wallet can confirm one referral and cannot change it, so check the address before you sign.',
		arrivedConnect: 'Connect a wallet to confirm it.',
		arrivedWaiting: 'It can be confirmed once your points have loaded.',
		noGas: 'Signing costs no gas and sends no transaction.',
		sign: 'Sign to confirm referral',
		dismiss: 'Dismiss',
		walletWait: 'Waiting for your wallet. Reject in your wallet to cancel.',
		submitting: 'Checking the signature.',
		ownLink: 'This link refers to your own wallet.',
		bound: (referrer: string) => `Referral confirmed. This wallet was referred by ${referrer}.`,
		alreadyBound: (referrer: string) =>
			`This wallet has already confirmed a referral from ${referrer}. A referral cannot be changed.`,
		declined: 'You declined the request in your wallet. Nothing was signed.',
		signFailed: 'The wallet could not sign the message. Try again.',
		incomplete:
			'The wallet has not returned a complete signature yet. If this is a Safe, ask again once enough owners have signed the message.',
		safeSetup: 'This Safe could not be set to sign messages without a transaction, so nothing was requested.',
		bindUnreachable: 'The points service cannot be reached, so the referral was not confirmed. Try again.',
		linkEnded: 'The program has ended, so referral links are no longer accepted.',
		// The short address is set between these two by the component, in a span that does not break.
		arrivedEndedFrom: 'You arrived with a referral link from',
		arrivedEndedReason: 'The program has ended, so it can no longer be confirmed.',
		noneEnded: 'This wallet did not confirm a referral while the program ran.',
		reasons: {
			ended: 'The program has ended, so referrals are no longer accepted.',
			'self-referral': 'This link refers to your own wallet.',
			expired: 'The signature has expired. Sign again.',
			'bad-signature': 'The signature could not be verified for this wallet.',
			'invalid-referrer': 'This referral cannot be accepted.',
			cycle: 'This referral cannot be accepted.',
			'wrong-chain': 'This referral cannot be accepted.',
			disabled: 'Referrals are not being accepted at present.',
			capacity: 'Referrals are not being accepted at present.',
			busy: 'The points service is busy. Try again in a minute.',
		},
	},

	schedule: {
		title: 'How points accrue',
		titleEnded: 'How points accrued',
		loading: 'Loading the rates',
		// The sources, each with the figure the API sent and its unit.
		liquiditySource: 'Liquidity in range',
		liquidityWhere: 'GSUSD pool on Uniswap v3',
		waitingSource: 'USDC waiting below the price',
		waitingWhere: 'The same pool, with USDC alone',
		poolSource: 'Stability pool deposits',
		borrowSource: 'Vault debt',
		perDollarDay: (points: string) => `${plural(points, 'point', 'points')} per dollar per day`,
		perGsusdDay: (points: string) => `${plural(points, 'point', 'points')} per GSUSD per day`,
		highest: 'The highest rate.',
		addLiquidity: 'Add liquidity',
		addLiquidityHint: ' on Uniswap, opens in a new tab',
		/** The small link beside the button in a build that adds liquidity on its own Earn page. */
		openPool: 'Open the pool on Uniswap',
		openPoolHint: ', opens in a new tab',
		liquidityRule:
			'A position counts at the value it holds when GSUSD trades at one dollar, and earns nothing while the pool price is outside its range.',
		// While the API scores USDC that waits below the price as a source of its own.
		waitingRule:
			'A position counts at the value it holds when GSUSD trades at one dollar. Outside its range it earns nothing, with one exception: USDC alone, waiting close below the price, earns the rate shown for it.',
		waitingRuleEnded:
			'A position counted at the value it holds when GSUSD trades at one dollar. Outside its range it earned nothing, with one exception: USDC alone, waiting close below the price, earned the rate shown for it.',
		perSecond: 'Both are counted by the second.',
		perSecondAll: 'All are counted by the second.',
		liquidityRuleEnded:
			'A position counted at the value it holds when GSUSD trades at one dollar, and earned nothing while the pool price was outside its range.',
		perSecondEnded: 'Both were counted by the second.',
		perSecondAllEnded: 'All were counted by the second.',
		referralTitle: 'Referrals',
		referralTerms: (referrerShare: string, referredBonus: string) =>
			`When a wallet you referred earns points, you earn ${referrerShare}% of them on top. A referred wallet earns a ${referredBonus}% bonus on its own points. Both apply from the moment the referral is confirmed. A wallet can confirm one referral and cannot change it.`,
		referralTermsEnded: (referrerShare: string, referredBonus: string) =>
			`When a referred wallet earned points, the wallet that referred it earned ${referrerShare}% of them on top. A referred wallet earned a ${referredBonus}% bonus on its own points. Both applied from the moment the referral was confirmed.`,
	},

	leaderboard: {
		title: 'Leaderboard',
		loading: 'Loading the leaderboard',
		caption: 'Wallets ranked by total points',
		// Read out after the shortened address, which is the link.
		explorerHint: ', on the block explorer, opens in a new tab',
		showAll: (rows: number) => `Show all ${rows} wallets`,
		showFirst: (rows: number) => `Show the first ${rows} only`,
		rank: 'Rank',
		wallet: 'Wallet',
		points: 'Points',
		you: 'You',
		empty: 'No wallet has earned points yet.',
		incomplete: 'The leaderboard may be missing some accounts.',
		shown: (shown: number, participants: number) =>
			shown === participants
				? `${participants} ${plural(participants, 'wallet has', 'wallets have')} points.`
				: `The first ${shown} of ${participants} wallets with points.`,
		asOf: (block: string, time: string) => `Counted to block ${block}, ${time}.`,
		ties: 'Wallets with equal points share a rank and are listed in address order.',
		final: 'These are the final standings.',
		confirming: 'The final standings are being confirmed. Check back shortly.',
		emptyEnded: 'No wallet earned points while the program ran.',
	},

	// The Usage Ledger's whole record, which the points are computed from. The clause is the
	// token policy's own sentence about the ledger and is shown wherever the ledger is.
	record: {
		title: 'Check the record',
		loading: 'Loading the state of the record',
		body: 'Every point is computed from this published record of on-chain usage, the Gold Standard Usage Ledger. It holds one record per address, in address order: its usage in each source and its balances as of one block. No record is ever deleted.',
		clause: 'No token exists, no token is promised, the ledger confers no rights and may never confer any.',
		download: 'Download the whole record (CSV)',
		// The block the file is as of and the SHA-256 of its bytes, so a copy can be checked.
		fileAsOf: (block: string, time: string) => `The file is recorded to block ${block}, ${time}.`,
		hashLabel: 'SHA-256 of the file',
		preparing: 'The file is being prepared. Check back shortly.',
		verify: 'Anyone can recompute the file from the events of the contracts and compare its hash. The method is in docs/USAGE_LEDGER.md in the repository.',
		count: (addresses: number, block: string, time: string) =>
			`It holds ${addresses} ${plural(addresses, 'address', 'addresses')}, recorded to block ${block}, ${time}.`,
		incomplete: 'The record has reached its address limit, so usage of addresses beyond it is not recorded until the limit is raised. The file says so too.',
		unavailable: 'The record is being recomputed from on-chain events. Check back shortly.',
		unreachable: 'The record service cannot be reached. Retrying.',
		off: 'The record is not published at present.',
	},
} as const;

export type BindRejectReason = keyof typeof POINTS_COPY.referral.reasons;
