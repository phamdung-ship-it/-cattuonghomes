/**
 * OP-02: the arithmetic of a month, kept apart from the database so it can be checked by hand.
 * Rules from NQ-01 Điều 3 (working week), Phụ lục B (3P pay, insurance) and the PIT law.
 */

/** Lương cơ sở since 01/07/2024; insurance is capped at 20 times it (Phụ lục B §1.2: 46,8 triệu). */
export const BASE_SALARY = 2_340_000;
export const INSURANCE_CAP = 20 * BASE_SALARY;
export const EMPLOYEE_RATES = { social: 0.08, health: 0.015, unemployment: 0.01 };
export const EMPLOYER_RATES = { social: 0.175, health: 0.03, unemployment: 0.01, union: 0.02 };
/** Law on social insurance: a month with 14 or more days not worked and unpaid carries no insurance. */
export const NO_INSURANCE_UNPAID_DAYS = 14;
export const PERSONAL_DEDUCTION = 15_500_000;
export const DEPENDANT_DEDUCTION = 6_200_000;
export const PIT_BRACKETS = [
  { upTo: 10_000_000, rate: 0.05, less: 0 },
  { upTo: 30_000_000, rate: 0.1, less: 500_000 },
  { upTo: 60_000_000, rate: 0.2, less: 3_500_000 },
  { upTo: 100_000_000, rate: 0.3, less: 9_500_000 },
  { upTo: Infinity, rate: 0.35, less: 14_500_000 },
];
/** Phụ lục B §1.2: pay during probation is at least 85 % of the position's pay. */
export const PROBATION_RATE = 0.85;
/** Labour Code art. 98: weekday, weekly rest day, public holiday. */
export const OT_RATES = { weekday: 1.5, weekend: 2, holiday: 3 };

/** What «Cấu hình tỷ lệ» may change; the defaults are the constants above, so an empty setting pays as before. */
export interface Rates {
  baseSalary: number; capTimes: number;
  empSocial: number; empHealth: number; empUnemployment: number;
  erSocial: number; erHealth: number; erUnemployment: number; erUnion: number;
  personalDeduction: number; dependantDeduction: number; probation: number;
  /** Share of the 2 % union fund sent up to the higher union (the rest is kept by the grassroots union). */
  unionUpShare: number;
  /** Member's union dues: a share of the insured pay, capped at a share of the base salary (Điều lệ Công đoàn). */
  empUnion: number; unionDueCap: number;
}
export const DEFAULT_RATES: Rates = {
  baseSalary: BASE_SALARY, capTimes: INSURANCE_CAP / BASE_SALARY,
  empSocial: EMPLOYEE_RATES.social, empHealth: EMPLOYEE_RATES.health, empUnemployment: EMPLOYEE_RATES.unemployment,
  erSocial: EMPLOYER_RATES.social, erHealth: EMPLOYER_RATES.health, erUnemployment: EMPLOYER_RATES.unemployment, erUnion: EMPLOYER_RATES.union,
  personalDeduction: PERSONAL_DEDUCTION, dependantDeduction: DEPENDANT_DEDUCTION, probation: PROBATION_RATE, unionUpShare: 1,
  empUnion: 0.01, unionDueCap: 0.1,
};

const iso = (d: Date) => d.toISOString().slice(0, 10);
const round = (n: number) => Math.round(n);
/** 0.015 → «1,5%», as the payslip has always printed it. */
const pct = (x: number) => `${String(Math.round(x * 10000) / 100).replace('.', ',')}%`;

/** Every day of a month, «yyyy-mm-dd». */
export function daysOf(month: string): string[] {
  const out: string[] = [];
  for (let d = new Date(`${month}-01T00:00:00Z`); iso(d).startsWith(month); d.setUTCDate(d.getUTCDate() + 1)) out.push(iso(d));
  return out;
}

/** NQ-01 Điều 3: a full day Monday to Friday, half a day on Saturday, nothing on Sunday or a holiday. */
export function dayWeight(day: string, holidays: ReadonlySet<string>): number {
  if (holidays.has(day)) return 0;
  const wd = new Date(`${day}T00:00:00Z`).getUTCDay();
  return wd === 0 ? 0 : wd === 6 ? 0.5 : 1;
}

export const standardDays = (month: string, holidays: ReadonlySet<string>) => daysOf(month).reduce((n, d) => n + dayWeight(d, holidays), 0);

