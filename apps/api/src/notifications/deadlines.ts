import { legalReminders } from '../legal/reminders';
import { draftDue, STATE_REPORTS } from '../schedule/state-reports.controller';
import { dailyReport } from '../schedule/reports.controller';
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { APPROVAL_DAYS, DEFAULT_APPROVAL_DAYS } from '../approvals/due';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays, daysBetween } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { GUARANTEE_NOTICE_DAYS } from '../finance/guarantees.controller';
import { dueRows } from '../finance/loans.controller';
import { financeReminders } from '../finance/reminders';
import { saleReminders } from '../sale/reminders';
import { controlReminders } from '../control/reminders';
import { execReportReminders } from '../ops/exec-report';
import { kpiReminders } from '../ops/kpi-work';
import { CONFIRM_HOURS, confirmBy, meetingLink } from '../ops/meetings.controller';
import { HIRING_DAYS } from '../ops/hiring.controller';
import { ISSUE_DAYS, overdueLetters } from '../ops/office.controller';
import { orderDays } from '../ops/purchase.controller';
import { monthEnd, nextMonth, PLAN_DAY, prevMonth, REVIEW_DAY } from '../ops/workplan.controller';
import { carryLeave } from '../ops/leave';
import { staffReportReminders } from '../ops/staff-reports.controller';
import { expireHolds } from '../sale/bookings.controller';
import { receiptReminders } from '../sale/receipts.controller';
import { EVALUATION_DAYS } from '../ops/training.controller';
import { applyGrades, CERTIFICATE_NOTICE_DAYS, closeLeavers, CONTRACT_NOTICE_DAYS, EXIT_DAYS, PROBATION_NOTICE_DAYS, SETTLEMENT_DAYS } from '../ops/staff.controller';
import { NotificationsService } from './notifications.service';

const EVERY_MS = 60 * 60 * 1000;
/** FI-05: a loan repayment is chased this many days before it falls due. */
const LOAN_NOTICE_DAYS = 7;
/** Older deadlines are left alone: on the first run the plan's years-old lines would flood every inbox. */
const LOOK_BACK_DAYS = 30;
/** Spec 5.4: three days late goes to PMO-01; seven days late on a milestone goes to BOD-01. */
const ESCALATE_DAYS = 3;
const CRITICAL_DAYS = 7;
/** Spec 3.3: the site log is chased after 20:00 the same day. */
const SITE_LOG_HOUR = 20;
/** NK-04: the day's report goes out at 21:00. */
const DAILY_REPORT_HOUR = 21;
/** TD-06: the morning digest goes out at 07:00. */
const DIGEST_HOUR = 7;

export interface Deadline {
  key: string;
  due: string;
  title: string;
  link: string;
  /** Whose work it is: holders of the seat, or named accounts. */
  seat?: string | null;
  users?: string[];
  milestone?: boolean;
  /** Who hears of it once late and once escalated, when not the owner seat's superior and PMO-01. */
  superior?: string;
  escalate?: string;
}

export type Level = 'remind' | 'late' | 'escalate' | 'critical';

/** Spec 5.4: the levels a deadline has reached today, each sent once. */
export function levelsOf(d: Pick<Deadline, 'due' | 'milestone'>, today: string): Level[] {
  const late = daysBetween(d.due, today);
  if (late < 0 || late > LOOK_BACK_DAYS) return [];
  const out: Level[] = ['remind'];
  if (late >= 1) out.push('late');
  if (late >= ESCALATE_DAYS) out.push('escalate');
  if (d.milestone && late >= CRITICAL_DAYS) out.push('critical');
  return out;
}

const vn = (d: string) => d.split('-').reverse().join('/');

