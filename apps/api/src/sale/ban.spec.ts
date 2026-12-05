import { describe, expect, it } from 'vitest';
import { WorkCalendar } from '../schedule/calendar';
import { addWorkHours, bandOf } from './ban';

const cal = new WorkCalendar([1, 2, 3, 4, 5], new Set(['2026-12-01']));
const vn = (s: string) => new Date(`${s}+07:00`);

describe('addWorkHours', () => {
  it('stays inside the day when it fits', () => {
    expect(addWorkHours(vn('2026-11-24T09:00:00'), 2, cal, 8, 17)).toEqual(vn('2026-11-24T11:00:00'));
  });
  it('starts at the opening hour when asked before it', () => {
    expect(addWorkHours(vn('2026-11-24T06:30:00'), 4, cal, 8, 17)).toEqual(vn('2026-11-24T12:00:00'));
  });
  it('carries the rest to the next working day, skipping the weekend and holidays', () => {
    expect(addWorkHours(vn('2026-11-27T16:00:00'), 2, cal, 8, 17)).toEqual(vn('2026-11-30T09:00:00'));
    expect(addWorkHours(vn('2026-11-30T16:30:00'), 4, cal, 8, 17)).toEqual(vn('2026-12-02T11:30:00'));
  });
  it('counts from the next opening when asked after hours', () => {
    expect(addWorkHours(vn('2026-11-24T20:00:00'), 2, cal, 8, 17)).toEqual(vn('2026-11-25T10:00:00'));
  });
});

describe('bandOf', () => {
  it('reads the group band and gives nothing without a group', () => {
    expect(bandOf({ A: 2, D: 5 }, 'D')).toBe(5);
    expect(bandOf({ A: 2 }, null)).toBe(0);
  });
});
