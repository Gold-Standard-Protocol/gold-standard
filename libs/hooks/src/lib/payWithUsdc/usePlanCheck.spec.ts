import { readPlanCheck } from './usePlanCheck';

describe('readPlanCheck', () => {
	it('is ok when every call succeeds', () => {
		expect(readPlanCheck([{ status: 'success' }, { status: 'success' }])).toEqual({ status: 'ok' });
		expect(readPlanCheck([])).toEqual({ status: 'ok' });
	});

	it('names the first call that fails, with its reason', () => {
		const reason = new Error('Too much requested');
		expect(readPlanCheck([{ status: 'success' }, { status: 'failure', error: reason }, { status: 'failure' }])).toEqual({
			status: 'fails',
			index: 1,
			error: reason,
		});
	});

	it('still reports a failure that carries no reason', () => {
		const check = readPlanCheck([{ status: 'failure' }]);
		expect(check.status).toBe('fails');
	});
});
