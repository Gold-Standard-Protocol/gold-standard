import { supportsAtomicBatch } from './batchSupport';

describe('supportsAtomicBatch', () => {
	it.each(['supported', 'ready'])('accepts atomic.status %s', (status) => {
		expect(supportsAtomicBatch({ atomic: { status } })).toBe(true);
	});

	it('accepts the draft spelling Safe answers with', () => {
		expect(supportsAtomicBatch({ atomicBatch: { supported: true } })).toBe(true);
	});

	it.each([
		undefined,
		null,
		'supported',
		{},
		{ atomic: { status: 'unsupported' } },
		{ atomic: 'supported' },
		{ atomicBatch: { supported: false } },
		{ atomicBatch: { supported: 'true' } },
		{ paymasterService: { supported: true } },
	])('refuses %j', (capabilities) => {
		expect(supportsAtomicBatch(capabilities)).toBe(false);
	});
});
