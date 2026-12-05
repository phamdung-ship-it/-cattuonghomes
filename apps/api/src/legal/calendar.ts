/**
 * The compliance calendar of CTG One (SCR-P05-03 «Lịch tuân thủ»): a duty carries one or more schedules, each a cycle and
 * a due-date rule; every period a schedule covers becomes a period row, keyed by its period code so a weekly, a monthly
 * and a quarterly schedule of the same report never collide. Dates are calendar days (yyyy-mm-dd, UTC) — a due date is
 * a day, not an instant, so no local time zone is involved.
 */

export type Cycle = 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'HALF_YEARLY' | 'YEARLY' | 'ONCE' | 'IRREGULAR';
export const CYCLES: Record<Cycle, string> = {
  ONCE: 'Một lần', WEEKLY: 'Hằng tuần', MONTHLY: 'Hằng tháng', QUARTERLY: 'Hằng quý', HALF_YEARLY: 'Nửa năm', YEARLY: 'Hằng năm', IRREGULAR: 'Bất thường',
};

export interface Schedule {
  code: string;
  cycle: Cycle;
  /** ONCE: the due date itself. */
  fixedDate?: string | null;
  /** «Day d of the m-th month after the period»: d = dueDay, m = monthsAfter (0 = the period's last month). */
  dueDay?: number | null;
  monthsAfter?: number | null;
  /** Otherwise: n days after the period ends. */
  daysAfter?: number | null;
  from?: string | null;
  to?: string | null;
  remindBefore?: number[];
  internalLeadDays?: number;
  /** Only these periods of the year (quarters 1–4, halves 1–2, months 1–12); empty = every period. */
  onlyPeriods?: number[];
  formName?: string;
}

export interface Period { key: string; start: string; end: string }

/** Reminders 10 and 5 days ahead by default (CTG One, 17/11/2026). */
export const DEFAULT_REMIND = [10, 5];
/** How far ahead periods are opened, enough for the furthest reminder and for the owner to see what is coming. */
export const LOOKAHEAD: Record<Cycle, number> = { WEEKLY: 35, MONTHLY: 100, QUARTERLY: 200, HALF_YEARLY: 380, YEARLY: 400, ONCE: 3650, IRREGULAR: 0 };
/** Never back-fill more than two years even if «from» lies further back: hundreds of phantom late periods help nobody. */
export const BACKFILL_DAYS = 731;

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const iso = (x: Date) => x.toISOString().slice(0, 10);
const p2 = (n: number) => String(n).padStart(2, '0');
const lastDay = (y: number, m0: number) => new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();
export const plusDays = (s: string, n: number) => iso(new Date(d(s).getTime() + n * 864e5));
export const daysBetween = (from: string, to: string) => Math.round((d(to).getTime() - d(from).getTime()) / 864e5);

function isoWeek(x: Date) {
  const t = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  const jan1 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return { year: t.getUTCFullYear(), week: Math.ceil(((t.getTime() - jan1.getTime()) / 864e5 + 1) / 7) };
}

/** The period of a cycle that contains a day. */
export function periodOf(cycle: Cycle, on: string): Period {
  const x = d(on);
  const y = x.getUTCFullYear();
  const m = x.getUTCMonth();
  switch (cycle) {
    case 'WEEKLY': {
      const start = plusDays(on, 1 - (x.getUTCDay() || 7));
      const w = isoWeek(x);
      return { key: `${w.year}-W${p2(w.week)}`, start, end: plusDays(start, 6) };
    }
    case 'MONTHLY':
      return { key: `${y}-M${p2(m + 1)}`, start: `${y}-${p2(m + 1)}-01`, end: `${y}-${p2(m + 1)}-${p2(lastDay(y, m))}` };
    case 'QUARTERLY': {
      const q = Math.floor(m / 3);
      return { key: `${y}-Q${q + 1}`, start: `${y}-${p2(q * 3 + 1)}-01`, end: `${y}-${p2(q * 3 + 3)}-${p2(lastDay(y, q * 3 + 2))}` };
    }
    case 'HALF_YEARLY': {
      const h = m < 6 ? 0 : 1;
      return { key: `${y}-H${h + 1}`, start: `${y}-${p2(h * 6 + 1)}-01`, end: `${y}-${p2(h * 6 + 6)}-${p2(lastDay(y, h * 6 + 5))}` };
    }
    case 'YEARLY':
      return { key: `${y}`, start: `${y}-01-01`, end: `${y}-12-31` };
    default:
      return { key: on, start: on, end: on };
  }
}

/**
 * The due date of a period: the fixed date of a one-off; day `dueDay` of the month `monthsAfter` months after the
 * period's last month («ngày 15 tháng sau kỳ» = 15 / 1, «31/3 năm sau» for a year = 31 / 3); otherwise the period's end
 * plus `daysAfter`. Day 31 in a 30-day month falls back to the month's last day instead of spilling over.
 */
