/** The arithmetic of PM-05/PM-06, free of the database so it can be tested on its own. Dates are «yyyy-mm-dd». */
import type { WorkCalendar } from './calendar';


export interface PlanTask {
  id: string;
  startsOn: string | null;
  endsOn: string | null;
  weight: number | null;
  milestone: boolean;
}

const DAY = 86_400_000;
const toTime = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
export const toDay = (t: number) => new Date(t).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => toDay(toTime(d) + n * DAY);
/** First day of plan month Tn, T1 being the month that starts on `t1` (spec 7.1: T1 plus n − 1 calendar months). */
export function monthStart(t1: string, n: number): string {
  const [y, m, d] = t1.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1 + n - 1, d)).toISOString().slice(0, 10);
}
/** Last day of Tn: the day before T(n+1) starts. */
export const monthEnd = (t1: string, n: number) => addDays(monthStart(t1, n + 1), -1);
/** Which plan month a day falls in; 0 or less before T1. */
export function monthOf(t1: string, d: string): number {
  let n = Math.floor(daysBetween(t1, d) / 31) + 1;
  while (monthStart(t1, n + 1) <= d) n++;
  while (n > 1 && monthStart(t1, n) > d) n--;
  return d < t1 ? 0 : n;
}
export const daysBetween = (a: string, b: string) => Math.round((toTime(b) - toTime(a)) / DAY);

export const dated = <T extends PlanTask>(t: T): t is T & { startsOn: string; endsOn: string } => !!t.startsOn && !!t.endsOn;
const length = (t: { startsOn: string; endsOn: string }) => daysBetween(t.startsOn, t.endsOn) + 1;

/** A milestone marks a date and carries no work, so it never moves the S-curve. */
export const weightOf = (t: PlanTask) => (t.milestone || !dated(t) ? 0 : t.weight ?? length(t));

/** Share of a task that should be done by the end of `day`, assuming even work across its days. */
export function plannedPercent(t: PlanTask, day: string): number {
  if (!dated(t)) return 0;
  if (day < t.startsOn) return 0;
  if (day >= t.endsOn) return 100;
  return Math.round(((daysBetween(t.startsOn, day) + 1) / length(t)) * 100);
}

/** Ids in an order where every predecessor comes first; throws on a loop, naming one task in it. */
export function topoOrder(tasks: { id: string; predecessors: string[] }[]): string[] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const state = new Map<string, 'visiting' | 'done'>();
  const out: string[] = [];
  const visit = (id: string) => {
    if (state.get(id) === 'done') return;
    if (state.get(id) === 'visiting') throw new PlanLoopError(id);
    state.set(id, 'visiting');
    for (const p of byId.get(id)?.predecessors ?? []) if (byId.has(p)) visit(p);
    state.set(id, 'done');
    out.push(id);
  };
  for (const t of tasks) visit(t.id);
  return out;
}

export class PlanLoopError extends Error {
  constructor(readonly taskId: string) {
    super('loop');
  }
}

export type LinkType = 'FS' | 'SS' | 'FF' | 'SF';
export const LINK_TYPES: LinkType[] = ['FS', 'SS', 'FF', 'SF'];

/** A predecessor link, MS Project style; `lag` in working days, negative for a lead. */
export interface Link {
  id: string;
  type: LinkType;
  lag: number;
}

/** One line as the scheduler sees it. Summary lines are left out; they span their children. */
export interface SchedLine {
  id: string;
  /** Working days; 0 for a milestone; null when nobody has said yet. */
  duration: number | null;
  milestone: boolean;
  /** MS Project «start no earlier than». */
  constraintOn: string | null;
  links: Link[];
  actualStart: string | null;
  actualFinish: string | null;
  /** Working days the site says are left, counted from `remainingFrom` (the day after the report's week). */
  remaining?: number | null;
  remainingFrom?: string | null;
}

export interface Scheduled {
  startsOn: string;
  endsOn: string;
  /** Working days it can slip without moving the project finish. */
  float: number;
  critical: boolean;
}

/**
 * The MS Project forward and backward pass over FS/SS/FF/SF links with lags, in working days of
 * `cal`. A line starts at the latest of its constraint and what its links allow; actual dates, once
 * entered, override the plan. A line with no duration, or nothing to start from, stays unscheduled,
 * and so do lines that wait on it.
 */
