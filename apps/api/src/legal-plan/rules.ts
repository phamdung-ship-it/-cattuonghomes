import type { WorkCalendar } from '../schedule/calendar';

/** The Khối's seven project phases (MD-03); a legal step sits in one. */
export const LEGAL_PHASES = [
  { code: 'GD1', name: 'Hình thành dự án' },
  { code: 'GD2', name: 'Đất đai – GPMB' },
  { code: 'GD3', name: 'Chuẩn bị đầu tư xây dựng' },
  { code: 'GD4', name: 'Thực hiện đầu tư' },
  { code: 'GD5', name: 'Kinh doanh NOXH' },
  { code: 'GD6', name: 'Hoàn thành – bàn giao – vận hành' },
  { code: 'GD7', name: 'Quản trị chung' },
] as const;
export const PHASE_CODES = LEGAL_PHASES.map((p) => p.code);

export const ISSUE_KINDS: Record<string, string> = {
  HO_SO: 'Hồ sơ chưa đủ / chưa đạt',
  CO_QUAN: 'Chờ cơ quan giải quyết',
  BO_SUNG: 'Cơ quan yêu cầu bổ sung, sửa đổi',
  QUY_DINH: 'Vướng quy định / chưa rõ thẩm quyền',
  GPMB: 'Bồi thường, GPMB (người dân)',
  TAI_CHINH: 'Tài chính, nghĩa vụ nộp tiền',
  NOI_BO: 'Phối hợp nội bộ, chờ phê duyệt',
  KY_THUAT: 'Thiết kế, kỹ thuật',
  KHAC: 'Khác',
};

export const DOC_KINDS: Record<string, string> = {
  CONG_VAN: 'Công văn', TO_TRINH: 'Tờ trình', DON: 'Đơn đề nghị', QUYET_DINH: 'Quyết định', THONG_BAO: 'Thông báo', BIEN_BAN: 'Biên bản',
  BAO_CAO: 'Báo cáo', KE_HOACH: 'Kế hoạch', HOP_DONG: 'Hợp đồng', GIAY_MOI: 'Giấy mời', KHAC: 'Văn bản khác',
};

export type StepStatus = 'TODO' | 'PREPARING' | 'FILED' | 'DONE' | 'SKIPPED';
export const OPEN: readonly StepStatus[] = ['TODO', 'PREPARING', 'FILED'];
export const isOpen = (s: StepStatus) => OPEN.includes(s);
const ACTIVE: readonly StepStatus[] = ['PREPARING', 'FILED'];

/** Paper states: on file, past due, due today, due within `SOON` days, missing. Only required papers go overdue. */
export type ItemState = 'HAVE' | 'OVERDUE' | 'TODAY' | 'SOON' | 'MISSING';
export const SOON = 7;

export type Day = string;
const utc = (d: Day) => Date.parse(`${d}T00:00:00Z`);
export const daysBetween = (a: Day, b: Day) => Math.round((utc(b) - utc(a)) / 86_400_000);
export const plusDays = (d: Day, n: number): Day => new Date(utc(d) + n * 86_400_000).toISOString().slice(0, 10);
const maxDay = (...ds: (Day | null | undefined)[]) => ds.filter((d): d is Day => !!d).sort().at(-1) ?? null;

/** Calendar days, or working days (weekends and holidays skipped) counted after `from`. */
export function addDays(from: Day, n: number, workdays: boolean, cal: WorkCalendar): Day {
  if (!workdays) return plusDays(from, Math.max(n, 0));
  let d = from;
  for (let left = n; left > 0; ) {
    d = plusDays(d, 1);
    if (cal.isWork(d)) left--;
  }
  return d;
}

export interface PlanStep {
  id: string;
  status: StepStatus;
  sortOrder: number;
  fixed: boolean;
  prepDays: number;
  procDays: number;
  workdays: boolean;
  planStart: Day | null;
  planSubmit: Day | null;
  planEnd: Day | null;
  actualStart: Day | null;
  actualSubmit: Day | null;
  actualEnd: Day | null;
  deps: string[];
}

/**
 * «Lập kế hoạch» (PLAN, from `start`), «Cập nhật theo thực tế» (ACTUAL, from today) and the push after a date moved
 * later (PUSH, never earlier). Open steps that are not fixed get start = after every step before has its result,
 * filing = start + preparation, result = filing + the authority's time. Done, skipped and fixed steps keep their dates.
 * Returns the steps whose dates changed.
 */