export function dueOf(s: Schedule, p: Period): string {
  if (s.cycle === 'ONCE' && s.fixedDate) return s.fixedDate;
  if (s.dueDay) {
    const end = d(p.end);
    const t = end.getUTCMonth() + (s.monthsAfter ?? 0);
    const y = end.getUTCFullYear() + Math.floor(t / 12);
    const m0 = ((t % 12) + 12) % 12;
    return `${y}-${p2(m0 + 1)}-${p2(Math.min(s.dueDay, lastDay(y, m0)))}`;
  }
  return plusDays(p.end, s.daysAfter ?? 0);
}

/** The period's number within its year (H2 → 2, Q3 → 3, M07 → 7); weeks, years and one-offs have none. */
export function numberInYear(cycle: Cycle, p: Period): number | null {
  const month = Number(p.start.slice(5, 7));
  if (cycle === 'HALF_YEARLY') return month <= 6 ? 1 : 2;
  if (cycle === 'QUARTERLY') return Math.floor((month - 1) / 3) + 1;
  if (cycle === 'MONTHLY') return month;
  return null;
}

/** The periods (with due dates) of a schedule from the one containing `from` to the last one due by `to`. Irregular: none. */
export function periodsOf(s: Schedule, from: string, to: string): (Period & { due: string })[] {
  if (s.cycle === 'IRREGULAR') return [];
  if (s.cycle === 'ONCE') return s.fixedDate ? [{ key: s.fixedDate, start: s.fixedDate, end: s.fixedDate, due: s.fixedDate }] : [];
  const out: (Period & { due: string })[] = [];
  let p = periodOf(s.cycle, from);
  for (let i = 0; i < 400; i++) {
    if (s.to && p.start > s.to) break;
    const due = dueOf(s, p);
    if (due > to) break;
    const n = s.onlyPeriods?.length ? numberInYear(s.cycle, p) : null;
    if (n === null || s.onlyPeriods!.includes(n)) out.push({ ...p, due });
    p = periodOf(s.cycle, plusDays(p.end, 1));
  }
  return out;
}

/** The periods to open today: from the schedule's start (at most two years back) to its look-ahead. */
export function periodsToOpen(s: Schedule, today: string): (Period & { due: string })[] {
  const floor = plusDays(today, -BACKFILL_DAYS);
  const from = s.from && s.from > floor ? s.from : s.from ? floor : today;
  return periodsOf(s, from, plusDays(today, LOOKAHEAD[s.cycle]));
}

/**
 * The reminder step a period has reached: BEFORE_n for the smallest mark reached (the due day included), then LATE_k
 * on the first day late and every `repeat` days after. A run that missed a day still catches the open step; each step
 * goes out once (reminder log). Null before the first mark.
 */
export function reminderStep(due: string, today: string, before: number[], repeat = 3): string | null {
  const left = daysBetween(today, due);
  if (left < 0) {
    const step = Math.max(1, repeat);
    return `LATE_${1 + step * Math.floor((-left - 1) / step)}`;
  }
  const mark = [...new Set(before.filter((x) => x > 0))].sort((a, b) => a - b).find((x) => left <= x);
  return mark ? `BEFORE_${mark}` : null;
}

/** Checks a schedule from the screen; a wrong one is refused with a sentence the user can act on, never guessed. */
export function scheduleError(s: Schedule, n: number): string | null {
  if (!(s.cycle in CYCLES)) return `Lịch ${n}: chu kỳ không hợp lệ.`;
  if (s.cycle === 'ONCE') return s.fixedDate ? null : `Lịch ${n}: nộp một lần phải có ngày hạn.`;
  if (s.cycle === 'IRREGULAR') return null;
  if (!s.dueDay && (s.daysAfter === null || s.daysAfter === undefined)) return `Lịch ${n}: chưa có cách tính hạn nộp.`;
  if (s.dueDay && (s.dueDay < 1 || s.dueDay > 31)) return `Lịch ${n}: ngày hạn phải từ 1 đến 31.`;
  return null;
}

/** «Ngày 15 tháng thứ 1 sau kỳ», «5 ngày sau cuối kỳ», the date of a one-off. */
export function dueRuleText(s: Schedule): string {
  if (s.cycle === 'ONCE') return s.fixedDate ? s.fixedDate.split('-').reverse().join('/') : '';
  if (s.dueDay) return `Ngày ${s.dueDay} ${s.monthsAfter ? `tháng thứ ${s.monthsAfter} sau kỳ` : 'cùng tháng cuối kỳ'}`;
  return `${s.daysAfter ?? 0} ngày sau ${s.cycle === 'IRREGULAR' ? 'sự kiện' : 'cuối kỳ'}`;
}
