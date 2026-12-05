import { describe, expect, it } from 'vitest';
import { addMonths, CARE_RULES, cleanRules, LEASE_RULES, monthsBetween, periods, titleStep, type TitleLike } from './lease';

describe('addMonths', () => {
  it('clamps to the end of a shorter month', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2027-11-15', 3)).toBe('2028-02-15');
  });
});

describe('periods', () => {
  it('bills in advance per pay span and prorates a short last period by days', () => {
    const p = periods('2027-01-01', '2027-07-15', 3, [{ rent: 10_000_000n, endedOn: null }]);
    expect(p.map((x) => [x.fromOn, x.toOn, x.dueOn, x.amount])).toEqual([
      ['2027-01-01', '2027-03-31', '2027-01-01', 30_000_000n],
      ['2027-04-01', '2027-06-30', '2027-04-01', 30_000_000n],
      ['2027-07-01', '2027-07-15', '2027-07-01', (30_000_000n * 15n) / 92n],
    ]);
  });
  it('stops charging a unit from the first period after it left the lease', () => {
    const p = periods('2027-01-01', '2027-03-31', 1, [{ rent: 5_000_000n, endedOn: null }, { rent: 7_000_000n, endedOn: '2027-02-01' }]);
    expect(p.map((x) => x.amount)).toEqual([12_000_000n, 5_000_000n, 5_000_000n]);
  });
  it('counts whole months of a term', () => {
    expect(monthsBetween('2027-01-01', '2027-06-30')).toBe(6);
    expect(monthsBetween('2027-01-01', '2027-07-15')).toBe(6);
  });
});

describe('cleanRules', () => {
  it('fills defaults, drops unknown keys and refuses fractions', () => {
    expect(cleanRules({ noticeDays: 7, junk: 1 }, LEASE_RULES)).toEqual({ ...LEASE_RULES, noticeDays: 7 });
    expect(() => cleanRules({ noticeDays: 1.5 }, LEASE_RULES)).toThrow();
  });
});

describe('titleStep', () => {
  const blank: TitleLike = { category: 'READY', batchId: null, papersDueOn: null, papersDoneOn: null, debtAt: null, checkedAt: null, submittedOn: null, appointmentOn: null, returnedOn: null, fixBy: null, issuedOn: null, finalDebtAt: null, noticeOn: null, deliveredOn: null };
  it('walks the batch from Pháp chế to the cross-check with each owner and deadline', () => {
    const b = { createdAt: '2027-01-04T02:00:00.000Z', investorAt: null, noticeOn: null };
    expect(titleStep({ ...blank, batchId: 'b' }, b, CARE_RULES)).toMatchObject({ step: 'BATCH', seat: 'HOME-ADM-02', dueOn: '2027-01-07' });
    const ready = { ...b, investorAt: '2027-01-05T02:00:00.000Z', noticeOn: '2027-01-06' };
    expect(titleStep({ ...blank, batchId: 'b', papersDueOn: '2027-01-16' }, ready, CARE_RULES)).toMatchObject({ step: 'PAPERS', seat: 'HOME-BKD-06', dueOn: '2027-01-16' });
    expect(titleStep({ ...blank, batchId: 'b', papersDoneOn: '2027-01-10' }, ready, CARE_RULES)).toMatchObject({ step: 'DEBT', seat: 'HOME-BKD-04', dueOn: '2027-01-12' });
  });
  it('gives a returned file the fix deadline and a stored book to the accountant first', () => {
    expect(titleStep({ ...blank, submittedOn: '2027-02-01', returnedOn: '2027-02-20', fixBy: '2027-02-23' }, null, CARE_RULES)).toMatchObject({ step: 'RETURNED', dueOn: '2027-02-23' });
    expect(titleStep({ ...blank, issuedOn: '2027-03-01' }, null, CARE_RULES)).toMatchObject({ step: 'IN_STOCK', seat: 'HOME-BKD-04', dueOn: '2027-03-02' });
  });
});