/** Reminds whoever holds a piece of work on its due day, then climbs as spec 5.4 says while it stays undone. */
@Injectable()
export class DeadlineReminders implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.run().catch((e) => console.error('deadline reminders', e)), EVERY_MS);
    this.timer.unref();
    void this.run().catch((e) => console.error('deadline reminders', e));
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  async run(now = new Date()): Promise<number> {
    const today = vnDay(now);
    const seats = new Map((await this.prisma.position.findMany({ select: { code: true, reportsTo: true } })).map((p) => [p.code, p.reportsTo]));
    let sent = 0;
    for (const d of await this.deadlines(today)) {
      const reached = levelsOf(d, today);
      const told = new Set<string>();
      // The owner's levels go to the same people: on a late first sight only the highest is sent, the lower ones are just marked.
      for (const group of [reached.filter((l) => l === 'remind' || l === 'late'), reached.filter((l) => l === 'escalate'), reached.filter((l) => l === 'critical')]) {
        const level = group.at(-1);
        if (!level) continue;
        // On a late first sight PMO-01 can be both the superior and the escalation: one alert is enough.
        const people = (await this.recipients(d, level, seats)).filter((u) => !told.has(u));
        if (!people.length) continue;
        // Claimed before sending, so two API instances never send the same alert twice.
        const claimed = await this.prisma.reminderLog.createMany({ data: [{ key: `${d.key}:${level}` }], skipDuplicates: true });
        if (group.length > 1) await this.prisma.reminderLog.createMany({ data: group.slice(0, -1).map((l) => ({ key: `${d.key}:${l}` })), skipDuplicates: true });
        if (!claimed.count) continue;
        const late = daysBetween(d.due, today);
        await this.notifications.notify(people, {
          title: level === 'remind' ? `Đến hạn hôm nay: ${d.title}` : late === 1 ? `Quá hạn: ${d.title}` : `Quá hạn ${late} ngày: ${d.title}`,
          body: `Hạn ${vn(d.due)}`,
          link: d.link,
        });
        for (const u of people) told.add(u);
        sent++;
      }
    }
    await closeLeavers(this.prisma, now);
    await applyGrades(this.prisma, today);
    await this.lettersWeekly(now);
    if (vnDay(now).slice(5, 7) === '01') await carryLeave(this.prisma, now);
    await expireHolds(this.prisma, now);
    // Buyers are called in office hours, so the day's payment reminders go out from 08:00.
    if (Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', hourCycle: 'h23' }).format(now)) >= 8) {
      sent += await receiptReminders(this.prisma, this.notifications, async (key) => (await this.prisma.reminderLog.createMany({ data: [{ key }], skipDuplicates: true })).count > 0, now);
    }
    return sent + (await this.siteLogs(now)) + (await this.dailyReports(now)) + (await this.minutes(now)) + (await this.digest(now)) + (await this.stateReports(now)) + (await financeReminders(this.prisma, this.notifications, now)) + (await staffReportReminders(this.prisma, this.notifications, now)) + (await execReportReminders(this.prisma, this.notifications, now)) + (await saleReminders(this.prisma, this.notifications, now)) + (await legalReminders(this.prisma, this.notifications, now)) + (await controlReminders(this.prisma, this.notifications, now)) + (await kpiReminders(this.prisma, this.notifications, now));
  }

  private async recipients(d: Deadline, level: Level, seats: Map<string, string | null>): Promise<string[]> {
    const own = [...(d.users ?? []), ...(d.seat ? await this.notifications.holdersOf(d.seat) : [])];
    if (level === 'remind') return own;
    if (level === 'late') {
      const boss = d.superior ?? (d.seat ? seats.get(d.seat) : 'HOME-PMO-01');
      return [...own, ...(boss ? await this.notifications.holdersOf(boss) : [])];
    }
    return this.notifications.holdersOf(level === 'escalate' ? d.escalate ?? 'HOME-PMO-01' : 'HOME-BOD-01');
  }

  /** Every open piece of work with a due date inside the look-back window. */
  async deadlines(today: string): Promise<Deadline[]> {
    const from = new Date(addDays(today, -LOOK_BACK_DAYS - 7));
    const until = new Date(today);
    const [tasks, steps, claims, inspections, ncrs, filings, advances, guarantees, actions, letters, rfis, sheets, seatRows, labour, certs, probations] = await Promise.all([
      this.prisma.scheduleTask.findMany({
        where: { endsOn: { gte: from, lte: until }, actualFinish: null, progress: { lt: 100 }, ownerPosition: { not: null }, children: { none: {} }, project: { active: true } },
        select: { id: true, code: true, name: true, projectCode: true, endsOn: true, milestone: true, ownerPosition: true },
      }),
      this.prisma.approvalStep.findMany({
        where: { status: 'PENDING', request: { status: 'PENDING', createdAt: { gte: from } } },
        select: { id: true, positionCode: true, order: true, request: { select: { title: true, ruleCode: true, link: true, createdAt: true, steps: { select: { order: true, decidedAt: true } } } } },
      }),
      this.prisma.paymentClaim.findMany({ where: { status: { in: ['SUBMITTED', 'CONFIRMED'] } }, select: { id: true, number: true, status: true, createdAt: true, confirmedAt: true, contract: { select: { number: true, name: true, projectCode: true } } } }),
      this.prisma.inspection.findMany({ where: { status: 'REQUESTED' }, select: { id: true, number: true, projectCode: true, activity: true, createdAt: true } }),
      this.prisma.inspection.findMany({ where: { ncrNumber: { not: null }, ncrClosedAt: null }, select: { id: true, ncrNumber: true, projectCode: true, ncrDue: true, ncrSevere: true } }),
      this.prisma.dossierAssignment.findMany({ where: { doneAt: null, dueOn: { gte: from, lte: until } }, select: { id: true, scope: true, projectCode: true, dueOn: true, userId: true } }),
      // Quy chế tài chính Điều 18: the papers of an advance are due 30 days after the job.
      this.prisma.spendRequest.findMany({
        where: { kind: 'ADVANCE', status: { in: ['APPROVED', 'EXPORTED', 'PAID_PART', 'PAID'] }, settleBy: { gte: from, lte: until }, settlements: { none: { status: { in: ['APPROVED', 'EXPORTED', 'PAID_PART', 'PAID'] } } } },
        select: { id: true, code: true, purpose: true, settleBy: true, createdById: true },
      }),
      this.prisma.guarantee.findMany({ where: { status: 'ACTIVE', expiresOn: { gte: from, lte: new Date(addDays(today, GUARANTEE_NOTICE_DAYS)) } }, select: { id: true, number: true, bank: true, party: true, expiresOn: true } }),
      this.prisma.meetingAction.findMany({
        where: { doneAt: null, decision: false, ownerId: { not: null }, dueOn: { gte: from, lte: until }, meeting: { OR: [{ status: 'ISSUED' }, { kind: { not: 'SITE' } }] } },
        select: { id: true, content: true, ownerId: true, dueOn: true, meeting: { select: { id: true, kind: true, number: true, title: true, projectCode: true } } },
      }),
      this.prisma.letter.findMany({ where: { status: 'OPEN', replyDue: { gte: from, lte: until }, assigneeId: { not: null } }, select: { id: true, number: true, seq: true, subject: true, counterpart: true, replyDue: true, assigneeId: true, projectCode: true, assignedById: true } }),
      this.prisma.rfi.findMany({ where: { status: 'OPEN', dueOn: { gte: from, lte: until }, project: { active: true } }, select: { id: true, number: true, projectCode: true, dueOn: true, answerer: true } }),
      this.prisma.timesheet.findMany({ where: { confirmedAt: null, period: { status: 'CONFIRMING' } }, select: { month: true, positionCode: true } }),
      this.prisma.position.findMany({ select: { code: true, reportsTo: true } }),
      this.prisma.labourContract.findMany({ where: { endsOn: { gte: from, lte: new Date(addDays(today, CONTRACT_NOTICE_DAYS)) } }, select: { id: true, userId: true, endsOn: true } }),
      this.prisma.certificate.findMany({ where: { expiresOn: { gte: from, lte: new Date(addDays(today, CERTIFICATE_NOTICE_DAYS)) } }, select: { id: true, userId: true, name: true, expiresOn: true } }),
      this.prisma.employeeRecord.findMany({ where: { leftOn: null, probationUntil: { gte: from, lte: new Date(addDays(today, PROBATION_NOTICE_DAYS)) } }, select: { userId: true, probationUntil: true } }),
    ]);
    // OP-01: a contract or certificate is chased before it lapses, unless a newer one follows; a probation five days before its end.
    const staff = new Map((await this.prisma.user.findMany({ where: { id: { in: [...labour, ...certs, ...probations].map((x) => x.userId) }, status: 'ACTIVE' }, select: { id: true, fullName: true, holdings: { where: { endsOn: null }, select: { positionCode: true }, take: 1 } } })).map((u) => [u.id, u]));
    const renewed = new Set((await this.prisma.labourContract.findMany({ where: { userId: { in: labour.map((c) => c.userId) }, OR: [{ endsOn: null }, { endsOn: { gt: new Date(addDays(today, CONTRACT_NOTICE_DAYS)) } }] }, select: { userId: true } })).map((c) => c.userId));
    // QT-NS-02: the heads confirm the month's attendance on the 1st of the next month; one reminder per head and month.
    const reportsTo = new Map(seatRows.map((p) => [p.code, p.reportsTo]));
    const confirms = [...new Set(sheets.map((t) => `${t.month}|${(t.positionCode && reportsTo.get(t.positionCode)) || 'HOME-ADM-01'}`))].map((k) => k.split('|') as [string, string]);
    // Phụ lục A §7.2: the person by the self-review date, the head by theirs.
    // QT-NS-04: the year's plan approved by 31 January; each course reviewed by the head three months after it ends.
    const year = Number(today.slice(0, 4));
    const planDone = (await this.prisma.trainingPlan.findUnique({ where: { year }, select: { state: true } }))?.state === 'APPROVED';
    const unrated = await this.prisma.training.findMany({ where: { evaluatedOn: null, toDay: { gte: new Date(addDays(today, -EVALUATION_DAYS - LOOK_BACK_DAYS - 7)), lte: new Date(addDays(today, -EVALUATION_DAYS)) } }, select: { id: true, userId: true, course: true, toDay: true } });
    const learners = new Map((await this.prisma.positionHolder.findMany({ where: { userId: { in: unrated.map((t) => t.userId) }, endsOn: null }, select: { userId: true, positionCode: true, user: { select: { fullName: true } } } })).map((h) => [h.userId, h]));
    // QT-NS-05: settled within 14 days of the last day, the exit interview within 7.
    const leavers = await this.prisma.separation.findMany({ where: { OR: [{ settlementApproved: false }, { exitOn: null }] }, select: { userId: true, settlementApproved: true, exitOn: true } });
    const leftDays = new Map((await this.prisma.employeeRecord.findMany({ where: { userId: { in: leavers.map((l) => l.userId) }, leftOn: { not: null } }, select: { userId: true, leftOn: true } })).map((r) => [r.userId, day(r.leftOn)!]));
    const leaverNames = new Map((await this.prisma.user.findMany({ where: { id: { in: leavers.map((l) => l.userId) } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const unassigned = await this.prisma.letter.findMany({ where: { direction: 'IN', status: 'NEW', receivedOn: { gte: from, lte: until } }, select: { id: true, seq: true, subject: true, receivedOn: true } });
    // QT-HC-03: services on their date, assets taken back from a leaver on the last day, the count by 31/12.
    const servicing = await this.prisma.asset.findMany({ where: { state: { in: ['IN_STOCK', 'IN_USE', 'REPAIR'] }, nextServiceOn: { gte: from, lte: until } }, select: { id: true, code: true, name: true, nextServiceOn: true } });
    const leaving = await this.prisma.employeeRecord.findMany({ where: { leftOn: { gte: from, lte: until } }, select: { userId: true, leftOn: true } });
    const held = await this.prisma.asset.findMany({ where: { holderId: { in: leaving.map((l) => l.userId) }, state: 'IN_USE' }, select: { id: true, code: true, name: true, holderId: true } });
    const countDone = (await this.prisma.assetCount.findUnique({ where: { year }, select: { state: true } }))?.state === 'APPROVED';
    const anyAsset = !countDone && today.slice(5) >= '12-01' && (await this.prisma.asset.count({ where: { state: { notIn: ['DISPOSED', 'LOST'] } } })) > 0;
    const buying = await this.prisma.purchase.findMany({ where: { state: { in: ['APPROVED', 'SENT'] }, approvedAt: { gte: from } }, select: { id: true, code: true, amount: true, approvedAt: true } });
    const unsent = await this.prisma.letter.findMany({ where: { direction: 'OUT', status: 'SIGNED', signedAt: { gte: from } }, select: { id: true, subject: true, signedAt: true } });
    // QT-NS-01: 45 days from approval to the first day.
    const hirings = await this.prisma.hiringRequest.findMany({ where: { state: 'APPROVED', approvedAt: { not: null } }, select: { id: true, code: true, approvedAt: true } });
    const reviews = await this.prisma.competencyReview.findMany({ where: { state: { in: ['SELF', 'MANAGER'] }, round: { state: 'OPEN' } }, select: { id: true, year: true, userId: true, positionCode: true, state: true, round: { select: { selfDue: true, managerDue: true } } } });
    const reviewed = new Map((await this.prisma.user.findMany({ where: { id: { in: reviews.map((r) => r.userId) } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    // Phụ lục L 5.1–5.2: next month's plan by the 25th, each deliverable on its date, the month assessed and confirmed by the 5th.
    const thisMonth = today.slice(0, 7);
    // Only the month ahead: chasing the running month would greet every seat with a late alert on the first run.
    const planMonths = [nextMonth(thisMonth)];
    const planners = await this.prisma.positionHolder.findMany({ where: { projectCode: null, startsOn: { lte: until }, OR: [{ endsOn: null }, { endsOn: { gte: until } }], user: { status: 'ACTIVE' } }, select: { userId: true, positionCode: true } });
    const planned = new Set((await this.prisma.workPlan.findMany({ where: { month: { in: planMonths }, state: { not: 'DRAFT' } }, select: { userId: true, month: true } })).map((p) => `${p.userId}:${p.month}`));
    const unplanned = planMonths.flatMap((m) => [...new Map(planners.map((h) => [h.userId, h])).values()].filter((h) => !planned.has(`${h.userId}:${m}`)).map((h) => ({ ...h, month: m })));
    const workItems = await this.prisma.workItem.findMany({ where: { state: { in: ['TODO', 'DOING'] }, dueOn: { gte: from, lte: until } }, select: { id: true, title: true, dueOn: true, plan: { select: { userId: true, positionCode: true } } } });
    const conditions = await this.prisma.loanCondition.findMany({ where: { metOn: null, dueOn: { gte: from, lte: until } }, select: { id: true, text: true, dueOn: true, limit: { select: { bank: true, number: true } }, termLoan: { select: { bank: true, number: true } } } });
    const toAssess = await this.prisma.workPlan.findMany({ where: { state: { in: ['APPROVED', 'REVIEW'] }, month: { in: [prevMonth(thisMonth), thisMonth] } }, select: { id: true, userId: true, positionCode: true, month: true, state: true } });
    return [
      ...(planDone || today.slice(5) > '01-31' ? [] : [{ key: `training-plan:${year}`, due: `${year}-01-31`, title: `Kế hoạch đào tạo năm ${year}`, link: `/dao-tao?year=${year}`, seat: 'HOME-ADM-01' }]),
      ...unrated.filter((t) => learners.has(t.userId)).map((t) => ({ key: `training-eval:${t.id}`, due: addDays(day(t.toDay)!, EVALUATION_DAYS), title: `Đánh giá sau đào tạo: ${learners.get(t.userId)!.user.fullName}, ${t.course}`, link: '/dao-tao?tab=evaluations', seat: reportsTo.get(learners.get(t.userId)!.positionCode) || 'HOME-ADM-01', superior: 'HOME-ADM-01' })),
      ...leavers.filter((l) => leftDays.has(l.userId)).flatMap((l) => [
        ...(l.settlementApproved ? [] : [{ key: `settlement:${l.userId}`, due: addDays(leftDays.get(l.userId)!, SETTLEMENT_DAYS), title: `Quyết toán nghỉ việc ${leaverNames.get(l.userId) ?? ''}`, link: `/ho-so-nhan-su/${l.userId}`, seat: 'HOME-ADM-03', superior: 'HOME-ADM-01', escalate: 'HOME-ADM-01' }]),
        ...(l.exitOn ? [] : [{ key: `exit:${l.userId}`, due: addDays(leftDays.get(l.userId)!, EXIT_DAYS), title: `Phỏng vấn thôi việc ${leaverNames.get(l.userId) ?? ''}`, link: `/ho-so-nhan-su/${l.userId}`, seat: 'HOME-ADM-01' }]),
      ]),
      ...hirings.map((h) => ({ key: `hiring:${h.id}`, due: addDays(vnDay(h.approvedAt!), HIRING_DAYS), title: `Tuyển dụng ${h.code} chưa có người nhận việc`, link: `/tuyen-dung/${h.id}`, seat: 'HOME-ADM-03', superior: 'HOME-ADM-01', escalate: 'HOME-ADM-01' })),
      ...reviews.map((r) => (r.state === 'SELF'
        ? { key: `competency:${r.id}:self`, due: day(r.round.selfDue)!, title: `Tự đánh giá năng lực năm ${r.year}`, link: `/danh-gia-nang-luc/${r.id}`, users: [r.userId], superior: 'HOME-ADM-01' }
        : { key: `competency:${r.id}:manager`, due: day(r.round.managerDue)!, title: `Đánh giá năng lực năm ${r.year}: ${reviewed.get(r.userId) ?? ''}`, link: `/danh-gia-nang-luc/${r.id}`, seat: reportsTo.get(r.positionCode) || 'HOME-ADM-01', superior: 'HOME-ADM-01' })),
      ...tasks.map((t) => ({ key: `task:${t.id}:${day(t.endsOn)}`, due: day(t.endsOn)!, title: `${t.code ? `${t.code} ` : ''}${t.name}`, link: t.milestone ? `/moc?project=${t.projectCode}` : `/nhiem-vu?project=${t.projectCode}`, seat: t.ownerPosition, milestone: t.milestone })),
      ...steps.map((s) => {
        const before = s.request.steps.filter((x) => x.order < s.order && x.decidedAt).map((x) => x.decidedAt!.getTime());
        const since = vnDay(new Date(Math.max(s.request.createdAt.getTime(), ...before)));
        return { key: `approval:${s.id}`, due: addDays(since, APPROVAL_DAYS[s.request.ruleCode] ?? DEFAULT_APPROVAL_DAYS), title: `Chờ duyệt: ${s.request.title}`, link: s.request.link ?? '/phe-duyet', seat: s.positionCode };
      }),
      ...claims.map((c) => {
        const confirm = c.status === 'SUBMITTED';
        return {
          key: `claim:${c.id}:${c.status}`, due: addDays(vnDay(confirm ? c.createdAt : c.confirmedAt!), confirm ? 3 : 4),
          title: `${confirm ? 'Xác nhận khối lượng' : 'Duyệt giá trị'} hồ sơ thanh toán đợt ${c.number} · ${c.contract.number ?? c.contract.name}`,
          link: `/thanh-toan?project=${c.contract.projectCode}`, seat: confirm ? 'HOME-PMO-05' : 'HOME-PMO-04',
        };
      }),
      ...inspections.map((i) => ({ key: `inspection:${i.id}`, due: addDays(vnDay(i.createdAt), 1), title: `Kiểm tra yêu cầu nghiệm thu số ${i.number} · ${i.activity}`, link: `/nghiem-thu?project=${i.projectCode}`, seat: 'HOME-PMO-05' })),
      ...ncrs.map((n) => ({ key: `ncr:${n.id}`, due: day(n.ncrDue)!, title: `Đóng phiếu không phù hợp ${n.ncrNumber}${n.ncrSevere ? ' (nặng)' : ''}`, link: `/nghiem-thu?project=${n.projectCode}`, seat: 'HOME-PMO-05' })),
      ...advances.map((a) => ({ key: `advance:${a.id}`, due: day(a.settleBy)!, title: `Hoàn ứng ${a.code} · ${a.purpose}`, link: `/de-nghi-chi/${a.id}`, users: [a.createdById], superior: 'HOME-FIN-01', escalate: 'HOME-FIN-01' })),
      ...filings.map((f) => ({ key: `filing:${f.id}`, due: day(f.dueOn)!, title: `Nộp hồ sơ: ${f.scope}`, link: `/phan-cong?tab=nop-ho-so&project=${f.projectCode}`, ...(f.userId ? { users: [f.userId] } : { seat: 'HOME-PMO-01' }) })),
      // FI-05: a repayment is chased a week ahead so the money is ready; a guarantee a month ahead so it can be extended or claimed.
      ...(await dueRows(this.prisma, today)).filter((r) => r.state !== 'settled').map((r) => ({
        key: `loan:${r.key}:${r.dueOn}`, due: addDays(r.dueOn, -LOAN_NOTICE_DAYS), title: `Trả nợ vay ${r.bank} · ${r.contract} · ${r.receipt} hạn ${vn(r.dueOn)}`, link: '/lich-tra-no', seat: 'HOME-FIN-01',
      })),
      // QT-TC-05 step 4: a disbursement condition past its date and still unmet breaks a commitment to the bank.
      ...conditions.map((c) => {
        const loan = (c.limit ?? c.termLoan)!;
        return { key: `loan-condition:${c.id}:${day(c.dueOn)}`, due: day(c.dueOn)!, title: `Điều kiện giải ngân ${loan.bank} · ${loan.number}: ${c.text}`, link: c.limit ? '/han-muc-tin-dung' : '/hop-dong-vay', seat: 'HOME-FIN-01', escalate: 'HOME-BOD-01' };
      }),
      // QC-02 Điều 5: a Khối meeting's task that runs late goes up to ADM-01, the board's secretary, then to BOD-01.
      ...actions.map((a) => (a.meeting.kind === 'SITE'
        ? { key: `meeting-action:${a.id}`, due: day(a.dueOn)!, title: `Việc từ giao ban số ${a.meeting.number}: ${a.content}`, link: `/giao-ban?project=${a.meeting.projectCode}&id=${a.meeting.id}`, users: [a.ownerId!] }
        : { key: `meeting-action:${a.id}:${day(a.dueOn)}`, due: day(a.dueOn)!, title: `Việc từ ${a.meeting.title}: ${a.content}`, link: meetingLink(a.meeting.id), users: [a.ownerId!], superior: 'HOME-ADM-01', escalate: 'HOME-BOD-01' })),
      ...letters.map((l) => (l.assignedById
        // QT-HC-01 step 5: a letter the office registered is chased by the office's owner, then BOD-01 who assigned it.
        ? { key: `letter:${l.id}`, due: day(l.replyDue)!, title: `Xử lý văn bản đến số ${l.seq}: ${l.subject}`, link: `/van-thu/${l.id}`, users: [l.assigneeId!], superior: 'HOME-ADM-01', escalate: 'HOME-BOD-01' }
        : { key: `letter:${l.id}`, due: day(l.replyDue)!, title: `Trả lời văn bản ${l.number || ''} của ${l.counterpart}`.replace('  ', ' '), link: `/cong-van${l.projectCode ? `?project=${l.projectCode}` : ''}`, users: [l.assigneeId!] })),
      // QT-HC-01: a letter in is assigned the day it arrives; a signed letter out is sent within a day.
      ...unassigned.map((l) => ({ key: `letter-assign:${l.id}`, due: day(l.receivedOn)!, title: `Phân công xử lý văn bản đến số ${l.seq}: ${l.subject}`, link: `/van-thu/${l.id}`, seat: 'HOME-BOD-01', superior: 'HOME-ADM-01', escalate: 'HOME-BOD-01' })),
      ...servicing.map((a) => ({ key: `asset-service:${a.id}:${day(a.nextServiceOn)}`, due: day(a.nextServiceOn)!, title: `Bảo dưỡng ${a.code}: ${a.name}`, link: `/tai-san/${a.id}`, seat: 'HOME-ADM-03', superior: 'HOME-ADM-01', escalate: 'HOME-ADM-01' })),
      ...held.map((a) => ({ key: `asset-return:${a.id}:${a.holderId}`, due: day(leaving.find((l) => l.userId === a.holderId)!.leftOn)!, title: `Thu hồi ${a.code}: ${a.name} của người nghỉ việc`, link: `/tai-san/${a.id}`, seat: 'HOME-ADM-03', superior: 'HOME-ADM-01', escalate: 'HOME-ADM-01' })),
      ...(anyAsset ? [{ key: `asset-count:${year}`, due: `${year}-12-31`, title: `Kiểm kê tài sản năm ${year}`, link: `/tai-san?tab=count&year=${year}`, seat: 'HOME-ADM-03', superior: 'HOME-ADM-01', escalate: 'HOME-BOD-01' }] : []),
      // QT-HC-02: ordered within 3 days of approval up to 50 million, 10 days above.
      ...buying.map((p) => ({ key: `purchase-order:${p.id}`, due: addDays(vnDay(p.approvedAt!), orderDays(Number(p.amount))), title: `Đặt hàng ${p.code} qua phòng Mua hàng`, link: `/mua-sam/${p.id}`, seat: 'HOME-ADM-03', superior: 'HOME-ADM-01', escalate: 'HOME-ADM-01' })),
      ...unsent.map((l) => ({ key: `letter-issue:${l.id}`, due: addDays(vnDay(l.signedAt!), ISSUE_DAYS), title: `Phát hành văn bản đã ký: ${l.subject}`, link: `/van-thu/${l.id}`, seat: 'HOME-ADM-03', superior: 'HOME-ADM-01', escalate: 'HOME-ADM-01' })),
      ...rfis.map((r) => ({ key: `rfi:${r.id}:${day(r.dueOn)}`, due: day(r.dueOn)!, title: `Trả lời yêu cầu làm rõ số ${r.number} · ${r.answerer}`, link: `/yeu-cau-lam-ro?project=${r.projectCode}&rfi=${r.id}`, seat: 'HOME-PMO-03' })),
      ...confirms.map(([month, seat]) => ({ key: `timesheet:${month}:${seat}`, due: addDays(`${month}-01`, 31).slice(0, 7) + '-01', title: `Xác nhận bảng công tháng ${month.slice(5)}/${month.slice(0, 4)}`, link: `/bang-cong?month=${month}`, seat, superior: 'HOME-ADM-01' })),
      ...labour.filter((c) => staff.has(c.userId) && !renewed.has(c.userId)).map((c) => ({ key: `labour:${c.id}:${day(c.endsOn)}`, due: addDays(day(c.endsOn)!, -CONTRACT_NOTICE_DAYS), title: `Hợp đồng lao động của ${staff.get(c.userId)!.fullName} hết hạn ${vn(day(c.endsOn)!)}`, link: `/ho-so-nhan-su/${c.userId}`, seat: 'HOME-ADM-03', superior: 'HOME-ADM-01', escalate: 'HOME-ADM-01' })),
      ...certs.filter((c) => staff.has(c.userId)).map((c) => ({ key: `certificate:${c.id}:${day(c.expiresOn)}`, due: addDays(day(c.expiresOn)!, -CERTIFICATE_NOTICE_DAYS), title: `Chứng chỉ ${c.name} của ${staff.get(c.userId)!.fullName} hết hạn ${vn(day(c.expiresOn)!)}`, link: `/ho-so-nhan-su/${c.userId}`, seat: 'HOME-ADM-03', users: [c.userId], superior: 'HOME-ADM-01', escalate: 'HOME-ADM-01' })),
      ...probations.filter((p) => staff.has(p.userId)).map((p) => {
        const seat = staff.get(p.userId)!.holdings[0]?.positionCode;
        return { key: `probation:${p.userId}:${day(p.probationUntil)}`, due: addDays(day(p.probationUntil)!, -PROBATION_NOTICE_DAYS), title: `Đánh giá thử việc ${staff.get(p.userId)!.fullName}, hết thử việc ${vn(day(p.probationUntil)!)}`, link: '/tuyen-dung?tab=probation', seat: (seat && reportsTo.get(seat)) || 'HOME-ADM-01', superior: 'HOME-ADM-01', escalate: 'HOME-ADM-01' };
      }),
      ...unplanned.map((h) => ({ key: `work-plan:${h.month}:${h.userId}`, due: `${prevMonth(h.month)}-${PLAN_DAY}`, title: `Lập kế hoạch tháng ${h.month.slice(5)}/${h.month.slice(0, 4)}`, link: `/ke-hoach-thang?month=${h.month}`, users: [h.userId], superior: reportsTo.get(h.positionCode) || 'HOME-ADM-01' })),
      ...workItems.map((i) => ({ key: `work-item:${i.id}:${day(i.dueOn)}`, due: day(i.dueOn)!, title: `Việc tháng: ${i.title}`, link: `/ke-hoach-thang?item=${i.id}`, users: [i.plan.userId], superior: reportsTo.get(i.plan.positionCode) || 'HOME-ADM-01' })),
      ...toAssess.filter((p) => p.state === 'APPROVED' || reportsTo.get(p.positionCode)).map((p) => {
        const due = `${nextMonth(p.month)}-0${REVIEW_DAY}`;
        const head = reportsTo.get(p.positionCode);
        return p.state === 'APPROVED'
          ? { key: `work-plan-review:${p.id}`, due: today < `${p.month}-${PLAN_DAY}` ? monthEnd(p.month) : due, title: `Tự đánh giá kế hoạch tháng ${p.month.slice(5)}/${p.month.slice(0, 4)}`, link: `/ke-hoach-thang?month=${p.month}`, users: [p.userId], superior: head || 'HOME-ADM-01' }
          : { key: `work-plan-confirm:${p.id}`, due, title: `Xác nhận đánh giá tháng ${p.month.slice(5)}/${p.month.slice(0, 4)}`, link: `/ke-hoach-thang/${p.id}`, seat: head!, superior: 'HOME-ADM-01' };
      }),
      ...guarantees.map((g) => ({ key: `guarantee:${g.id}:${day(g.expiresOn)}`, due: addDays(day(g.expiresOn)!, -GUARANTEE_NOTICE_DAYS), title: `Bảo lãnh ${g.number} (${g.bank}) của ${g.party} hết hạn ${vn(day(g.expiresOn)!)}`, link: '/bao-lanh', seat: 'HOME-FIN-01' })),
    ];
  }

  /**
   * BC-W-06 (and QT-HC-01 step 5): each Monday from 08:00, once, the office, ADM-01 and BOD-01 get the week's admin
   * picture: letters waiting and overdue, purchases waiting for approval or an order, the Khối's meetings this week.
   */
  async lettersWeekly(now: Date): Promise<number> {
    const today = vnDay(now);
    const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', hourCycle: 'h23' }).format(now));
    if (new Date(today).getUTCDay() !== 1 || hour < 8) return 0;
    const [o, waiting, pending, buying, meetings] = await Promise.all([
      overdueLetters(this.prisma, today),
      this.prisma.letter.count({ where: { direction: 'IN', status: { in: ['NEW', 'OPEN'] } } }),
      this.prisma.purchase.count({ where: { state: 'PENDING' } }),
      this.prisma.purchase.count({ where: { state: { in: ['APPROVED', 'SENT'] } } }),
      this.prisma.meeting.count({ where: { kind: { not: 'SITE' }, heldOn: { gte: new Date(today), lte: new Date(addDays(today, 6)) } } }),
    ]);
    const overdue = o.unassigned.length + o.open.length + o.signed.length;
    if (!waiting && !overdue && !pending && !buying && !meetings) return 0;
    const people = [...new Set((await Promise.all(['HOME-ADM-01', 'HOME-ADM-03', 'HOME-BOD-01'].map((s) => this.notifications.holdersOf(s)))).flat())];
    if (!people.length) return 0;
    const claimed = await this.prisma.reminderLog.createMany({ data: [{ key: `letters-weekly:${today}` }], skipDuplicates: true });
    if (!claimed.count) return 0;
    const parts = [
      `${waiting} văn bản đến đang xử lý`,
      o.unassigned.length && `${o.unassigned.length} chưa phân công`, o.open.length && `${o.open.length} quá hạn xử lý`, o.signed.length && `${o.signed.length} đã ký chưa phát hành`,
      pending && `${pending} đề nghị mua sắm chờ duyệt`, buying && `${buying} chờ đặt hàng`,
      meetings && `${meetings} cuộc họp trong tuần`,
    ].filter(Boolean);
    await this.notifications.notify(people, { title: `Văn thư – hành chính tuần ${vn(today)}${overdue ? `: ${overdue} văn bản quá hạn` : ''}`, body: parts.join(', '), link: overdue ? '/van-thu?tab=overdue' : '/van-thu' });
    return 1;
  }

  /** OP-07: minutes still unconfirmed two hours after the meeting, once to the chair (or the secretary when none). */
  private async minutes(now: Date): Promise<number> {
    const drafts = await this.prisma.meeting.findMany({
      where: { kind: { not: 'SITE' }, status: 'DRAFT', heldOn: { gte: new Date(addDays(vnDay(now), -LOOK_BACK_DAYS)), lte: new Date(vnDay(now)) } },
      select: { id: true, title: true, heldOn: true, startsAt: true, durationMin: true, createdAt: true, chairId: true, createdById: true },
    });
    let sent = 0;
    for (const m of drafts.filter((x) => confirmBy(x) < now)) {
      const claimed = await this.prisma.reminderLog.createMany({ data: [{ key: `meeting-confirm:${m.id}` }], skipDuplicates: true });
      if (!claimed.count) continue;
      await this.notifications.notify([m.chairId ?? m.createdById], { title: `Biên bản quá ${CONFIRM_HOURS} giờ chưa xác nhận: ${m.title}`, body: `Họp ngày ${vn(day(m.heldOn)!)}`, link: meetingLink(m.id) });
      sent++;
    }
    return sent;
  }

  /** NK-01: after 20:00, lots under way that sent no log today, one alert per project and day. */
  private async siteLogs(now: Date): Promise<number> {
    const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', hourCycle: 'h23' }).format(now));
    if (hour < SITE_LOG_HOUR) return 0;
    const today = vnDay(now);
    const lots = await this.prisma.lot.findMany({ where: { startOrderedOn: { lte: new Date(today) }, project: { active: true } }, select: { projectCode: true, code: true } });
    const logged = new Set((await this.prisma.siteLog.findMany({ where: { on: new Date(today) }, select: { projectCode: true, lotCode: true }, distinct: ['projectCode', 'lotCode'] })).map((l) => `${l.projectCode}/${l.lotCode}`));
    let sent = 0;
    for (const project of new Set(lots.map((l) => l.projectCode))) {
      const missing = lots.filter((l) => l.projectCode === project && !logged.has(`${project}/${l.code}`)).map((l) => l.code);
      if (!missing.length) continue;
      const people = await this.notifications.holdersOf('HOME-PMO-05');
      if (!people.length) continue;
      const claimed = await this.prisma.reminderLog.createMany({ data: [{ key: `sitelog:${project}:${today}` }], skipDuplicates: true });
      if (!claimed.count) continue;
      await this.notifications.notify(people, { title: `Chưa nộp nhật ký hôm nay: ${missing.join(', ')}`, body: `Dự án ${project}`, link: `/nhat-ky-cong-truong?project=${project}` });
      sent++;
    }
    return sent;
  }

  /** NK-04: at 21:00 every project with a lot under way or a log today sends its day to PMO-05 and PMO-01, once. */
  /** TD-06: one bell a morning per person: their seats' plan lines due today and late, and approvals waiting on them. */
  async digest(now: Date): Promise<number> {
    const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', hourCycle: 'h23' }).format(now));
    if (hour < DIGEST_HOUR) return 0;
    const today = vnDay(now);
    const [lines, steps] = await Promise.all([
      this.prisma.scheduleTask.findMany({ where: { ownerPosition: { not: null }, actualFinish: null, endsOn: { lte: new Date(today), gte: new Date(addDays(today, -LOOK_BACK_DAYS)) }, children: { none: {} }, project: { active: true } }, select: { ownerPosition: true, endsOn: true } }),
      this.prisma.approvalStep.findMany({ where: { status: 'PENDING', request: { status: 'PENDING' } }, select: { positionCode: true } }),
    ]);
    const per = new Map<string, { today: number; late: number; approvals: number }>();
    const bump = async (seat: string, k: 'today' | 'late' | 'approvals') => {
      for (const u of await this.notifications.holdersOf(seat, now)) {
        const cur = per.get(u) ?? { today: 0, late: 0, approvals: 0 };
        cur[k]++;
        per.set(u, cur);
      }
    };
    for (const l of lines) await bump(l.ownerPosition!, day(l.endsOn) === today ? 'today' : 'late');
    for (const s of steps) await bump(s.positionCode, 'approvals');
    let sent = 0;
    for (const [user, c] of per) {
      const claimed = await this.prisma.reminderLog.createMany({ data: [{ key: `digest:${user}:${today}` }], skipDuplicates: true });
      if (!claimed.count) continue;
      const parts = [c.today && `${c.today} việc đến hạn hôm nay`, c.late && `${c.late} việc quá hạn`, c.approvals && `${c.approvals} chứng từ chờ duyệt`].filter(Boolean);
      await this.notifications.notify([user], { title: `Bản tin sáng ${vn(today)}: ${parts.join(', ')}`, link: c.approvals && !c.today && !c.late ? '/phe-duyet' : '/nhiem-vu' });
      sent++;
    }
    return sent;
  }

  /** NK-06: on the 20th the month's reports are drafted and PMO-01 is told to sign them. */
  private async stateReports(now: Date): Promise<number> {
    const made = await draftDue(this.prisma, vnDay(now));
    const people = made.length ? await this.notifications.holdersOf('HOME-PMO-01', now) : [];
    for (const r of made) {
      await this.notifications.notify(people, { title: `Báo cáo ${STATE_REPORTS[r.kind]!.name} tháng ${r.period.slice(5)}/${r.period.slice(0, 4)} · dự án ${r.projectCode} chờ ký`, link: `/bao-cao-co-quan?project=${r.projectCode}&id=${r.id}` });
    }
    return made.length;
  }

  private async dailyReports(now: Date): Promise<number> {
    const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', hourCycle: 'h23' }).format(now));
    if (hour < DAILY_REPORT_HOUR) return 0;
    const today = vnDay(now);
    const projects = new Set([
      ...(await this.prisma.lot.findMany({ where: { startOrderedOn: { lte: new Date(today) }, project: { active: true } }, select: { projectCode: true } })).map((l) => l.projectCode),
      ...(await this.prisma.siteLog.findMany({ where: { on: new Date(today) }, select: { projectCode: true }, distinct: ['projectCode'] })).map((l) => l.projectCode),
    ]);
    let sent = 0;
    for (const project of projects) {
      const people = [...new Set([...(await this.notifications.holdersOf('HOME-PMO-05')), ...(await this.notifications.holdersOf('HOME-PMO-01'))])];
      if (!people.length) continue;
      const claimed = await this.prisma.reminderLog.createMany({ data: [{ key: `daily:${project}:${today}` }], skipDuplicates: true });
      if (!claimed.count) continue;
      const { totals } = await dailyReport(this.prisma, project, today);
      await this.notifications.notify(people, {
        title: `Báo cáo ngày ${vn(today)} · dự án ${project}: ${totals.logs} nhật ký, ${totals.labour} nhân công`,
        body: totals.missing.length ? `Chưa ghi nhật ký: ${totals.missing.join(', ')}` : undefined,
        link: `/bao-cao-ngay?project=${project}&day=${today}`,
      });
      sent++;
    }
    return sent;
  }
}
