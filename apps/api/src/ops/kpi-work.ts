import { vnDay } from '../positions/positions';
import type { PrismaService } from '../prisma.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { daysBetween } from '../schedule/plan';
import { isMetric } from './metrics';
import { KpiService, UNRATED } from './kpi.service';

/** Whose turn it is in a quarter: a seat's holders, or whoever holds a right of the BSC owner. */
export interface KpiTodo { key: string; cycle: string; seat?: string; perm?: 'ops.bsc' | 'ops.rating'; title: string; detail: string; link: string }

/**
 * Everything still owed in the quarters under way, worked out from the data rather than stored,
 * so a figure typed or a grade picked drops the line at once.
 */
export async function kpiTodos(db: PrismaService, now = new Date()): Promise<KpiTodo[]> {
  const cycles = await db.kpiCycle.findMany({ where: { status: { in: ['OPEN', 'SCORING', 'CALIBRATING', 'PUBLISHED'] } } });
  if (!cycles.length) return [];
  const seats = await new KpiService(db).seats();
  const seatOf = new Map(seats.map((s) => [s.code, s]));
  const headOf = (dept: string | null) => seats.find((s) => s.department === dept && s.level === 'L2')?.code;
  const today = vnDay(now);
  const out: KpiTodo[] = [];
  for (const c of cycles) {
    const q = `quý ${c.quarter}/${c.year}`;
    if (c.status === 'PUBLISHED') {
      const open = await db.kpiRating.count({ where: { cycleCode: c.code, complaint: { not: null }, answer: null } });
      if (open) out.push({ key: `kpi-answer:${c.code}`, cycle: c.code, seat: 'HOME-BOD-01', title: `Trả lời khiếu nại xếp loại KPI ${q}`, detail: `${open} khiếu nại chờ trả lời`, link: `/danh-gia-quy?cycle=${c.code}` });
      continue;
    }
    if (c.status === 'OPEN' || c.status === 'SCORING') {
      const [kpis, read] = await Promise.all([
        db.kpi.findMany({ where: { year: c.year }, select: { id: true, level: true, metric: true, qualitative: true, positionCode: true, departmentCode: true } }),
        db.kpiReading.findMany({ where: { cycleCode: c.code, actual: { not: null } }, select: { kpiId: true } }),
      ]);
      const done = new Set(read.map((r) => r.kpiId));
      const owed = new Map<string, number>();
      for (const k of kpis) {
        if (isMetric(k.metric) || done.has(k.id)) continue;
        // Same owners the reading endpoint accepts: Hành chính for the Khối, the head for a department, the seat or its superior.
        const who = k.level === 'BLOCK' ? 'perm' : k.level === 'DEPARTMENT' ? headOf(k.departmentCode) : k.qualitative ? seatOf.get(k.positionCode ?? '')?.reportsTo : k.positionCode;
        if (who) owed.set(who, (owed.get(who) ?? 0) + 1);
      }
      for (const [who, n] of owed) {
        out.push({
          key: `kpi-figures:${c.code}:${who}`, cycle: c.code, ...(who === 'perm' ? { perm: 'ops.bsc' as const } : { seat: who }),
          title: `Nhập số KPI ${q}`, detail: `${n} chỉ tiêu chưa có số`,
          link: who === 'perm' ? `/bsc?cycle=${c.code}` : `/kpi-cua-toi?cycle=${c.code}`,
        });
      }
    }
    if (c.status === 'OPEN' && today > vnDay(c.endsOn)) {
      out.push({ key: `kpi-close:${c.code}`, cycle: c.code, perm: 'ops.bsc', title: `Chốt số KPI ${q}`, detail: 'Quý đã hết, chốt số để trưởng phòng đề xuất xếp loại', link: `/bsc?cycle=${c.code}` });
    }
    if (c.status === 'SCORING' || c.status === 'CALIBRATING') {
      const ratings = await db.kpiRating.findMany({ where: { cycleCode: c.code }, select: { positionCode: true, proposed: true } });
      const waiting = new Map<string, number>();
      for (const r of ratings) {
        const up = seatOf.get(r.positionCode)?.reportsTo;
        if (!r.proposed && up && !UNRATED.has(r.positionCode)) waiting.set(up, (waiting.get(up) ?? 0) + 1);
      }
      for (const [up, n] of waiting) out.push({ key: `kpi-propose:${c.code}:${up}`, cycle: c.code, seat: up, title: `Đề xuất xếp loại KPI ${q}`, detail: `${n} vị trí chờ đề xuất`, link: `/danh-gia-quy?cycle=${c.code}` });
      if (!waiting.size) out.push({ key: `kpi-submit:${c.code}`, cycle: c.code, perm: 'ops.rating', title: `Hiệu chuẩn và trình xếp loại KPI ${q}`, detail: 'Đã đủ đề xuất của cấp trên', link: `/danh-gia-quy?cycle=${c.code}` });
    }
  }
  return out;
}

/**
 * Phụ lục M 5.1: figures by the 3rd of each month, then after the quarter ends the close (day 5),
 * the proposals (day 8) and the calibration (day 12), so the BSC meeting on day 15 has its grades.
 */
const AFTER_QUARTER: Record<string, number> = { 'kpi-figures': 3, 'kpi-close': 5, 'kpi-propose': 8, 'kpi-submit': 12 };
const MONTH_DAY = 3;
const HOUR = 8;

export async function kpiReminders(db: PrismaService, notifications: NotificationsService, now: Date): Promise<number> {
  if (new Date(now.getTime() + 7 * 3_600_000).getUTCHours() < HOUR) return 0;
  const today = vnDay(now);
  const todos = await kpiTodos(db, now);
  if (!todos.length) return 0;
  const ends = new Map((await db.kpiCycle.findMany({ where: { code: { in: [...new Set(todos.map((t) => t.cycle))] } }, select: { code: true, endsOn: true } })).map((c) => [c.code, vnDay(c.endsOn)]));
  let sent = 0;
  for (const t of todos) {
    const kind = t.key.split(':')[0]!;
    const after = daysBetween(ends.get(t.cycle)!, today);
    // Complaints already reach the Giám đốc Khối as they are sent.
    const due = after === AFTER_QUARTER[kind] || (kind === 'kpi-figures' && after < 0 && today.endsWith(`-0${MONTH_DAY}`));
    if (!due) continue;
    if (!(await db.reminderLog.createMany({ data: [{ key: `${t.key}:${today}` }], skipDuplicates: true })).count) continue;
    const users = t.perm ? await notifications.holdersWith(t.perm, now) : await notifications.holdersOf(t.seat!, now);
    if (!users.length) continue;
    await notifications.notify(users, { title: t.title, body: t.detail, link: t.link });
    sent++;
  }
  return sent;
}

/** Told once when the quarter opens, so nobody waits for the 3rd to learn there are figures to type. */
export async function announceOpen(db: PrismaService, notifications: NotificationsService, cycle: string, now = new Date()) {
  for (const t of (await kpiTodos(db, now)).filter((x) => x.cycle === cycle && x.key.startsWith('kpi-figures'))) {
    const users = t.perm ? await notifications.holdersWith(t.perm, now) : await notifications.holdersOf(t.seat!, now);
    if (users.length) await notifications.notify(users, { title: `Đã mở ${t.title.replace('Nhập số KPI ', 'đánh giá KPI ')}`, body: `${t.detail}. Nhập số kèm bằng chứng trong quý.`, link: t.link });
  }
}

