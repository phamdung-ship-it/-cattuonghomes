import { describe, expect, it } from 'vitest';
import { addMonths, budgetState, fiscalMonths, fiscalQuarterOf, fiscalYearOf, quarterAmounts, rollCash, spread } from './rules';

describe('finance rules', () => {
  it('runs the fiscal year from April (Quy chế tài chính Điều 7)', () => {
    expect(fiscalYearOf('2027-03-31')).toBe(2026);
    expect(fiscalYearOf('2027-04-01')).toBe(2027);
    expect([fiscalQuarterOf('2027-04-15'), fiscalQuarterOf('2027-09-30'), fiscalQuarterOf('2027-12-01'), fiscalQuarterOf('2028-02-01')]).toEqual([1, 2, 3, 4]);
    expect(fiscalMonths(2027)[0]).toBe('2027-04');
    expect(fiscalMonths(2027)[11]).toBe('2028-03');
    expect(addMonths('2027-11', 3)).toBe('2028-02');
  });

  it('warns at 80% and flags past the line', () => {
    expect(budgetState(100n, 79n).state).toBe('ok');
    expect(budgetState(100n, 80n).state).toBe('warn');
    expect(budgetState(100n, 101n).state).toBe('over');
    expect(budgetState(0n, 0n).state).toBe('empty');
    expect(budgetState(0n, 5n).state).toBe('over');
  });

  it('splits a year by quarter shares, leftovers to the last', () => {
    expect(quarterAmounts(100n, [])).toEqual([25n, 25n, 25n, 25n]);
    expect(quarterAmounts(1000n, [10, 20, 30, 40])).toEqual([100n, 200n, 300n, 400n]);
    expect(quarterAmounts(10n, [33.33, 33.33, 33.34, 0]).reduce((a, b) => a + b, 0n)).toBe(10n);
  });

  it('rolls cash month after month and spreads a contract to its end', () => {
    const r = rollCash(100n, [{ month: '2027-04', inflow: 50n, outflow: 120n }, { month: '2027-05', inflow: 0n, outflow: 40n }]);
    expect(r.map((m) => m.closing)).toEqual([30n, -10n]);
    expect([...spread(100n, '2027-04', '2027-06').values()]).toEqual([33n, 33n, 34n]);
    expect([...spread(100n, '2027-04', '2026-01').entries()]).toEqual([['2027-04', 100n]]);
  });
});
