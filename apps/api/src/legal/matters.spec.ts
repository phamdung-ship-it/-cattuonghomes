import { describe, expect, it } from 'vitest';
import { grantLive, nextMilestone } from './matters';

describe('legal matters', () => {
  it('finds the next open deadline and counts the days left', () => {
    const ev = [
      { deadlineOn: '2026-12-01', doneAt: new Date(), legalDeadline: true },
      { deadlineOn: '2026-12-10', doneAt: null, legalDeadline: false },
      { deadlineOn: '2026-12-05', doneAt: null, legalDeadline: true },
      { deadlineOn: null, doneAt: null, legalDeadline: false },
    ];
    expect(nextMilestone(ev, '2026-12-03')).toEqual({ on: '2026-12-05', legal: true, daysLeft: 2 });
    expect(nextMilestone(ev, '2026-12-07')?.daysLeft).toBe(-2);
    expect(nextMilestone([], '2026-12-07')).toBeNull();
  });

  it('keeps a grant only until its end date', () => {
    expect(grantLive({ validTo: null }, '2026-12-01')).toBe(true);
    expect(grantLive({ validTo: '2026-12-01' }, '2026-12-01')).toBe(true);
    expect(grantLive({ validTo: '2026-11-30' }, '2026-12-01')).toBe(false);
  });
});
