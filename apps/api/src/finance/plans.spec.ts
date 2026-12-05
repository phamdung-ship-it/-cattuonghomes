import { execution, planStatus } from './plans';

describe('planStatus', () => {
  it('follows the line, then the request it went with', () => {
    expect(planStatus({ approvedAt: null, approvalRequestId: null })).toBe('DRAFT');
    expect(planStatus({ approvedAt: null, approvalRequestId: 'r' }, { status: 'PENDING', check: true })).toBe('CONTROL');
    expect(planStatus({ approvedAt: null, approvalRequestId: 'r' }, { status: 'PENDING', check: false })).toBe('APPROVAL');
    expect(planStatus({ approvedAt: null, approvalRequestId: 'r' }, { status: 'REJECTED', check: false })).toBe('REJECTED');
    expect(planStatus({ approvedAt: new Date(), approvalRequestId: 'r' })).toBe('APPROVED');
  });
});

describe('execution', () => {
  it('lists the known groups first, adds unknown ones and computes what is left', () => {
    const rows = execution(['A', 'B', 'C'], new Map([['A', 1000n], ['X', 50n]]), new Map([['A', 250n], ['B', 10n]]));
    expect(rows).toEqual([
      { group: 'A', plan: '1000', actual: '250', left: '750', done: 25 },
      { group: 'B', plan: '0', actual: '10', left: '-10', done: null },
      { group: 'X', plan: '50', actual: '0', left: '50', done: 0 },
    ]);
  });
});
