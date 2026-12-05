import { legalWatch } from '../legal/dashboard.controller';
import { approvalDue } from '../approvals/due';
import { cashPlan } from '../finance/cash';
import { dueRows } from '../finance/loans.controller';
import { weeklyCash } from '../finance/reminders';
import { PAYABLE } from '../finance/spends.controller';
import type { Prisma } from '../generated/prisma/client';
import type { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import type { PrismaService } from '../prisma.service';
import { addDays, LATE_POINTS, weekOf } from '../schedule/plan';
import { weekFigures } from '../schedule/progress.controller';
import { day, ScheduleService } from '../schedule/schedule.service';
import { datesOf, execLink } from './meetings.controller';
import { overdueLetters } from './office.controller';
import { salesFigures, salesLight, type SalesFigures } from '../sale/metrics';

const million = (v: string) => `${Math.round(Number(v) / 1_000_000).toLocaleString('vi-VN')} triệu`;
function salesNote(f: SalesFigures) {
  const over30 = BigInt(f.debt.bands['31-90']!.amount) + BigInt(f.debt.bands['>90']!.amount);
  if (over30 > 0n) return `Công nợ quá 30 ngày ${million(over30.toString())}`;
  if (f.receipts.onTimeRate !== null) return `Thu đúng hạn ${f.receipts.onTimeRate.toLocaleString('vi-VN')} %`;
  return f.deals.contracts ? `${f.deals.contracts} hợp đồng mua bán tuần qua` : 'Chưa có hợp đồng mua bán';
}

/** Phụ lục F §6.1: ADM-03 drafts BC-W-01 with AI, ADM-01 stands in; BOD-01 reads it at the Monday meeting. */
export const EXEC_WRITERS = ['HOME-ADM-03', 'HOME-ADM-01'];
export const EXEC_READER = 'HOME-BOD-01';
/** Phụ lục F §6: Monday 08:00. */
const EXEC_HOUR = 8;
const TOP = 10;

export type Light = 'green' | 'yellow' | 'red' | null;
export interface Tile { key: string; label: string; light: Light; note: string }
export interface Figure { label: string; now: number | null; before: number | null; unit: string; plan?: number | null }
export interface Item { title: string; who: string; due: string | null; link: string | null }

const big = (v: { toFixed(n: number): string } | null | undefined) => Number(v?.toFixed(0) ?? 0);
const hourOf = (now: Date) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', hourCycle: 'h23' }).format(now));
const vn = (d: string) => d.split('-').reverse().join('/');

/**
 * BC-W-01 parts 1, 2, 5 and 6 worked out from the data as it stands: project schedules, cash, approvals, letters,
 * meeting conclusions, seats and legal deadlines. «Before» is what last week's report said, so the comparison is
 * with what BOD-01 was shown.
 */
export async function execFigures(db: PrismaService, week: string) {
  const today = vnDay(new Date());
  const end = addDays(week, 6);
  const lastWeek = addDays(week, -7);
  const plans = new ScheduleService(db);
  const [projects, prior, pending, letters, lateTasks, holders, seatCount, legalLate, filings, risks, incidents, execActions, milestones, payments, loans, series, cash] = await Promise.all([
    db.project.findMany({ where: { active: true }, select: { code: true, name: true, displayName: true }, orderBy: { code: 'asc' } }),
    db.execReport.findUnique({ where: { weekOf: new Date(lastWeek) }, select: { figures: true } }),
    db.approvalRequest.findMany({ where: { status: 'PENDING' }, select: { title: true, ruleCode: true, link: true, createdAt: true, payload: true, steps: { where: { status: 'PENDING' }, select: { positionCode: true } } }, orderBy: { createdAt: 'asc' } }),
    overdueLetters(db, today),
    db.meetingAction.findMany({ where: { decision: false, doneAt: null, dueOn: { lt: new Date(today) } }, select: { content: true, ownerId: true, dueOn: true, meetingId: true, meeting: { select: { kind: true } } }, orderBy: { dueOn: 'asc' } }),
    db.positionHolder.findMany({ where: { startsOn: { lte: new Date(today) }, OR: [{ endsOn: null }, { endsOn: { gte: new Date(today) } }], user: { status: 'ACTIVE' }, position: { active: true } }, select: { userId: true, positionCode: true } }),
    db.position.count({ where: { active: true } }),
    db.scheduleTask.findMany({ where: { track: 'LEGAL', endsOn: { lt: new Date(today) }, actualFinish: null, progress: { lt: 100 }, children: { none: {} }, project: { active: true } }, select: { name: true, projectCode: true, endsOn: true, ownerPosition: true }, orderBy: { endsOn: 'asc' } }),
    db.legalFiling.findMany({ where: { status: 'WAITING', dueOn: { lte: new Date(end) } }, select: { dueOn: true, step: { select: { task: { select: { name: true, projectCode: true } } } } }, orderBy: { dueOn: 'asc' } }),
    db.risk.findMany({ where: { status: 'OPEN', project: { active: true } }, select: { title: true, level: true, projectCode: true, measure: true, updatedAt: true } }),
    db.safetyIncident.findMany({ where: { occurredOn: { gte: new Date(lastWeek), lt: new Date(week) } }, select: { projectCode: true, severity: true, description: true, occurredOn: true } }),
    db.meetingAction.findMany({ where: { meeting: { kind: 'EXECUTIVE', heldOn: { gte: new Date(lastWeek), lt: new Date(week) } } }, select: { content: true, decision: true, ownerId: true, dueOn: true, doneAt: true }, orderBy: { sortOrder: 'asc' } }),
    db.scheduleTask.findMany({ where: { milestone: true, actualFinish: null, endsOn: { gte: new Date(week), lte: new Date(end) }, project: { active: true } }, select: { name: true, projectCode: true, endsOn: true } }),
    db.spendRequest.findMany({ where: { status: { in: PAYABLE }, dueOn: { gte: new Date(week), lte: new Date(end) } }, select: { id: true, code: true, payee: true, amount: true, paidAmount: true, dueOn: true } }),
    dueRows(db, end),
    db.meetingSeries.findMany({ where: { active: true }, select: { title: true, cadence: true, weekday: true, startsAt: true } }),
    weeklyCash(db, today),
  ]);
  const [plan, sales, nameRows, seatRows, progress, lw] = await Promise.all([
    cash.balance === null ? null : cashPlan(db, today.slice(0, 7)),
    // The week just ended, as the other figures of the report.
    salesFigures(db, lastWeek, addDays(week, -1), today),
    db.user.findMany({ where: { id: { in: [...lateTasks, ...execActions].map((a) => a.ownerId).filter((x): x is string => !!x) } }, select: { id: true, fullName: true } }),
    db.position.findMany({ select: { code: true, title: true } }),
    Promise.all(projects.map(async (p) => {
      const f = await weekFigures(db, plans, p.code, week);
      return { code: p.code, name: p.displayName ?? p.name, planned: f.planned, actual: f.actual, late: f.late };
    })).then((xs) => xs.filter((p) => p.planned > 0 || p.actual > 0)),
    legalWatch(db, today),
  ]);
  const names = new Map(nameRows.map((u) => [u.id, u.fullName]));
  const seatTitles = new Map(seatRows.map((p) => [p.code, p.title]));

  const lateApprovals = pending.filter((r) => approvalDue(r.ruleCode, r.createdAt, r.payload) < today);
  const stateLate = letters.open.filter((l) => l.fromState).length + letters.unassigned.filter((l) => l.fromState).length;
  const lettersLate = letters.unassigned.length + letters.open.length + letters.signed.length;
  const filled = new Set(holders.map((h) => h.positionCode)).size;
  const staff = new Set(holders.map((h) => h.userId)).size;
  const high = risks.filter((r) => r.level === 'HIGH');
  const worst = progress.reduce<(typeof progress)[number] | null>((w, p) => (!w || p.actual - p.planned < w.actual - w.planned ? p : w), null);
  const gap = worst ? Math.round((worst.actual - worst.planned) * 10) / 10 : null;
  const filingLate = filings.filter((f) => day(f.dueOn)! < today);

  const tiles: Tile[] = [
    { key: 'project', label: 'Dự án', light: gap === null ? null : gap >= -LATE_POINTS ? 'green' : gap >= -2 * LATE_POINTS ? 'yellow' : 'red', note: worst && gap !== null && gap < 0 ? `${worst.name}: chậm ${-gap} điểm %` : progress.length ? 'Đúng kế hoạch' : '' },
    { key: 'sales', label: 'Bán hàng – thu tiền', light: salesLight(sales), note: salesNote(sales) },
    { key: 'cash', label: 'Dòng tiền', light: !plan ? null : plan.shortfall?.urgent ? 'red' : plan.shortfall ? 'yellow' : 'green', note: !plan ? 'Chưa có số dư' : plan.shortfall ? `Thiếu hụt tháng ${plan.shortfall.month.slice(5)}/${plan.shortfall.month.slice(0, 4)}` : 'Đủ chi 12 tháng' },
    { key: 'staff', label: 'Nhân sự', light: seatCount - filled >= 3 ? 'red' : seatCount - filled > 0 ? 'yellow' : 'green', note: `${filled}/${seatCount} vị trí có người` },
    {
      key: 'legal', label: 'Pháp chế – tuân thủ',
      light: legalLate.length || stateLate || lw.deadlinesLate || lw.recordsExpired || lw.dutiesLate ? 'red' : lettersLate || filingLate.length || lw.reviewsLate ? 'yellow' : 'green',
      note: [legalLate.length && `${legalLate.length} việc pháp lý trễ`, stateLate && `${stateLate} văn bản nhà nước quá hạn`, lettersLate && `${lettersLate} văn bản quá hạn`, lw.reviewsLate && `${lw.reviewsLate} hợp đồng rà soát trễ`, lw.dutiesLate && `${lw.dutiesLate} nghĩa vụ tuân thủ quá hạn`, lw.recordsExpired && `${lw.recordsExpired} giấy phép hết hạn`, lw.deadlinesLate && `${lw.deadlinesLate} thời hạn tố tụng đã qua`].filter(Boolean).join(', '),
    },
    { key: 'risk', label: 'Rủi ro', light: high.length || incidents.some((i) => i.severity === 'SEVERE') ? 'red' : risks.some((r) => r.level === 'MEDIUM') || incidents.length ? 'yellow' : 'green', note: [high.length && `${high.length} rủi ro cao`, incidents.length && `${incidents.length} sự cố tuần qua`].filter(Boolean).join(', ') },
  ];

  const before = new Map(((prior?.figures as { numbers?: Figure[] } | null)?.numbers ?? []).map((n) => [n.label, n.now]));
  const overdue = lateApprovals.length + lettersLate + lateTasks.length;
  const numbers: Figure[] = [
    ...progress.map((p) => ({ label: `Tiến độ ${p.name}`, now: p.actual, plan: p.planned, unit: '%' })),
    { label: 'Số dư tiền', now: cash.balance === null ? null : Number(cash.balance), unit: 'đ' },
    { label: 'Đã chi tuần qua', now: Number(cash.paidLastWeek), unit: 'đ' },
    { label: 'Phải chi 4 tuần tới', now: cash.weeks.reduce((s, w) => s + Number(w.total), 0), unit: 'đ' },
    { label: 'Doanh số', now: Number(sales.deals.contractValue), unit: 'đ' },
    { label: 'Thu tiền', now: Number(sales.receipts.actual), plan: Number(sales.receipts.planned), unit: 'đ' },
    { label: 'Khách tiềm năng mới', now: sales.leads.total, unit: 'khách tiềm năng' },
    { label: 'Hợp đồng mua bán ký', now: sales.deals.contracts, unit: 'hợp đồng' },
    { label: 'Việc quá hạn', now: overdue, unit: 'việc' },
    { label: 'Hồ sơ chờ duyệt', now: pending.length, unit: 'hồ sơ' },
    { label: 'Nhân sự', now: staff, unit: 'người' },
  ].map((n) => ({ plan: null, ...n, before: before.get(n.label) ?? null }));

  const who = (id: string | null) => (id ? names.get(id) ?? '' : '');
  const seat = (code: string | null) => (code ? seatTitles.get(code) ?? code : '');
  const late: Item[] = [
    ...lateApprovals.map((r) => ({ title: `Duyệt: ${r.title}`, who: r.steps.map((s) => seat(s.positionCode)).join(', '), due: approvalDue(r.ruleCode, r.createdAt, r.payload), link: r.link })),
    ...letters.open.map((l) => ({ title: `Văn bản: ${l.subject}`, who: l.counterpart, due: day(l.replyDue), link: `/van-thu/${l.id}` })),
    ...letters.unassigned.map((l) => ({ title: `Văn bản chưa phân công: ${l.subject}`, who: l.counterpart, due: day(l.receivedOn), link: `/van-thu/${l.id}` })),
    ...lateTasks.map((a) => ({ title: `Kết luận họp: ${a.content}`, who: who(a.ownerId), due: day(a.dueOn), link: `/lich-hop/bien-ban?id=${a.meetingId}` })),
    ...legalLate.map((t) => ({ title: `Pháp lý ${t.projectCode}: ${t.name}`, who: seat(t.ownerPosition), due: day(t.endsOn), link: '/lo-trinh-phap-ly' })),
  ].sort((a, b) => (a.due ?? '').localeCompare(b.due ?? ''));

  const months = [...new Set([week.slice(0, 7), end.slice(0, 7)])];
  const calendar = [
    ...milestones.map((t) => ({ on: day(t.endsOn)!, kind: 'Mốc dự án', title: `${t.projectCode} · ${t.name}` })),
    ...filings.filter((f) => day(f.dueOn)! >= week).map((f) => ({ on: day(f.dueOn)!, kind: 'Mốc pháp lý', title: `${f.step.task.projectCode} · ${f.step.task.name}` })),
    ...payments.map((p) => ({ amount: big(p.amount) - big(p.paidAmount), p })).sort((a, b) => b.amount - a.amount).slice(0, 5)
      .map(({ amount, p }) => ({ on: day(p.dueOn)!, kind: 'Thanh toán lớn', title: `${p.code} · ${p.payee} · ${amount.toLocaleString('vi-VN')} đ` })),
    ...loans.filter((r) => r.state !== 'settled' && r.dueOn >= week && r.dueOn <= end).map((r) => ({ on: r.dueOn, kind: 'Trả nợ vay', title: `${r.bank} · ${(Number(r.principal) + Number(r.interest)).toLocaleString('vi-VN')} đ` })),
    ...series.flatMap((s) => months.flatMap((m) => datesOf(s, m)).filter((d) => d >= week && d <= end).map((d) => ({ on: d, kind: 'Họp', title: `${s.title} ${s.startsAt}` }))),
  ].sort((a, b) => a.on.localeCompare(b.on));

  return {
    week, end, tiles, numbers,
    late: late.slice(0, 3 * TOP), lateCount: late.length,
    lastDecisions: execActions.map((a) => ({ content: a.content, decision: a.decision, who: who(a.ownerId), due: day(a.dueOn), done: !!a.doneAt })),
    calendar,
    // Facts for the AI draft of parts 3 and 4; not shown as such.
    forBoard: pending.filter((r) => r.steps.some((s) => s.positionCode === EXEC_READER)).map((r) => r.title),
    risks: risks.filter((r) => r.updatedAt >= new Date(lastWeek) || r.level === 'HIGH').map((r) => ({ project: r.projectCode, title: r.title, level: r.level, measure: r.measure })),
    incidents: incidents.map((i) => ({ project: i.projectCode, severity: i.severity, on: day(i.occurredOn)!, description: i.description })),
  };
}

export type ExecFigures = Awaited<ReturnType<typeof execFigures>>;

/** The facts the AI may use: only what the report itself shows to its readers. */
export function execFacts(f: ExecFigures): string {
  const light = { green: 'xanh', yellow: 'vàng', red: 'đỏ' };
  return [
    `Tuần ${vn(f.week)}–${vn(f.end)}.`,
    'Tín hiệu: ' + f.tiles.map((t) => `${t.label} ${t.light ? light[t.light] : 'chưa có số'}${t.note ? ` (${t.note})` : ''}`).join('; '),
    'Số liệu: ' + f.numbers.map((n) => `${n.label} ${n.now ?? 'chưa có'}${n.unit ? ` ${n.unit}` : ''}${n.plan ? ` (kế hoạch ${n.plan})` : ''}${n.before !== null ? ` (tuần trước ${n.before})` : ''}`).join('; '),
    `Hồ sơ chờ Giám đốc Khối duyệt: ${f.forBoard.join('; ') || 'không'}.`,
    `Việc quá hạn (${f.lateCount}): ${f.late.slice(0, TOP).map((i) => `${i.title}${i.who ? ` – ${i.who}` : ''}${i.due ? `, hạn ${vn(i.due)}` : ''}`).join('; ') || 'không'}.`,
    `Rủi ro mở mức cao hoặc thay đổi tuần qua: ${f.risks.map((r) => `${r.project} ${r.title} (${r.level}${r.measure ? `, biện pháp: ${r.measure}` : ''})`).join('; ') || 'không'}.`,
    `Sự cố tuần qua: ${f.incidents.map((i) => `${i.project} ${vn(i.on)} ${i.severity}: ${i.description}`).join('; ') || 'không'}.`,
    `Lịch tuần: ${f.calendar.map((c) => `${vn(c.on)} ${c.kind} ${c.title}`).join('; ') || 'không'}.`,
  ].join('\n');
}

/** The week's report, made once; the Monday run makes it so ADM-03 starts from figures. */
export async function draftExecReport(db: PrismaService, week: string) {
  const cur = await db.execReport.findUnique({ where: { weekOf: new Date(week) } });
  if (cur) return cur;
  const figures = (await execFigures(db, week)) as unknown as Prisma.InputJsonValue;
  return db.execReport.upsert({ where: { weekOf: new Date(week) }, create: { weekOf: new Date(week), figures }, update: {} });
}

/** Monday 08:00: the week's draft is made and ADM-03 is told once (reminderLog key per week). */
export async function execReportReminders(db: PrismaService, notifications: NotificationsService, now: Date): Promise<number> {
  const today = vnDay(now);
  if (weekOf(today) !== today || hourOf(now) < EXEC_HOUR) return 0;
  const people = await notifications.holdersOf(EXEC_WRITERS[0]!, now);
  const r = await draftExecReport(db, today);
  if (!people.length || r.sentAt) return 0;
  if (!(await db.reminderLog.createMany({ data: [{ key: `exec-report-draft:${today}` }], skipDuplicates: true })).count) return 0;
  await notifications.notify(people, { title: `Báo cáo điều hành tuần ${vn(today)} đã có nháp`, body: 'Soạn ba việc cần quyết và rủi ro rồi gửi Giám đốc Khối trước họp điều hành.', link: execLink(today) });
  return 1;
}
