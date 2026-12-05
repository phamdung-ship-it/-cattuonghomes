import { describe, expect, it } from 'vitest';
import { monthGrid } from '../src/components/date-picker';

describe('monthGrid', () => {
  it('starts on the Monday on or before the 1st and always shows six weeks', () => {
    const nov = monthGrid(2026, 10);
    expect(nov).toHaveLength(42);
    expect(nov[0]).toEqual({ day: '2026-10-26', inMonth: false });
    expect(nov.find((c) => c.inMonth)!.day).toBe('2026-11-01');
    expect(nov.filter((c) => c.inMonth)).toHaveLength(30);
  });

  it('handles a month that starts on Monday and a leap February', () => {
    expect(monthGrid(2027, 1)[0]).toEqual({ day: '2027-02-01', inMonth: true });
    expect(monthGrid(2028, 1).filter((c) => c.inMonth)).toHaveLength(29);
  });
});
