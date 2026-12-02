import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { LedgerStatusResponse } from '@goldstandard/trpc';
import { RecordCard } from './RecordCard';
import { answered, failed, loading, okRecordStatus, SHA256, START } from './testSupport';

afterEach(cleanup);

const URL = 'https://api.example/usage-ledger.csv';
const TERMS = { startTimestamp: START, liquidity: false };
const record = (status: Parameters<typeof RecordCard>[0]['status']) => render(<RecordCard status={status} downloadUrl={URL} />);

describe('RecordCard', () => {
	it('says that every point is computed from the published record, that nothing is deleted, and how to check it', () => {
		record(answered<LedgerStatusResponse>(okRecordStatus()));
		expect(screen.getByRole('heading', { level: 2, name: 'Check the record' })).toBeTruthy();
		expect(screen.getByText(/^Every point is computed from this published record of on-chain usage, the Gold Standard Usage Ledger\./)).toBeTruthy();
		expect(screen.getByText(/No record is ever deleted\.$/)).toBeTruthy();
		expect(screen.getByText(/^Anyone can recompute the file from the events of the contracts and compare its hash\./)).toBeTruthy();
		expect(screen.getByTestId('record-count').textContent).toBe('It holds 240 addresses, recorded to block 4321, 14 Nov 2026, 12:00 UTC.');
	});

	it('links to the download on the API, as a file to save', () => {
		record(answered<LedgerStatusResponse>(okRecordStatus()));
		const link = screen.getByRole('link', { name: 'Download the whole record (CSV)' });
		expect(link.getAttribute('href')).toBe(URL);
		expect(link.hasAttribute('download')).toBe(true);
		expect(link.className).toContain('min-h-11');
		expect(screen.getByTestId('record-download')).toBe(link);
	});

	it('shows the block the file is as of and the whole hash of its bytes', () => {
		record(answered<LedgerStatusResponse>(okRecordStatus()));
		const facts = screen.getByTestId('record-file');
		expect(facts.textContent).toContain('The file is recorded to block 4321, 14 Nov 2026, 12:00 UTC.');
		expect(facts.textContent).toContain(`SHA-256 of the file: ${SHA256}`);
		// A 64 character hash must wrap inside a phone-width card.
		expect(facts.querySelector('.break-all')?.textContent).toBe(SHA256);
		// Shown as sha256sum prints it, never forced to capitals.
		expect(facts.querySelector('.label-mono')).toBeNull();
	});

	it('keeps the link and says the file is being prepared while the API has no hash for it yet', () => {
		record(answered<LedgerStatusResponse>(okRecordStatus({ record: null })));
		expect(screen.getByRole('link', { name: 'Download the whole record (CSV)' })).toBeTruthy();
		expect(screen.getByText('The file is being prepared. Check back shortly.')).toBeTruthy();
		expect(screen.queryByTestId('record-file')).toBeNull();
	});

	it('carries the clause of the ledger in the words of the token policy, as plain text', () => {
		record(answered<LedgerStatusResponse>(okRecordStatus()));
		const clause = screen.getByTestId('record-clause');
		expect(clause.textContent).toBe('No token exists, no token is promised, the ledger confers no rights and may never confer any.');
		expect(clause.closest('details, [role="tooltip"], [aria-expanded]')).toBeNull();
	});

	it('lists no wallet and no table', () => {
		const { container } = record(answered<LedgerStatusResponse>(okRecordStatus()));
		expect(screen.queryByRole('table')).toBeNull();
		expect(container.textContent).not.toMatch(/0x[0-9a-fA-F]{4}/);
	});

	it('says so when the address limit was reached', () => {
		record(answered<LedgerStatusResponse>(okRecordStatus({ incomplete: true })));
		expect(screen.getByTestId('record-incomplete').textContent).toBe(
			'The record has reached its address limit, so usage of addresses beyond it is not recorded until the limit is raised. The file says so too.'
		);
		cleanup();
		record(answered<LedgerStatusResponse>(okRecordStatus()));
		expect(screen.queryByTestId('record-incomplete')).toBeNull();
	});

	it('shows no link, no count and no hash while the record is recomputed', () => {
		const { container } = record(answered<LedgerStatusResponse>({ status: 'unavailable', terms: TERMS }));
		expect(screen.queryByTestId('record-count')).toBeNull();
		expect(screen.queryByRole('link')).toBeNull();
		expect(container.textContent).toContain('The record is being recomputed from on-chain events.');
	});

	it.each<[string, Parameters<typeof RecordCard>[0]['status'], string]>([
		['off', answered<LedgerStatusResponse>({ status: 'disabled' }), 'The record is not published at present.'],
		['unreachable', failed(), 'The record service cannot be reached. Retrying.'],
	])('shows one sentence, no link and no number when %s', (_name, status, sentence) => {
		const { container } = record(status);
		expect(screen.getByText(sentence)).toBeTruthy();
		expect(screen.queryByRole('link')).toBeNull();
		expect(container.textContent).not.toMatch(/\d/);
	});

	it('announces loading', () => {
		record(loading());
		expect(screen.getByRole('status', { name: 'Loading the state of the record' })).toBeTruthy();
		expect(screen.queryByRole('link')).toBeNull();
	});
});
