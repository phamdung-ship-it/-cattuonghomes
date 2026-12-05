import { daysWorked, leaveEntitlement, payOf, standardDays, type Days } from './payroll-engine';

const none = new Set<string>();
const full: Days = { worked: 23, trip: 0, paidLeave: 0, unpaidLeave: 0, missing: 0, otWeekday: 0, otWeekend: 0, otHoliday: 0 };

describe('payroll engine (OP-02)', () => {
  it('counts the standard days of NQ-01: weekdays, half Saturdays, no Sundays or holidays', () => {
    expect(standardDays('2026-11', none)).toBe(23);
    expect(standardDays('2026-09', new Set(['2026-09-01', '2026-09-02']))).toBe(22);
  });

  it('turns punches and approved requests into days, leaving the rest missing', () => {
    const days = daysWorked('2026-11', none, new Set(['2026-11-02', '2026-11-03', '2026-11-07']), [
      { kind: 'ANNUAL_LEAVE', fromDay: '2026-11-03', toDay: '2026-11-03', half: 'PM', hours: 0 },
      { kind: 'TRIP', fromDay: '2026-11-04', toDay: '2026-11-05', half: null, hours: 0 },
      { kind: 'UNPAID_LEAVE', fromDay: '2026-11-06', toDay: '2026-11-06', half: null, hours: 0 },
      { kind: 'CORRECTION', fromDay: '2026-11-09', toDay: '2026-11-09', half: null, hours: 0 },
      { kind: 'OVERTIME', fromDay: '2026-11-08', toDay: '2026-11-08', half: null, hours: 4 },
    ], undefined, '2026-11-09');
    expect(days).toEqual({ worked: 3, trip: 2, paidLeave: 0.5, unpaidLeave: 1, missing: 0, otWeekday: 0, otWeekend: 4, otHoliday: 0 });
  });

  it('gives 12 or 15 days of leave a year and one more every three full years', () => {
    expect(leaveEntitlement('N3', null, 2027)).toBe(12);
    expect(leaveEntitlement('N2', '2020-03-01', 2027)).toBe(17);
  });

  it('pays a full month with insurance on P1 and insured allowances, and the lunch free of tax', () => {
    const pay = payOf({
      month: '2026-11', standard: 23, days: full, p1: 14_500_000, probationDays: 0, insured: true, dependants: 1, p3: null, adjustments: [],
      allowances: [{ name: 'Điện thoại', amount: 500_000, insured: false, taxable: true }, { name: 'Ăn trưa', amount: 1_000_000, insured: false, taxable: false }, { name: 'Chứng chỉ', amount: 1_000_000, insured: true, taxable: true }],
    });
    expect(pay).toMatchObject({ gross: 17_000_000, insurance: 1_627_500, pit: 0, net: 15_372_500 });
  });

  it('takes 1 % union dues from a member only, capped at a tenth of the base salary', () => {
    const input = { month: '2026-11', standard: 23, days: full, p1: 14_500_000, probationDays: 0, insured: true, dependants: 1, p3: null, adjustments: [], allowances: [] };
    const plain = payOf(input);
    const member = payOf({ ...input, unionMember: true });
    expect(plain.net - member.net).toBe(145_000);
    expect(member.lines.find((l) => l.key === 'union')).toMatchObject({ label: 'Đoàn phí công đoàn', amount: -145_000 });
    const rich = payOf({ ...input, p1: 60_000_000, unionMember: true });
    expect(rich.lines.find((l) => l.key === 'union')?.amount).toBe(-Math.round(2_340_000 * 0.1));
  });

  it('prorates P1 and P2 by days paid, adds the quarter P3 and taxes at the 20 % bracket', () => {
    const pay = payOf({
      month: '2027-01', standard: 23, days: { ...full, worked: 20, unpaidLeave: 3 }, p1: 23_500_000, probationDays: 0, insured: true, dependants: 0,
      p3: { cycle: '2026-Q4', percent: 35, rate: 107.5 }, adjustments: [], allowances: [{ name: 'Kiêm nhiệm', amount: 3_300_000, insured: false, taxable: true }],
    });
    expect(pay).toMatchObject({ gross: 49_829_973, insurance: 2_467_500, pit: 2_872_495, net: 44_489_978 });
  });

  it('pays probation days at 85 %, taxes only the normal hours of overtime, and drops insurance past 14 unpaid days', () => {
    const pay = payOf({
      month: '2026-11', standard: 23, days: { ...full, worked: 8, unpaidLeave: 15, otWeekday: 2 }, p1: 9_200_000, probationDays: 8, insured: true, dependants: 0, p3: null,
      adjustments: [{ label: 'Hoàn ứng', amount: -100_000, taxable: true }], allowances: [],
    });
    // 9,2 tr / 23 = 400.000 a day; 8 days at 85 % = 2.720.000; 2 h × 50.000 × 150 % = 150.000.
    expect(pay).toMatchObject({ gross: 2_870_000, insurance: 0, pit: 0, net: 2_770_000, taxable: 2_820_000 });
  });
});