export interface DayRequest { kind: 'ANNUAL_LEAVE' | 'SICK_LEAVE' | 'PAID_LEAVE' | 'UNPAID_LEAVE' | 'TRIP' | 'OVERTIME' | 'CORRECTION' | 'REMOTE'; fromDay: string; toDay: string; half: string | null; hours: number }

export interface Days { worked: number; trip: number; paidLeave: number; unpaidLeave: number; missing: number; otWeekday: number; otWeekend: number; otHoliday: number }

/**
 * One person's month. A day with a punch or an approved correction counts as worked, whatever the
 * hour (meeting 10/11: attendance is lenient); a trip counts as paid work; a half-day leave leaves the
 * other half to the punches. What is left of a working day is «missing», for the head to settle.
 */
export function daysWorked(month: string, holidays: ReadonlySet<string>, punched: ReadonlySet<string>, requests: DayRequest[], from?: string, until?: string): Days {
  const out: Days = { worked: 0, trip: 0, paidLeave: 0, unpaidLeave: 0, missing: 0, otWeekday: 0, otWeekend: 0, otHoliday: 0 };
  const covers = (r: DayRequest, d: string) => r.fromDay <= d && d <= r.toDay;
  for (const d of daysOf(month)) {
    if ((from && d < from) || (until && d > until)) continue;
    for (const r of requests.filter((x) => x.kind === 'OVERTIME' && x.fromDay === d)) {
      const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
      if (holidays.has(d)) out.otHoliday += r.hours;
      else if (wd === 0) out.otWeekend += r.hours;
      else out.otWeekday += r.hours;
    }
    const w = dayWeight(d, holidays);
    if (!w) continue;
    let left = w;
    const take = (n: number) => { const t = Math.min(n, left); left -= t; return t; };
    for (const r of requests.filter((x) => x.kind !== 'OVERTIME' && x.kind !== 'CORRECTION' && covers(x, d))) {
      const part = r.half && r.fromDay === r.toDay ? Math.min(0.5, w) : w;
      if (r.kind === 'TRIP') out.trip += take(part);
      else if (r.kind === 'REMOTE') out.worked += take(part);
      else if (r.kind === 'UNPAID_LEAVE') out.unpaidLeave += take(part);
      else out.paidLeave += take(part);
    }
    if (punched.has(d) || requests.some((r) => r.kind === 'CORRECTION' && covers(r, d))) out.worked += take(left);
    out.missing += left;
  }
  return out;
}

/** Phụ lục B §7: 12 days a year (15 for N1–N2), one more for every 3 full years served. */
export function leaveEntitlement(grade: string, joinedOn: string | null, year: number): number {
  const base = grade === 'N1' || grade === 'N2' ? 15 : 12;
  if (!joinedOn) return base;
  const years = year - Number(joinedOn.slice(0, 4)) - (joinedOn.slice(5) > '01-01' ? 1 : 0);
  return base + Math.max(0, Math.floor(years / 3));
}

export interface PayInput {
  month: string;
  standard: number;
  days: Days;
  /** P1 of the grade and step. */
  p1: number;
  /** Working days of the month spent on probation. */
  probationDays: number;
  allowances: { name: string; amount: number; insured: boolean; taxable: boolean }[];
  insured: boolean;
  /** Pays union dues; off unless HR ticks it on the pay profile, so nobody's pay changes by default. */
  unionMember?: boolean;
  dependants: number;
  /** P3 of the quarter just rated, paid with the first month of the next (Phụ lục B §8.2). */
  p3: { cycle: string; percent: number; rate: number } | null;
  adjustments: { label: string; amount: number; taxable: boolean }[];
}

export interface PayLine { key: string; label: string; amount: number; note?: string }
export interface Pay {
  gross: number; net: number; lines: PayLine[]; employer: number; taxable: number; pit: number; insurance: number;
  /** For the insurance and union sheets (BH-01, CĐ-01). */
  insured: { base: number; employee: { social: number; health: number; unemployment: number }; employer: { social: number; health: number; unemployment: number; union: number } };
}

export function pit(assessable: number): number {
  if (assessable <= 0) return 0;
  const b = PIT_BRACKETS.find((x) => assessable <= x.upTo)!;
  return round(assessable * b.rate - b.less);
}

