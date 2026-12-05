import { lateEarly } from './hcns-reports.controller';

const at = (day: string, hm: string) => new Date(`${day}T${hm}:00+07:00`);

describe('late and early against the shift (CC02, CC14)', () => {
  it('counts days in after the start or out before the end, from the shift line in force', () => {
    const shifts = [
      { kind: 'gio', fromT: '08:00', toT: '17:00', members: [{ person: 'a', from: '2026-11-01' }] },
      { kind: 'gio', fromT: '13:00', toT: '22:00', members: [{ person: 'a', from: '2026-11-10' }] },
      { kind: 'linh_hoat', fromT: '00:00', toT: '23:59', members: [{ person: 'b' }] },
    ];
    const p = (userId: string, day: string, hm: string, kind: 'IN' | 'OUT') => ({ userId, day: new Date(day), at: at(day, hm), kind });
    const out = lateEarly(shifts, [
      p('a', '2026-11-03', '08:12', 'IN'), p('a', '2026-11-03', '08:30', 'IN'), p('a', '2026-11-03', '17:05', 'OUT'),
      p('a', '2026-11-04', '07:55', 'IN'), p('a', '2026-11-04', '16:40', 'OUT'),
      p('a', '2026-11-11', '13:00', 'IN'), p('a', '2026-11-11', '22:00', 'OUT'),
      p('b', '2026-11-03', '11:00', 'IN'),
    ]);
    expect(out.get('a')).toEqual({ lateDays: 1, lateMinutes: 12, earlyDays: 1, earlyMinutes: 20 });
    expect(out.has('b')).toBe(false);
  });
});
