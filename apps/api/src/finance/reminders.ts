import type { FinanceReportKind } from '../generated/prisma/client';
import type { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import type { PrismaService } from '../prisma.service';
import { addDays, daysBetween } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { GUARANTEE_NOTICE_DAYS } from './guarantees.controller';
import { dueRows } from './loans.controller';
import { draftReport } from './reports.controller';
import { lastPeriod, reportDue } from './reports';
import { ADVANCE_DEDUCT_DAYS } from './rules';
import { PAYABLE, slaLate } from './spends.controller';

/** Phụ lục F §6: the bank figures at 09:00 every day, the weekly cash report at 08:00 on Monday. */
const DAILY_HOUR = 9;
const WEEKLY_HOUR = 8;
/** A report still not approved this many days past its due day goes up to BOD-01. */
const REPORT_ESCALATE_DAYS = 3;
const SETTLED = ['APPROVED', 'EXPORTED', 'PAID_PART', 'PAID'] as const;

const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');
const vnd = (v: bigint) => `${Number(v).toLocaleString('vi-VN')} đ`;
const vn = (d: string) => d.split('-').reverse().join('/');
const hourOf = (now: Date) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', hourCycle: 'h23' }).format(now));

/** BC-W-04: last week's money out, the next four weeks due, loans and guarantees coming up. */
export async function weeklyCash(db: PrismaService, today: string) {
  const lastWeek = addDays(today, -7);
  const until = addDays(today, 28);
  const [paid, payable, balances, loans, guarantees] = await Promise.all([
    db.spendPayment.aggregate({ where: { paidOn: { gte: new Date(lastWeek), lt: new Date(today) } }, _sum: { amount: true } }),
    db.spendRequest.findMany({ where: { status: { in: [...PAYABLE, 'IN_APPROVAL'] }, dueOn: { lte: new Date(until) } }, select: { id: true, code: true, payee: true, purpose: true, amount: true, paidAmount: true, dueOn: true, status: true } }),
    db.cashBalance.findMany({ orderBy: { on: 'desc' } }),
    dueRows(db, today),
    db.guarantee.findMany({ where: { status: 'ACTIVE', expiresOn: { gte: new Date(today), lte: new Date(addDays(today, GUARANTEE_NOTICE_DAYS)) } }, select: { id: true, number: true, bank: true, party: true, amount: true, expiresOn: true } }),
  ]);
  const seen = new Set<string>();
  const balance = balances.filter((b) => !seen.has(b.account) && seen.add(b.account)).reduce((s, b) => s + big(b.amount), 0n);
  const weeks = [0, 1, 2, 3].map((w) => {
    const from = addDays(today, 7 * w), to = addDays(today, 7 * w + 6);
    const inWeek = (d: string) => (w === 0 ? d <= to : d >= from && d <= to);
    const requests = payable.filter((p) => inWeek(day(p.dueOn)!)).reduce((s, p) => s + big(p.amount) - big(p.paidAmount), 0n);
    const repay = loans.filter((r) => r.state !== 'settled' && inWeek(r.dueOn)).reduce((s, r) => s + BigInt(r.principal) + BigInt(r.interest), 0n);
    return { from, to, requests: requests.toString(), loans: repay.toString(), total: (requests + repay).toString() };
  });
  const big10 = payable.map((p) => ({ id: p.id, code: p.code, payee: p.payee, purpose: p.purpose, dueOn: day(p.dueOn)!, left: (big(p.amount) - big(p.paidAmount)).toString(), approved: p.status !== 'IN_APPROVAL' }))
    .sort((a, b) => Number(BigInt(b.left) - BigInt(a.left))).slice(0, 10);
  return {
    today, balance: balances.length ? balance.toString() : null, paidLastWeek: big(paid._sum.amount).toString(), weeks, largest: big10,
    loans: loans.filter((r) => r.state !== 'settled' && r.dueOn <= until).map((r) => ({ dueOn: r.dueOn, principal: r.principal, interest: r.interest, overdue: r.state === 'overdue' })),
    guarantees: guarantees.map((g) => ({ ...g, amount: g.amount.toFixed(0), expiresOn: day(g.expiresOn)! })),
  };
}

/** The finance bells of the hourly run; each claimed in reminderLog so it goes out once. */
export async function financeReminders(db: PrismaService, notifications: NotificationsService, now: Date): Promise<number> {
  const today = vnDay(now);
  const hour = hourOf(now);
  let sent = 0;
  const once = async (key: string, seats: string[], msg: { title: string; body?: string; link: string }) => {
    const people = [...new Set((await Promise.all(seats.map((s) => notifications.holdersOf(s, now)))).flat())];
    if (!people.length) return;
    if (!(await db.reminderLog.createMany({ data: [{ key }], skipDuplicates: true })).count) return;
    await notifications.notify(people, msg);
    sent++;
  };

  // QT-TC-03 step 5: sixty days past the settle-by date, BOD-01 decides the pay deduction.
  const lateAdvances = await db.spendRequest.findMany({
    where: { kind: 'ADVANCE', status: { in: [...SETTLED] }, settleBy: { lte: new Date(addDays(today, -ADVANCE_DEDUCT_DAYS)) }, settlements: { none: { status: { in: [...SETTLED] } } } },
    select: { id: true, code: true, payee: true, purpose: true, amount: true, settleBy: true },
  });
  for (const a of lateAdvances) {
    await once(`advance-deduct:${a.id}`, ['HOME-BOD-01', 'HOME-FIN-01', 'HOME-ADM-01'], { title: `Tạm ứng ${a.code} quá hạn hoàn ứng ${daysBetween(day(a.settleBy)!, today)} ngày`, body: `${a.payee} · ${vnd(big(a.amount))} · ${a.purpose}. Xem xét khấu trừ lương.`, link: `/de-nghi-chi/${a.id}` });
  }

  // BC-D-03: balances and the day's payments waiting.
  if (hour >= DAILY_HOUR) {
    const [balances, waiting, payable, orders, open] = await Promise.all([
      db.cashBalance.findMany({ orderBy: { on: 'desc' } }),
      db.spendRequest.aggregate({ where: { status: 'IN_APPROVAL' }, _count: true, _sum: { amount: true } }),
      db.spendRequest.findMany({ where: { status: { in: PAYABLE } }, select: { amount: true, paidAmount: true } }),
      db.transferOrder.count({ where: { status: { in: ['IN_APPROVAL', 'READY'] } } }),
      db.spendRequest.findMany({ where: { status: { in: ['IN_APPROVAL', ...PAYABLE] } }, select: { kind: true, submittedAt: true, status: true } }),
    ]);
    const seen = new Set<string>();
    const balance = balances.filter((b) => !seen.has(b.account) && seen.add(b.account)).reduce((s, b) => s + big(b.amount), 0n);
    const late = open.filter((s) => slaLate(s, today)).length;
    const parts = [
      balances.length ? `Số dư ${vnd(balance)}` : 'Chưa có số dư',
      `${waiting._count} đề nghị chờ duyệt (${vnd(big(waiting._sum.amount))})`,
      `${payable.length} đề nghị chờ chi (${vnd(payable.reduce((s, p) => s + big(p.amount) - big(p.paidAmount), 0n))})`,
      orders && `${orders} lệnh chuyển tiền chờ ký hoặc chờ gửi`,
      late && `${late} đề nghị quá hạn xử lý`,
    ].filter(Boolean);
    await once(`fin-daily:${today}`, ['HOME-FIN-01', 'HOME-FIN-02', 'HOME-BOD-01'], { title: `Ngân hàng và lệnh chi ${vn(today)}`, body: parts.join(' · '), link: '/tai-chinh' });
  }

  // BC-W-04: Monday's cash report.
  if (new Date(`${today}T00:00:00Z`).getUTCDay() === 1 && hour >= WEEKLY_HOUR) {
    const w = await weeklyCash(db, today);
    await once(`fin-weekly:${today}`, ['HOME-BOD-01', 'HOME-FIN-01'], { title: `Dòng tiền tuần ${vn(today)}`, body: `Tuần qua đã chi ${vnd(BigInt(w.paidLastWeek))} · 4 tuần tới phải chi ${vnd(w.weeks.reduce((s, x) => s + BigInt(x.total), 0n))}${w.balance ? ` · số dư ${vnd(BigInt(w.balance))}` : ''}`, link: '/dong-tien?tab=tuan' });
  }

  // QT-TC-04: the draft of the period just ended is ready on the 1st; FIN-01 is chased from the due day.
  for (const kind of ['MONTH', 'QUARTER'] as FinanceReportKind[]) {
    const period = lastPeriod(kind, today);
    const isQuarterStart = ['01', '04', '07', '10'].includes(today.slice(5, 7));
    if (kind === 'QUARTER' && !isQuarterStart) continue;
    const r = await draftReport(db, kind, period);
    const label = kind === 'MONTH' ? `tháng ${period.slice(5)}/${period.slice(0, 4)}` : `quý ${period.slice(6)} năm tài chính ${period.slice(0, 4)}`;
    const link = `/bao-cao-tai-chinh?id=${r.id}`;
    await once(`fin-report-draft:${kind}:${period}`, ['HOME-FIN-02', 'HOME-FIN-01'], { title: `Đã lập nháp báo cáo tài chính ${label}`, body: `Hạn duyệt ${vn(reportDue(kind, period))}`, link });
    if (r.approvedAt) continue;
    const due = reportDue(kind, period);
    if (today >= due) await once(`fin-report-due:${kind}:${period}`, ['HOME-FIN-01'], { title: `Đến hạn duyệt báo cáo tài chính ${label}`, link });
    if (daysBetween(due, today) >= REPORT_ESCALATE_DAYS) await once(`fin-report-late:${kind}:${period}`, ['HOME-BOD-01'], { title: `Báo cáo tài chính ${label} quá hạn ${daysBetween(due, today)} ngày`, link });
  }
  return sent;
}
