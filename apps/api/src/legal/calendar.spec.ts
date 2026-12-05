import { describe, expect, it } from 'vitest';
import { dueOf, periodOf, periodsOf, periodsToOpen, reminderStep, scheduleError, type Schedule } from './calendar';

const monthly: Schedule = { code: 'L1', cycle: 'MONTHLY', dueDay: 15, monthsAfter: 1 };

describe('compliance calendar', () => {
  it('names the period that holds a day for every cycle', () => {
    expect(periodOf('WEEKLY', '2026-11-27')).toEqual({ key: '2026-W48', start: '2026-11-23', end: '2026-11-29' });
    expect(periodOf('MONTHLY', '2026-02-10')).toEqual({ key: '2026-M02', start: '2026-02-01', end: '2026-02-28' });
    expect(periodOf('QUARTERLY', '2026-11-27').key).toBe('2026-Q4');
    expect(periodOf('HALF_YEARLY', '2026-06-30')).toEqual({ key: '2026-H1', start: '2026-01-01', end: '2026-06-30' });
    expect(periodOf('YEARLY', '2026-03-01').key).toBe('2026');
    // ISO week 1 of 2027 starts on Monday 4 January; 1 January 2027 still belongs to week 53 of 2026.
    expect(periodOf('WEEKLY', '2027-01-01').key).toBe('2026-W53');
  });

  it('computes the due date by day of a later month, by days after the end, or the fixed date', () => {
    expect(dueOf(monthly, periodOf('MONTHLY', '2026-11-05'))).toBe('2026-12-15');
    expect(dueOf(monthly, periodOf('MONTHLY', '2026-12-05'))).toBe('2027-01-15');
    // «31/3 năm sau» for a yearly report; day 31 in a 30-day month falls back to the 30th.
    expect(dueOf({ code: 'Y', cycle: 'YEARLY', dueDay: 31, monthsAfter: 3 }, periodOf('YEARLY', '2026-05-01'))).toBe('2027-03-31');
    expect(dueOf({ code: 'Q', cycle: 'QUARTERLY', dueDay: 31, monthsAfter: 1 }, periodOf('QUARTERLY', '2026-02-01'))).toBe('2026-04-30');
    expect(dueOf({ code: 'Q', cycle: 'QUARTERLY', daysAfter: 30 }, periodOf('QUARTERLY', '2026-02-01'))).toBe('2026-04-30');
    expect(dueOf({ code: 'O', cycle: 'ONCE', fixedDate: '2026-12-31' }, periodOf('ONCE', '2026-12-31'))).toBe('2026-12-31');
  });

  it('lists the periods due within a window and keeps only the chosen ones of the year', () => {
    expect(periodsOf(monthly, '2026-10-10', '2027-01-31').map((p) => [p.key, p.due])).toEqual([
      ['2026-M10', '2026-11-15'], ['2026-M11', '2026-12-15'], ['2026-M12', '2027-01-15'],
    ]);
    const q24 = { code: 'Q', cycle: 'QUARTERLY', dueDay: 30, monthsAfter: 1, onlyPeriods: [2, 4] } satisfies Schedule;
    expect(periodsOf(q24, '2026-01-01', '2027-03-01').map((p) => p.key)).toEqual(['2026-Q2', '2026-Q4']);
    expect(periodsOf({ ...monthly, to: '2026-11-30' }, '2026-10-01', '2027-06-30').map((p) => p.key)).toEqual(['2026-M10', '2026-M11']);
    expect(periodsOf({ code: 'X', cycle: 'IRREGULAR', daysAfter: 5 }, '2026-01-01', '2027-01-01')).toEqual([]);
  });

  it('opens periods up to the look-ahead and never more than two years back', () => {
    const open = periodsToOpen({ ...monthly, from: '2020-01-01' }, '2026-11-27');
    expect(open[0]!.key).toBe('2024-M11');
    expect(open.at(-1)!.due <= '2027-03-07').toBe(true);
    expect(periodsToOpen(monthly, '2026-11-27')[0]!.key).toBe('2026-M11');
  });

  it('steps reminders 10 and 5 days ahead, then every 3 days once late', () => {
    expect(reminderStep('2026-12-15', '2026-12-01', [10, 5])).toBeNull();
    expect(reminderStep('2026-12-15', '2026-12-05', [10, 5])).toBe('BEFORE_10');
    expect(reminderStep('2026-12-15', '2026-12-12', [10, 5])).toBe('BEFORE_5');
    expect(reminderStep('2026-12-15', '2026-12-15', [10, 5])).toBe('BEFORE_5');
    expect(['2026-12-16', '2026-12-18', '2026-12-19', '2026-12-22'].map((t) => reminderStep('2026-12-15', t, [10, 5]))).toEqual(['LATE_1', 'LATE_1', 'LATE_4', 'LATE_7']);
  });

  it('refuses a schedule without a due rule', () => {
    expect(scheduleError({ code: 'a', cycle: 'ONCE' }, 1)).toMatch(/ngày hạn/);
    expect(scheduleError({ code: 'a', cycle: 'MONTHLY' }, 2)).toMatch(/cách tính hạn/);
    expect(scheduleError(monthly, 1)).toBeNull();
  });
});
