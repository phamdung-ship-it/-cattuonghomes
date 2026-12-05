import type { NotificationsService } from '../notifications/notifications.service';
import type { PrismaService } from '../prisma.service';
import { vnDate } from '../sale/deal';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { periodsToOpen, plusDays, reminderStep, type Schedule } from './calendar';
import { legalSetting, today } from './common';
import { dutyTargets, FINAL, type Activation } from './duties';

export const PERIOD_STATUS: Record<string, string> = {
  OPEN: 'Chưa nộp',
  SUBMITTED: 'Đã nhận hồ sơ',
  CHECKING: 'Đang kiểm tra',
  NEEDS_INFO: 'Yêu cầu bổ sung',
  ACCEPTED: 'Đã tuân thủ',
  FAILED: 'Không đạt',
  EXEMPT: 'Miễn',
};

const HEAD = 'HOME-ADM-01';
const LEGAL = 'HOME-ADM-02';

/** The label of a legacy duty's period by its due date: 2026-11, 2026-Q4, 2026-H2, 2026, or the date itself. */
export function periodKey(due: string, recurrence: string): string {
  const [y, m] = due.split('-');
  if (recurrence === 'MONTHLY') return `${y}-${m}`;
  if (recurrence === 'QUARTERLY') return `${y}-Q${Math.ceil(Number(m) / 3)}`;
  if (recurrence === 'HALF_YEARLY') return `${y}-H${Number(m) <= 6 ? 1 : 2}`;
  if (recurrence === 'YEARLY') return y!;
  return due;
}

/** Fills a reminder template; unknown placeholders stay as written so a typo shows rather than vanishes. */
export function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{([a-z_]+)\}/g, (all, k: string) => values[k] ?? all);
}

/**
 * Opens the periods of every approved, running duty. A duty with schedules gets every period its schedules cover up to
 * the look-ahead (CTG One «Sinh lịch»); a legacy duty without one keeps its single rolling due date. Idempotent: the
 * period key is unique per duty, so the hourly run, a list load and «Sinh thêm kỳ» can all call it.
 */
export async function ensurePeriods(db: PrismaService, now = new Date(), onlyTaskId?: string): Promise<number> {
  const tasks = await db.complianceTask.findMany({
    where: { closedAt: null, pausedAt: null, approvedAt: { not: null }, ...(onlyTaskId && { id: onlyTaskId }) },
    select: { id: true, dueOn: true, recurrence: true, schedules: true, internalLeadDays: true, inherited: true, entityCode: true, entityCodes: true, objectKind: true, objectIds: true, activation: true },
  });
  if (!tasks.length) return 0;
  const t = today(now);
  const objects = tasks.some((x) => x.objectKind)
    ? (await db.complianceObject.findMany()).map((o) => ({ ...o, attributes: (o.attributes ?? {}) as Record<string, unknown> }))
    : [];
  const data = tasks.flatMap((task) => {
    const schedules = (task.schedules as unknown as Schedule[]) ?? [];
    if (!schedules.length) {
      const due = day(task.dueOn)!;
      return [{ taskId: task.id, periodKey: periodKey(due, task.recurrence), dueOn: new Date(due), internalDueOn: new Date(plusDays(due, -task.internalLeadDays)) }];
    }
    const inh = (task.inherited ?? {}) as Inherited;
    const startFrom = inh.startFrom;
    // CTG One lich.ts: the history already filed those periods; new ones run from the month after the last history
    // column — including one that began before today (October's report due 20/11 still has to be filed).
    const past = (inh.submitted ?? []).map((x) => ({ taskId: task.id, periodKey: x.periodKey, scheduleCode: x.scheduleCode, dueOn: new Date(x.dueOn), internalDueOn: new Date(x.dueOn), status: 'SUBMITTED', submittedOn: x.submittedOn ? new Date(x.submittedOn) : new Date(x.dueOn), note: x.note, inherited: true }));
    // CTG One sinhKyTheoLich: each schedule × each place the duty applies to.
    const targets = dutyTargets({ ...task, activation: (task.activation as unknown as Activation[]) ?? [] }, objects);
    return [...past, ...schedules.flatMap((s) => periodsToOpen(startFrom && !s.from ? { ...s, from: plusDays(startFrom, -400) } : s, t).filter((p) => !startFrom || p.due >= startFrom).flatMap((p) => targets.map((g) => ({
      taskId: task.id, periodKey: g.suffix ? `${p.key} · ${g.suffix}` : p.key, scheduleCode: s.code, dueOn: new Date(p.due), internalDueOn: new Date(plusDays(p.due, -(s.internalLeadDays ?? task.internalLeadDays))),
      objectId: g.objectId, entityCode: g.entityCode,
    }))))];
  });
  const { count } = await db.compliancePeriod.createMany({ data, skipDuplicates: true });
  // «Hạn kỳ tới» of a scheduled duty is its earliest period still open.
  for (const task of tasks.filter((x) => ((x.schedules as unknown as Schedule[]) ?? []).length)) {
    const next = await db.compliancePeriod.findFirst({ where: { taskId: task.id, status: { notIn: FINAL } }, orderBy: { dueOn: 'asc' }, select: { dueOn: true } });
    if (next && day(next.dueOn) !== day(task.dueOn)) await db.complianceTask.update({ where: { id: task.id }, data: { dueOn: next.dueOn } });
  }
  return count;
}

