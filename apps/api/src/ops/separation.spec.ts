import { noticeDays, settlementTotal, trainingRefund } from './separation';

describe('leaving (QT-NS-05, Labour Code art. 35)', () => {
  it('asks the notice the contract needs', () => {
    expect(noticeDays('RESIGN', { kind: 'INDEFINITE', startsOn: '2024-01-01', endsOn: null })).toBe(45);
    expect(noticeDays('RESIGN', { kind: 'FIXED', startsOn: '2026-03-05', endsOn: '2027-03-04' })).toBe(30);
    expect(noticeDays('DISMISS', { kind: 'FIXED', startsOn: '2026-03-05', endsOn: '2026-09-04' })).toBe(3);
    expect(noticeDays('RESIGN', { kind: 'PROBATION', startsOn: '2026-03-05', endsOn: '2026-05-04' })).toBe(0);
    expect(noticeDays('END_CONTRACT', { kind: 'FIXED', startsOn: '2025-01-01', endsOn: '2026-12-31' })).toBe(0);
  });

  it('pays back the share of a bound course for the time not served', () => {
    // Bound 2026-07-01 → 2028-06-30 (730 days); leaves with 365 left: half of 12 million.
    expect(trainingRefund({ cost: 12_000_000, toDay: '2026-07-01', committedUntil: '2028-06-30' }, '2027-07-01')).toBe(6_000_000);
    expect(trainingRefund({ cost: 12_000_000, toDay: '2026-07-01', committedUntil: '2028-06-30' }, '2028-07-01')).toBe(0);
    expect(trainingRefund({ cost: 5_000_000, toDay: '2026-07-01', committedUntil: null }, '2027-01-01')).toBe(0);
  });

  it('nets what is owed against what is due back', () => {
    expect(settlementTotal({ salaryDays: 10, salary: 5_000_000, leaveDays: 3, leave: 1_500_000, advance: 2_000_000, trainingRefund: 1_000_000, other: 0, note: '', insuranceClosed: true })).toBe(3_500_000);
  });
});
