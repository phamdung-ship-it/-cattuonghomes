import { describe, expect, it } from 'vitest';
import { ageBucket, dueState, outstandingOf, receiptsOf, sharesProblem, splitByShares } from './loans';

describe('loan and debt rules', () => {
  it('ages a debt from its due day (BC6 buckets)', () => {
    expect(['2027-05-10', '2027-05-01', '2027-04-01', '2027-03-01', '2027-01-01'].map((d) => ageBucket(d, '2027-05-10'))).toEqual(['current', 'd30', 'd60', 'd90', 'over90']);
    expect(ageBucket('2027-04-10', '2027-05-10')).toBe('d30');
  });

  it('tells how close a repayment is', () => {
    expect(dueState('2027-05-01', '2027-05-10', 5n)).toBe('overdue');
    expect(dueState('2027-05-17', '2027-05-10', 5n)).toBe('d7');
    expect(dueState('2027-06-09', '2027-05-10', 5n)).toBe('d30');
    expect(dueState('2027-07-01', '2027-05-10', 5n)).toBe('later');
    expect(dueState('2027-05-01', '2027-05-10', 0n)).toBe('settled');
  });

  it('keeps what is owed per receipt and per line', () => {
    const txs = [
      { limitId: 'L', kind: 'DRAW' as const, receiptNo: 'KU1', amount: 100n, on: '2027-01-05', dueOn: '2027-07-05' },
      { limitId: 'L', kind: 'REPAY' as const, receiptNo: 'KU1', amount: 40n, on: '2027-03-01', dueOn: null },
      { limitId: 'L', kind: 'DRAW' as const, receiptNo: 'KU2', amount: 50n, on: '2027-02-01', dueOn: '2027-08-01' },
    ];
    expect(receiptsOf(txs).map((r) => [r.receiptNo, r.left, r.dueOn])).toEqual([['KU1', 60n, '2027-07-05'], ['KU2', 50n, '2027-08-01']]);
    expect(outstandingOf(10n, txs)).toBe(120n);
  });

  it('splits interest by project shares without losing a đồng', () => {
    expect([...splitByShares(1000n, [{ projectCode: 'A', percent: 33.33 }, { projectCode: 'B', percent: 66.67 }])]).toEqual([['A', 333n], ['B', 667n]]);
    expect([...splitByShares(10n, [{ projectCode: 'A', percent: 50 }, { projectCode: 'B', percent: 50 }])]).toEqual([['A', 5n], ['B', 5n]]);
    expect(sharesProblem([])).toBeNull();
    expect(sharesProblem([{ projectCode: 'A', percent: 60 }, { projectCode: 'B', percent: 40 }])).toBeNull();
    expect(sharesProblem([{ projectCode: 'A', percent: 60 }])).toMatch(/100%/);
    expect(sharesProblem([{ projectCode: 'A', percent: 50 }, { projectCode: 'A', percent: 50 }])).toMatch(/một lần/);
  });
});