/** ComplianceTask.inherited: what the Excel library's history columns carried over. */
export interface Inherited { months?: Record<string, string>; submitted?: { scheduleCode: string; periodKey: string; dueOn: string; submittedOn: string | null; note: string }[]; startFrom?: string }

/** Days from `t` to `due`, both yyyy-mm-dd. */
const daysTo = (t: string, due: string) => Math.round((Date.parse(due) - Date.parse(t)) / 86400e3);

/**
 * CTG One reminder plan: an unfiled period is reminded at the duty's marks before its due date (10 and 5 days by default)
 * and every 3 days once late, by bell and e-mail, to the duty's seat. After the duty's automatic reminders run out, or
 * once late, its manager and the head of Pháp chế hear too. Each step goes out once (reminderLog).
 */
export async function remindPeriods(db: PrismaService, notifications: NotificationsService, now: Date): Promise<number> {
  const t = today(now);
  const s = await legalSetting(db);
  const open = await db.compliancePeriod.findMany({
    where: { status: { in: ['OPEN', 'NEEDS_INFO'] }, dueOn: { lte: new Date(addDays(t, 60)) }, task: { pausedAt: null, closedAt: null } },
    select: { id: true, periodKey: true, dueOn: true, reminderCount: true, requestedAt: true, task: { select: { title: true, authority: true, basis: true, basisRefs: true, ownerSeat: true, remindBefore: true, maxReminders: true, escalationSeat: true, reminderSubject: true, reminderBody: true } } },
  });
  const seats = new Map((await db.position.findMany({ select: { code: true, title: true, reportsTo: true } })).map((p) => [p.code, p]));
  let sent = 0;
  for (const p of open) {
    const due = day(p.dueOn)!;
    const step = reminderStep(due, t, p.task.remindBefore.length ? p.task.remindBefore : s.reminderDays);
    if (!step) continue;
    if (!(await db.reminderLog.createMany({ data: [{ key: `legal-period:${p.id}:${step}` }], skipDuplicates: true })).count) continue;
    const left = daysTo(t, due);
    const escalate = left < 0 || p.reminderCount + 1 > p.task.maxReminders;
    const seat = seats.get(p.task.ownerSeat);
    const to = [p.task.ownerSeat, ...(escalate ? [p.task.escalationSeat ?? seat?.reportsTo, HEAD, LEGAL] : [])].filter((x): x is string => !!x);
    const people = [...new Set((await Promise.all(to.map((x) => notifications.holdersOf(x, now)))).flat())];
    if (!people.length) continue;
    const basis = [...((p.task.basisRefs as { label: string }[]) ?? []).map((r) => r.label), p.task.basis].filter(Boolean).join('; ');
    const values = { nghia_vu: p.task.title, ky: p.periodKey, han: vnDate(due), noi_nop: p.task.authority || 'cơ quan quản lý', can_cu: basis || 'theo danh mục nghĩa vụ', phu_trach: seat?.title ?? p.task.ownerSeat };
    await notifications.notify(
      people,
      { title: `${left < 0 ? 'Quá hạn' : left === 0 ? 'Đến hạn hôm nay' : `Còn ${left} ngày`}: ${p.task.title} – kỳ ${p.periodKey}`.slice(0, 200), body: `Hạn ${vnDate(due)}.`, link: `/ky-tuan-thu?id=${p.id}` },
      { subject: fill(p.task.reminderSubject || s.reminderSubject, values), text: fill(p.task.reminderBody || s.reminderBody, values) },
    );
    await db.compliancePeriod.update({ where: { id: p.id }, data: { reminderCount: { increment: 1 }, requestedAt: p.requestedAt ?? now } });
    sent++;
  }
  return sent;
}