export function schedule(lines: SchedLine[], cal: WorkCalendar): Map<string, Scheduled> {
  const byId = new Map(lines.map((l) => [l.id, l]));
  const linksOf = (l: SchedLine) => l.links.filter((k) => byId.has(k.id) && k.id !== l.id);
  const order = topoOrder(lines.map((l) => ({ id: l.id, predecessors: linksOf(l).map((k) => k.id) })));
  const span = (l: SchedLine) => (l.milestone ? 0 : l.duration ?? 0);
  const early = new Map<string, { s: string; f: string }>();

  for (const id of order) {
    const l = byId.get(id)!;
    const d = span(l);
    if (l.actualStart) {
      // MS Project's remaining duration: what the site says is left moves the finish, not the % typed.
      const told = !l.actualFinish && l.remaining && l.remainingFrom ? cal.add(l.remainingFrom, l.remaining - 1) : null;
      const f = l.actualFinish ?? told ?? (d ? cal.add(l.actualStart, d - 1) : l.actualStart);
      early.set(id, { s: l.actualStart, f: f < l.actualStart ? l.actualStart : f });
      continue;
    }
    if (l.duration === null && !l.milestone) continue;
    const starts: string[] = [];
    if (l.constraintOn) starts.push(cal.next(l.constraintOn));
    let blocked = false;
    for (const k of linksOf(l)) {
      const p = early.get(k.id);
      if (!p) {
        blocked = true;
        break;
      }
      if (k.type === 'FS') starts.push(d ? cal.add(p.f, 1 + k.lag) : cal.add(p.f, k.lag));
      else if (k.type === 'SS') starts.push(cal.add(p.s, k.lag));
      else {
        const f = cal.add(k.type === 'FF' ? p.f : p.s, k.lag);
        starts.push(d ? cal.add(f, -(d - 1)) : f);
      }
    }
    if (blocked || !starts.length) continue;
    const s = cal.next(starts.reduce((m, x) => (x > m ? x : m)));
    early.set(id, { s, f: d ? cal.add(s, d - 1) : s });
  }

  const finish = [...early.values()].reduce((m, e) => (e.f > m ? e.f : m), '0000-00-00');
  const successors = new Map<string, { id: string; link: Link }[]>();
  for (const l of lines) for (const k of linksOf(l)) successors.set(k.id, [...(successors.get(k.id) ?? []), { id: l.id, link: k }]);
  const late = new Map<string, { s: string; f: string }>();
  for (const id of [...order].reverse()) {
    if (!early.has(id)) continue;
    const d = span(byId.get(id)!);
    const toFinish = (s: string) => (d ? cal.add(s, d - 1) : s);
    let lf = finish;
    for (const { id: sid, link } of successors.get(id) ?? []) {
      const ls = late.get(sid);
      if (!ls) continue;
      const sd = span(byId.get(sid)!);
      const bound =
        link.type === 'FS' ? (sd ? cal.add(ls.s, -(1 + link.lag)) : cal.add(ls.s, -link.lag))
        : link.type === 'SS' ? toFinish(cal.add(ls.s, -link.lag))
        : link.type === 'FF' ? cal.add(ls.f, -link.lag)
        : toFinish(cal.add(ls.f, -link.lag));
      if (bound < lf) lf = bound;
    }
    late.set(id, { s: d ? cal.add(lf, -(d - 1)) : lf, f: lf });
  }

  const out = new Map<string, Scheduled>();
  for (const [id, e] of early) {
    const float = cal.diff(e.f, late.get(id)!.f);
    out.set(id, { startsOn: e.s, endsOn: e.f, float, critical: float <= 0 && !byId.get(id)!.actualFinish });
  }
  return out;
}

export interface Reading {
  taskId: string;
  weekOf: string;
  percent: number;
}

/** The latest figure entered for each task on or before `day`. */
function actualAt(readings: Reading[], day: string): Map<string, number> {
  const best = new Map<string, Reading>();
  for (const r of readings) {
    if (r.weekOf > day) continue;
    const cur = best.get(r.taskId);
    if (!cur || r.weekOf > cur.weekOf) best.set(r.taskId, r);
  }
  return new Map([...best].map(([id, r]) => [id, r.percent]));
}

/** Monday of the week holding `day`. */
export function weekOf(day: string): string {
  const dow = new Date(toTime(day)).getUTCDay();
  return addDays(day, -((dow + 6) % 7));
}