/** One payslip. Every figure is rounded to the đồng where it is shown, and the totals add the rounded figures. */
export function payOf(i: PayInput, r: Rates = DEFAULT_RATES): Pay {
  const paid = Math.min(i.standard, i.days.worked + i.days.trip + i.days.paidLeave);
  const share = i.standard ? paid / i.standard : 0;
  const probation = Math.min(paid, i.probationDays);
  const p1 = round(i.standard ? (i.p1 / i.standard) * (paid - probation + probation * r.probation) : 0);
  const p2 = i.allowances.map((a) => ({ ...a, paid: round(a.amount * share) }));
  const hourly = i.standard ? i.p1 / i.standard / 8 : 0;
  const otHours = i.days.otWeekday + i.days.otWeekend + i.days.otHoliday;
  const ot = round(hourly * (i.days.otWeekday * OT_RATES.weekday + i.days.otWeekend * OT_RATES.weekend + i.days.otHoliday * OT_RATES.holiday));
  const p3 = i.p3 ? round(((i.p1 * i.p3.percent) / 100) * 3 * (i.p3.rate / 100)) : 0;
  const extra = i.adjustments.filter((a) => a.amount > 0);
  const deductions = i.adjustments.filter((a) => a.amount < 0);
  const gross = p1 + p2.reduce((s, a) => s + a.paid, 0) + ot + p3 + extra.reduce((s, a) => s + a.amount, 0);

  const base = Math.min(r.baseSalary * r.capTimes, i.p1 + i.allowances.filter((a) => a.insured).reduce((s, a) => s + a.amount, 0));
  const covered = i.insured && i.days.unpaidLeave + i.days.missing < NO_INSURANCE_UNPAID_DAYS;
  const ins = (rate: number) => (covered ? round(base * rate) : 0);
  const employee = { social: ins(r.empSocial), health: ins(r.empHealth), unemployment: ins(r.empUnemployment) };
  const insurance = employee.social + employee.health + employee.unemployment;
  const parts = { social: ins(r.erSocial), health: ins(r.erHealth), unemployment: ins(r.erUnemployment), union: ins(r.erUnion) };
  const employer = parts.social + parts.health + parts.unemployment + parts.union;

  // Only the normal-hour part of overtime is taxed (PIT law art. 4).
  const exempt = p2.filter((a) => !a.taxable).reduce((s, a) => s + a.paid, 0) + (ot - round(hourly * otHours)) + extra.filter((a) => !a.taxable).reduce((s, a) => s + a.amount, 0);
  const taxable = gross - exempt;
  const assessable = Math.max(0, taxable - insurance - r.personalDeduction - i.dependants * r.dependantDeduction);
  const tax = pit(assessable);
  const union = i.unionMember && covered ? Math.min(round(base * r.empUnion), round(r.baseSalary * r.unionDueCap)) : 0;
  const net = gross - insurance - tax - union + deductions.reduce((s, a) => s + a.amount, 0);

  const lines: PayLine[] = [
    { key: 'p1', label: 'Lương vị trí (P1)', amount: p1, note: `${paid}/${i.standard} công${probation ? `, ${probation} công thử việc ${pct(r.probation)}` : ''}` },
    ...p2.map((a) => ({ key: 'p2', label: a.name, amount: a.paid })),
    ...(ot ? [{ key: 'ot', label: 'Làm thêm giờ', amount: ot, note: `${otHours} giờ` }] : []),
    ...(i.p3 ? [{ key: 'p3', label: `Lương hiệu quả (P3) ${i.p3.cycle}`, amount: p3, note: `${i.p3.percent}% P1 × 3 tháng × ${i.p3.rate}%` }] : []),
    ...extra.map((a) => ({ key: 'extra', label: a.label, amount: a.amount })),
    { key: 'gross', label: 'Tổng thu nhập', amount: gross },
    { key: 'social', label: `BHXH ${pct(r.empSocial)}`, amount: -employee.social },
    { key: 'health', label: `BHYT ${pct(r.empHealth)}`, amount: -employee.health },
    { key: 'unemployment', label: `BHTN ${pct(r.empUnemployment)}`, amount: -employee.unemployment },
    { key: 'pit', label: 'Thuế thu nhập cá nhân', amount: -tax, note: `Thu nhập tính thuế ${assessable.toLocaleString('vi-VN')}` },
    ...(union ? [{ key: 'union', label: 'Đoàn phí công đoàn', amount: -union, note: pct(r.empUnion) }] : []),
    ...deductions.map((a) => ({ key: 'deduct', label: a.label, amount: a.amount })),
    { key: 'net', label: 'Thực lĩnh', amount: net },
  ];
  // `-0` from a zero deduction would print as «-0 đ».
  return { gross, net, lines: lines.map((l) => ({ ...l, amount: l.amount || 0 })), employer, taxable, pit: tax, insurance, insured: { base: covered ? base : 0, employee, employer: parts } };
}