export function schedule(steps: readonly PlanStep[], mode: 'PLAN' | 'ACTUAL' | 'PUSH', start: Day | null, today: Day, cal: WorkCalendar) {
  const byId = new Map(steps.map((s) => [s.id, { ...s }]));
  const changed = new Set<string>();
  const order = [...byId.values()].sort((a, b) => a.sortOrder - b.sortOrder);
  // The graph has no cycle (deps are refused when they would make one), so this settles; the cap guards bad data.
  for (let round = 0; round < 200; round++) {
    let moved = false;
    for (const s of order) {
      if (s.fixed || !isOpen(s.status)) continue;
      const before = s.deps.map((d) => byId.get(d)).filter((p) => p && p.status !== 'SKIPPED');
      const depEnd = maxDay(...before.map((p) => p!.actualEnd ?? p!.planEnd));
      const afterDeps = depEnd ? plusDays(depEnd, 1) : null;
      let es: Day | null;
      if (mode === 'PLAN') es = s.status !== 'TODO' && s.actualStart ? s.actualStart : maxDay(start, afterDeps);
      else if (mode === 'ACTUAL') es = s.status === 'TODO' ? maxDay(today, afterDeps) : s.actualStart ?? s.planStart ?? today;
      else es = s.planStart ? maxDay(s.planStart, afterDeps) : null;
      if (!es) continue;
      let sub = s.actualSubmit ?? addDays(es, s.prepDays, s.workdays, cal);
      if (mode === 'ACTUAL' && !s.actualSubmit && s.status !== 'TODO' && sub < today) sub = today;
      let end = addDays(sub, s.procDays, s.workdays, cal);
      if (mode === 'PUSH') {
        sub = maxDay(sub, s.planSubmit)!;
        end = maxDay(end, s.planEnd)!;
      }
      if (es !== s.planStart || sub !== s.planSubmit || end !== s.planEnd) {
        Object.assign(s, { planStart: es, planSubmit: sub, planEnd: end });
        changed.add(s.id);
        moved = true;
      }
    }
    if (!moved) break;
  }
  return [...changed].map((id) => byId.get(id)!);
}

/** True when making `stepId` wait on `deps` would close a loop. */
export function makesCycle(allDeps: ReadonlyMap<string, readonly string[]>, stepId: string, deps: readonly string[]): boolean {
  const seen = new Set<string>();
  const stack = [...deps];
  while (stack.length) {
    const id = stack.pop()!;
    if (id === stepId) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(allDeps.get(id) ?? []));
  }
  return false;
}

export interface ItemIn { required: boolean; done: boolean; files: number; refText: string; dueOn: Day | null; notApplicable: boolean }
export interface StepIn { status: StepStatus; planEnd: Day | null }

/** A paper is due by its own date, else with the step's planned result; a done or skipped step owes nothing. */
export function itemFacts(i: ItemIn, s: StepIn, today: Day) {
  const closed = s.status === 'DONE' || s.status === 'SKIPPED';
  const due = closed ? null : i.dueOn ?? s.planEnd;
  const ok = i.done || i.files > 0;
  const state: ItemState = ok ? 'HAVE'
    : !i.required || !due ? 'MISSING'
    : due < today ? 'OVERDUE'
    : due === today ? 'TODAY'
    : due <= plusDays(today, SOON) ? 'SOON'
    : 'MISSING';
  return { due, ok, state, late: state === 'OVERDUE' ? daysBetween(due!, today) : 0, listed: !i.notApplicable && s.status !== 'SKIPPED' };
}

export interface StepFactsIn extends StepIn { baselineEnd: Day | null }
export interface ItemFacts { kind: 'DRAFT' | 'INPUT' | 'RESULT'; required: boolean; ok: boolean; state: ItemState; listed: boolean }

/**
 * What a step's row shows: papers required (on file), results, overdue papers, and how late it is: past its planned
 * result (OVERDUE) or planned later than its baseline (SLIPPED).
 */
export function stepFacts(s: StepFactsIn, items: readonly ItemFacts[], today: Day) {
  const open = isOpen(s.status);
  const L = items.filter((i) => i.listed);
  const slip = s.planEnd && s.baselineEnd ? daysBetween(s.baselineEnd, s.planEnd) : 0;
  const lateKind = !open ? null : s.planEnd && s.planEnd < today ? 'OVERDUE' as const : s.baselineEnd && s.planEnd && s.planEnd > s.baselineEnd ? 'SLIPPED' as const : null;
  return {
    open,
    reqN: L.filter((i) => i.required).length,
    reqOk: L.filter((i) => i.required && i.ok).length,
    resN: L.filter((i) => i.kind === 'RESULT').length,
    resOk: L.filter((i) => i.kind === 'RESULT' && i.ok).length,
    overdueN: L.filter((i) => i.state === 'OVERDUE').length,
    missingN: L.filter((i) => i.required && !i.ok).length,
    slip,
    late: lateKind === 'OVERDUE' ? daysBetween(s.planEnd!, today) : lateKind === 'SLIPPED' ? slip : 0,
    lateKind,
  };
}