export interface CurvePoint {
  week: string;
  planned: number;
  /** Null for weeks still to come. */
  actual: number | null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Weighted plan and actual % at the end of every week the plan spans (PM-05 output «S-curve»). */
export function sCurve(plan: PlanTask[], actualTasks: PlanTask[], readings: Reading[], today: string): CurvePoint[] {
  const live = plan.filter((t) => weightOf(t) > 0);
  const total = live.reduce((s, t) => s + weightOf(t), 0);
  if (!total) return [];
  const first = live.reduce((m, t) => (t.startsOn! < m ? t.startsOn! : m), '9999-12-31');
  const last = live.reduce((m, t) => (t.endsOn! > m ? t.endsOn! : m), '0000-00-00');
  const weights = actualTasks.filter((t) => weightOf(t) > 0);
  const actualTotal = weights.reduce((s, t) => s + weightOf(t), 0) || 1;
  const points: CurvePoint[] = [];
  for (let w = weekOf(first); w <= last; w = addDays(w, 7)) {
    const end = addDays(w, 6);
    const planned = live.reduce((s, t) => s + weightOf(t) * plannedPercent(t, end), 0) / total;
    let actual: number | null = null;
    if (w <= today) {
      const done = actualAt(readings, w);
      actual = round1(weights.reduce((s, t) => s + weightOf(t) * (done.get(t.id) ?? 0), 0) / actualTotal);
    }
    points.push({ week: w, planned: round1(planned), actual });
  }
  return points;
}

/**
 * Plan % and actual % for the whole project today, and the finish date at the pace so far. `finish`
 * is the critical-path finish when known: links can push the end past every line's own end date.
 */
export function forecast(plan: PlanTask[], progress: Map<string, number>, today: string, finishAt?: string) {
  const live = plan.filter((t) => weightOf(t) > 0);
  const total = live.reduce((s, t) => s + weightOf(t), 0);
  if (!total) return null;
  const planned = live.reduce((s, t) => s + weightOf(t) * plannedPercent(t, today), 0) / total;
  const actual = live.reduce((s, t) => s + weightOf(t) * (progress.get(t.id) ?? 0), 0) / total;
  const start = live.reduce((m, t) => (t.startsOn! < m ? t.startsOn! : m), '9999-12-31');
  const own = live.reduce((m, t) => (t.endsOn! > m ? t.endsOn! : m), '0000-00-00');
  const finish = finishAt && finishAt > own ? finishAt : own;
  // Schedule performance: work done over work planned by now. Below 1% planned the ratio is noise (25 for 0.4 over 0.016), so there is no pace yet.
  const spi = planned >= 1 ? actual / planned : null;
  const forecastFinish = spi && spi < 1 ? addDays(start, Math.ceil((daysBetween(start, finish) + 1) / spi) - 1) : finish;
  return { planned: round1(planned), actual: round1(actual), spi: spi === null ? null : Math.round(spi * 100) / 100, finish, forecastFinish: spi === 0 ? null : forecastFinish };
}

/**
 * Phụ lục E QT-DA-06: «sai lệch tiến độ ≤ 5%». A task more than this many points behind its plan
 * is flagged as late.
 */
export const LATE_POINTS = 5;

export type TaskState = 'undated' | 'notStarted' | 'onTrack' | 'late' | 'done';

export function stateOf(t: PlanTask, progress: number, today: string): TaskState {
  if (!dated(t)) return 'undated';
  if (progress >= 100) return 'done';
  const due = plannedPercent(t, today);
  if (due - progress > LATE_POINTS) return 'late';
  return today < t.startsOn ? 'notStarted' : 'onTrack';
}

/**
 * The dates progress is measured against: the newest baseline's, as in MS Project. Against the
 * working plan a slip moves the plan along with it and never shows. Lines added since use their own.
 */
export function measured<T extends PlanTask>(baseline: ReadonlyMap<string, PlanTask>, t: T): T {
  const b = baseline.get(t.id);
  return b && dated(b) ? { ...t, startsOn: b.startsOn, endsOn: b.endsOn } : t;
}

/** The tasks running in `month` («yyyy-mm») and the % each should reach by its last day, measured by `against`. */
export function monthSlice<T extends PlanTask>(tasks: T[], month: string, against: (t: T) => PlanTask = (t) => t): { task: T; target: number; startsBefore: boolean }[] {
  const first = `${month}-01`;
  const last = addDays(addDays(first, 32).slice(0, 8) + '01', -1);
  return tasks
    .filter(dated)
    .filter((t) => t.startsOn <= last && t.endsOn >= first)
    .map((t) => ({ task: t, target: plannedPercent(against(t), last), startsBefore: t.startsOn < first }));
}

/**
 * Where a «start no earlier than» date goes when T1 moves (spec 3.2): the same plan month and the same
 * day in it, a month end staying a month end. Days before T1 are not plan-month dates (phase A) and stay.
 */
export function shiftDate(d: string, oldT1: string, newT1: string): string {
  if (d < oldT1) return d;
  const n = monthOf(oldT1, d);
  if (d === monthEnd(oldT1, n)) return monthEnd(newT1, n);
  const moved = addDays(monthStart(newT1, n), daysBetween(monthStart(oldT1, n), d));
  return moved > monthEnd(newT1, n) ? monthEnd(newT1, n) : moved;
}
