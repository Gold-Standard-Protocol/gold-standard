/**
 * The About page: a signed note and the places a reader can check what it says.
 *
 * The accuracy rule of content/site.ts binds here too. The note speaks in the first person
 * and may say why the protocol was built; it may not promise a return, name a figure the
 * chain does not answer or claim more than the contracts do. The borrowing rate is passed in
 * from the chain. Where the note speaks of earning it names the source of each return and
 * says that neither is promised.
 */

import { CONTACT_EMAIL, TELEGRAM, X_ACCOUNT } from './site';

export interface AboutLink {
	label: string;
	to: string;
}

export interface AboutCheck {
	title: string;
	detail: string;
	link: AboutLink;
}

export const SECURITY_CONTACT = 'security@goldstandard.finance';

export const ABOUT = {
	title: 'Why I built Gold Standard',
	lead: 'A note from the dev, and where to check everything it says.',
	note: (rate: string): string[] => [
		'I hold tokenised gold, for the reason most holders do: it keeps its worth when currencies do not. But gold has always had one shortcoming. It sits still. It pays no interest, and for most of its history the only way to get dollars out of it was to sell it.',
		'On Ethereum that no longer has to be true. Assets here can be lent, borrowed against and put to work in open markets at any hour. I wanted the same for my gold: to keep every ounce and still use its value. The lenders that accept tokenised gold treat it as one collateral among hundreds. None was built around it.',
		`So I built Gold Standard around it. A holder of tokenised gold locks it in a vault that only they can withdraw from and borrows GSUSD, the Gold Standard Dollar, at ${rate} a year. There is no fixed term. Pay back and the gold is yours again.`,
		'The loan is where it starts. Borrowed dollars can earn: GSUSD and USDC in the Uniswap pool earn its trading fees, and GSUSD in the stability pool takes on liquidated loans and receives their gold. Gold that used to sit in a wallet can now back a loan and earn in DeFi without being sold. Neither return is fixed or promised, and the Earn page says what each one risks.',
		'I built it the way I would want it built as a depositor. The contracts hold the gold, not me. No parameter can change without waiting 48 hours in public. Every vault and every ounce is on Ethereum for anyone to inspect, and this site reads its figures from the contracts each time it loads.',
	],
	signature: 'Dev, Gold Standard',
	checksTitle: 'Where to check it',
	token: { title: 'The GSUSD token', detail: 'The Gold Standard Dollar is the ERC-20 at this address on Ethereum.' },
	checks: [
		{
			title: 'The contracts',
			detail: 'Every address, with its source published and verified on Etherscan.',
			link: { label: 'Contract addresses', to: '/docs/contracts' },
		},
		{
			title: 'The gold',
			detail: 'The gold locked, the dollars created against it and the reserve, read from the chain.',
			link: { label: 'Reserves', to: '/transparency' },
		},
		{
			title: 'Who can change what',
			detail: 'Changes pass a 48 hour timelock. Proposing, executing and pausing are held by separate Safes, and the guardian can only pause or freeze.',
			link: { label: 'Governance', to: '/docs/governance' },
		},
		{
			title: 'What can go wrong',
			detail: 'The risks of the contracts, the price feeds and the gold tokens themselves, set out in full.',
			link: { label: 'Security and risks', to: '/docs/security' },
		},
	] as AboutCheck[],
	contactTitle: 'Get in touch',
	contact: {
		x: { lead: 'Questions and updates:', label: `${X_ACCOUNT.handle} on X`, href: X_ACCOUNT.url },
		telegram: { lead: 'Community chat:', label: TELEGRAM.label, href: TELEGRAM.url },
		general: { lead: 'General enquiries:', label: CONTACT_EMAIL, href: `mailto:${CONTACT_EMAIL}` },
		security: { lead: 'To report a vulnerability:', label: SECURITY_CONTACT, href: `mailto:${SECURITY_CONTACT}` },
	},
	cta: { label: 'Borrow against your gold', to: '/vault' },
} as const;