export interface FactStep {
  id: string; name: string; phase: string; status: StepStatus; sortOrder: number; agency: string; owner: string | null; sheet: string | null;
  planStart: Day | null; planSubmit: Day | null; planEnd: Day | null; baselineEnd: Day | null; actualSubmit: Day | null;
  issueKind: string | null; issueText: string; issueSince: Day | null; deps: string[];
  open: boolean; reqN: number; reqOk: number; overdueN: number; missingN: number; slip: number; late: number; lateKind: 'OVERDUE' | 'SLIPPED' | null;
}
export interface FactItem { id: string; stepId: string; name: string; required: boolean; ok: boolean; state: ItemState; late: number; due: Day | null; listed: boolean; issueKind: string | null; issueText: string; supplement: boolean }

const late = (s: FactStep) => s.open && s.late > 0;
const brief = (s: FactStep) => ({
  id: s.id, name: s.name, phase: s.phase, status: s.status, planStart: s.planStart, planSubmit: s.planSubmit, planEnd: s.planEnd, baselineEnd: s.baselineEnd,
  slip: s.slip, late: s.late, lateKind: s.lateKind, reqN: s.reqN, reqOk: s.reqOk, owner: s.owner,
});

/** SCR-T5-22: where the project stands legally, as the customer's overview computes it. */
export function overview(steps: readonly FactStep[], items: readonly FactItem[], today: Day, pendingExtensions: number, drafts: { id: string; stepId: string | null; subject: string }[]) {
  const counted = steps.filter((s) => s.status !== 'SKIPPED');
  const done = counted.filter((s) => s.status === 'DONE').length;
  const lateSteps = counted.filter(late);
  const ends = counted.map((s) => s.planEnd).filter((d): d is Day => !!d).sort();
  const listed = items.filter((i) => i.listed);
  const anyDue = listed.some((i) => i.state === 'OVERDUE' || i.state === 'SOON' || i.state === 'TODAY');
  const status = !ends.length ? 'UNPLANNED' : lateSteps.length ? 'LATE' : anyDue ? 'WATCH' : 'ON_TRACK';
  const phases = LEGAL_PHASES.map((p) => {
    const L = counted.filter((s) => s.phase === p.code);
    return { code: p.code, name: p.name, total: L.length, done: L.filter((s) => s.status === 'DONE').length, active: L.filter((s) => ACTIVE.includes(s.status)).length, late: L.filter(late).length };
  }).filter((p) => p.total > 0);
  const byId = new Map(steps.map((s) => [s.id, s]));
  const problems = [
    ...listed.filter((i) => i.state === 'OVERDUE').map((i) => {
      const s = byId.get(i.stepId)!;
      return { kind: i.issueKind ?? 'NONE', label: i.issueKind ? ISSUE_KINDS[i.issueKind] ?? 'Khác' : 'Chưa ghi nguyên nhân', manual: !!i.issueKind, stepId: s.id, step: s.name, itemId: i.id,
        text: i.issueText || `Hồ sơ «${i.name}» quá hạn ${i.late} ngày`, since: i.due, late: i.late, slip: s.slip, owner: s.owner };
    }),
    ...steps.filter((s) => s.open && s.lateKind === 'OVERDUE' && s.overdueN === 0).map((s) => ({
      kind: s.issueKind ?? 'NONE', label: s.issueKind ? ISSUE_KINDS[s.issueKind] ?? 'Khác' : 'Chưa ghi nguyên nhân', manual: !!s.issueKind, stepId: s.id, step: s.name, itemId: null as string | null,
      text: s.issueText || `Công việc quá hạn ${s.late} ngày`, since: s.issueSince ?? s.planEnd, late: s.late, slip: s.slip, owner: s.owner,
    })),
  ].sort((a, b) => b.late - a.late);
  const causes = [...problems.reduce((m, p) => m.set(p.kind, { kind: p.kind, label: p.label, n: (m.get(p.kind)?.n ?? 0) + 1, none: p.kind === 'NONE' }), new Map<string, { kind: string; label: string; n: number; none: boolean }>()).values()];

  const t7 = plusDays(today, 7);
  const week: { date: Day; kind: 'OVERDUE' | 'DUE' | 'START' | 'DRAFT'; stepId: string; title: string; sub: string; owner: string | null }[] = [];
  for (const s of steps) {
    if (!s.open) continue;
    if (s.lateKind === 'OVERDUE') week.push({ date: today, kind: 'OVERDUE', stepId: s.id, title: s.name, sub: `Quá hạn ${s.late} ngày`, owner: s.owner });
    else {
      if (s.planSubmit && s.planSubmit >= today && s.planSubmit <= t7 && !s.actualSubmit) week.push({ date: s.planSubmit, kind: 'DUE', stepId: s.id, title: s.name, sub: 'Hạn nộp hồ sơ', owner: s.owner });
      if (s.planEnd && s.planEnd >= today && s.planEnd <= t7 && s.planEnd !== s.planSubmit) week.push({ date: s.planEnd, kind: 'DUE', stepId: s.id, title: s.name, sub: 'Hạn có kết quả', owner: s.owner });
    }
    if (s.status === 'TODO' && s.planStart && s.planStart > today && s.planStart <= t7) week.push({ date: s.planStart, kind: 'START', stepId: s.id, title: s.name, sub: 'Bắt đầu chuẩn bị hồ sơ', owner: s.owner });
  }
  for (const d of drafts) if (d.stepId && byId.has(d.stepId)) week.push({ date: today, kind: 'DRAFT', stepId: d.stepId, title: `Dự thảo chờ chốt: ${d.subject}`, sub: byId.get(d.stepId)!.name, owner: null });
  week.sort((a, b) => a.date.localeCompare(b.date));

  const agencies = new Map<string, FactStep[]>();
  for (const s of steps) if (s.open && s.status === 'FILED') agencies.set(s.agency || 'Cơ quan có thẩm quyền', [...(agencies.get(s.agency || 'Cơ quan có thẩm quyền') ?? []), s]);
  const waitingBehind = new Map<string, number>();
  for (const s of steps) for (const d of s.deps) waitingBehind.set(d, (waitingBehind.get(d) ?? 0) + 1);
  const blocked = steps.filter(late).map((s) => ({
    ...brief(s), down: waitingBehind.get(s.id) ?? 0,
    reason: s.issueKind ? { label: ISSUE_KINDS[s.issueKind] ?? 'Khác', text: s.issueText, none: false } : { label: 'Chưa ghi nguyên nhân', text: s.missingN ? `còn thiếu ${s.missingN}/${s.reqN} hồ sơ` : '', none: true },
  })).sort((a, b) => b.down - a.down || b.late - a.late);

  return {
    today,
    allSteps: steps.length, skipped: steps.length - counted.length, total: counted.length,
    counts: { done, active: counted.filter((s) => ACTIVE.includes(s.status) && !late(s)).length, late: lateSteps.length, todo: counted.filter((s) => s.status === 'TODO' && !late(s)).length },
    pct: counted.length ? Math.round((done * 100) / counted.length) : 0,
    noBaseline: counted.filter((s) => s.open && s.planEnd && !s.baselineEnd).length,
    start: counted.map((s) => s.planStart).filter((d): d is Day => !!d).sort()[0] ?? null,
    finish: ends.at(-1) ?? null,
    baseline: counted.map((s) => s.baselineEnd).filter((d): d is Day => !!d).sort().at(-1) ?? null,
    slip: lateSteps.reduce((m, s) => Math.max(m, s.late), 0),
    status, phases,
    currentPhase: phases.find((p) => counted.some((s) => s.phase === p.code && s.open))?.code ?? null,
    activeSteps: counted.filter((s) => ACTIVE.includes(s.status)).map(brief),
    nextSteps: counted.filter((s) => s.status === 'TODO' && s.planStart).sort((a, b) => a.planStart!.localeCompare(b.planStart!) || a.sortOrder - b.sortOrder).slice(0, 3).map(brief),
    lateSteps: [...lateSteps].sort((a, b) => b.late - a.late).map(brief),
    problems, causes, pendingExtensions,
    week,
    agencies: [...agencies].map(([agency, L]) => ({ agency, steps: L.map(brief) })),
    blocked: { slip: steps.reduce((m, s) => Math.max(m, s.open ? s.slip : 0), 0), finish: ends.at(-1) ?? null, steps: blocked },
  };
}
