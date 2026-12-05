import type { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import type { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { BAN_ACCOUNTANT, BAN_CARE, BAN_HEAD, BAN_MARKETING } from './ban';
import { channelReport } from './ban-marketing.controller';
import { banDebts } from './ban-debt.controller';
import { banProjects, SOURCE_LABEL } from './ban-rules';
import { quarterOf } from './lease';
import { leadLink } from './leads';
import { ticketLink } from './tickets.controller';

type Once = (key: string, people: string[], msg: { title: string; body?: string; link: string }) => Promise<void>;

/** The hourly bells of QT-03, QT-05, QT-11, QT-12 and QT-16 for the Ban; each goes out once (reminderLog). */
export async function banCrmReminders(db: PrismaService, notifications: NotificationsService, now: Date, once: Once): Promise<void> {
  const projects = await banProjects(db);
  if (!projects.length) return;
  const today = vnDay(now);
  const dom = Number(today.slice(8, 10));
  const seat = async (...codes: string[]) => (await Promise.all(codes.map((c) => notifications.holdersOf(c, now)))).flat();
  const head = await seat(BAN_HEAD);
  const lastMonth = addDays(`${today.slice(0, 8)}01`, -1).slice(0, 7);
  const nextMonth = addDays(`${today.slice(0, 8)}28`, 7).slice(0, 7);

  for (const p of projects) {
    const { crm, money: m, projectCode: code } = p;
    // QT-03 step 1: next month's plan, in the last days before it is due.
    if (dom >= crm.planDueDay - 3 && !(await db.saleMarketingPlan.count({ where: { projectCode: code, month: nextMonth } }))) {
      await once(`ban-plan:${code}:${nextMonth}${dom >= crm.planDueDay ? ':late' : ''}`, [...(await seat(BAN_MARKETING)), ...(dom >= crm.planDueDay ? head : [])], { title: `Kế hoạch marketing tháng ${nextMonth.slice(5)} dự án ${code} ${dom >= crm.planDueDay ? 'đã quá hạn' : `hạn ngày ${crm.planDueDay}`}`, link: '/marketing-ban' });
    }
    // Step 7: the Monday report, with the channels proposed for stopping.
    if (new Date(`${today}T00:00:00Z`).getUTCDay() === 1) {
      const r = await channelReport(db, code, crm.cplWeeks, today);
      const costly = r.costly.map((s) => SOURCE_LABEL[s] ?? s).join(', ');
      await once(`ban-channels:${code}:${today}`, [...(await seat(BAN_MARKETING)), ...head], { title: `Báo cáo kênh tuần dự án ${code}`, body: costly ? `Đề xuất dừng: ${costly} (chi phí mỗi khách gấp ${crm.cplFactor} lần bình quân ${crm.cplWeeks} tuần liền)` : 'Không kênh nào vượt ngưỡng chi phí', link: '/marketing-ban?tab=channels' });
    }
    // QT-11 step 7: last month's reconciliation by the day set; past it the Giám đốc Ban hears.
    if (!(await db.saleReconciliation.count({ where: { projectCode: code, month: lastMonth } }))) {
      const late = dom > m.reconcileDay;
      await once(`ban-reconcile:${code}:${lastMonth}${late ? ':late' : ''}`, [...(await seat(BAN_ACCOUNTANT)), ...(late ? head : [])], { title: `Biên bản đối soát tháng ${lastMonth.slice(5)} dự án ${code} ${late ? 'quá hạn' : `hạn ngày ${m.reconcileDay}`}`, link: '/cong-no-ban?tab=reconcile' });
    }
    // QT-11 steps 2, 4–6 on sale contracts; rent has its own marks in ban-reminders.ts.
    for (const d of (await banDebts(db, today, code)).filter((x) => x.kind === 'SALE')) {
      const link = `/cong-no-ban?q=${encodeURIComponent(d.ref)}`;
      const before = d.nextDue ? Math.round((Date.parse(d.nextDue) - Date.parse(today)) / 86_400_000) : -1;
      if (before === m.noticeDays || before === m.notice2Days) await once(`ban-due:${d.id}:${d.nextDue}:${before}`, [...(await seat(BAN_CARE)), ...(d.owner ? [d.owner] : [])], { title: `Gửi thông báo thanh toán: ${d.ref}`, body: `${d.debtor} · đến hạn sau ${before} ngày`, link });
      if (!d.late) continue;
      const since = addDays(today, -d.late);
      await once(`ban-late:${d.id}:${since}`, d.owner ? [d.owner] : head, { title: `Khách quá hạn: ${d.ref}`, body: `${d.debtor} · liên hệ trong 2 ngày, ghi lý do và ngày hẹn`, link });
      if (d.late >= m.letterDay) await once(`ban-letter:${d.id}:${since}`, [...(await seat(BAN_CARE)), ...head], { title: `Soạn văn bản nhắc nợ: ${d.ref}`, body: `${d.debtor} · quá hạn ${d.late} ngày, Giám đốc Ban ký`, link });
      if (d.late >= m.proposalDay) await once(`ban-proposal:${d.id}:${since}`, [...head, ...(await seat('HOME-ADM-02'))], { title: `Trình Tổng giám đốc biện pháp xử lý nợ: ${d.ref}`, body: `${d.debtor} · quá hạn ${d.late} ngày`, link });
    }
    // (a): money nobody placed within the days allowed.
    if (p.account) {
      const stale = await db.saleBankLine.findMany({ where: { account: p.account, receipt: null, status: 'OPEN', on: { lt: new Date(addDays(today, -m.unknownDays)) } }, select: { id: true, content: true } });
      for (const l of stale) await once(`ban-unknown:${l.id}`, [...(await seat(BAN_ACCOUNTANT)), ...(await seat('HOME-FIN-02'))], { title: 'Tiền về chưa rõ nội dung quá hạn làm rõ', body: l.content.slice(0, 200), link: '/cong-no-ban?tab=bank' });
    }
  }

  // QT-03 step 5: a lead not screened in the working hours allowed.
  for (const l of await db.saleLead.findMany({ where: { status: 'NEW', screenedAt: null, qualifyBy: { lt: now }, doNotContact: false }, select: { id: true, code: true, name: true } })) {
    await once(`ban-screen:${l.id}`, [...(await seat(BAN_MARKETING)), ...head], { title: `Quá hạn sàng lọc khách: ${l.name}`, body: l.code, link: leadLink(l.id) });
  }

  // QT-05 step 8: the start of a quarter, agents with no deal over the quarters set.
  const q = quarterOf(today);
  if (dom <= 10 && ['01', '04', '07', '10'].includes(today.slice(5, 7))) {
    const n = Math.max(...projects.map((p) => p.crm.agentIdleQuarters));
    const since = new Date(addDays(`${today.slice(0, 8)}01`, -n * 91));
    const idle = await db.saleAgent.count({ where: { owner: 'BAN', active: true, approvedAt: { lt: since }, contracts: { none: { signedOn: { gte: since } } } } });
    if (idle) await once(`ban-agents:${q}`, head, { title: `${idle} đại lý không có giao dịch ${n} quý liền`, body: 'Đánh giá quý và đề xuất chấm dứt', link: '/dai-ly?tab=review' });
  }

  // QT-12 steps 1, 4: last month's sheet in the first days; a published sheet past its complaint days waits to be sent.
  if (dom <= 3 && !(await db.saleBanCommission.count({ where: { month: lastMonth } }))) {
    await once(`ban-commission:${lastMonth}`, await seat(BAN_ACCOUNTANT), { title: `Lập bảng hoa hồng tháng ${lastMonth.slice(5)} của Ban`, body: 'Chốt giao dịch đạt mốc, tính và công bố trước ngày 03', link: '/hoa-hong-ban' });
  }
  for (const s of await db.saleBanCommission.findMany({ where: { status: 'PUBLISHED', complainBy: { lt: now } }, select: { id: true, month: true } })) {
    await once(`ban-commission-submit:${s.id}`, await seat(BAN_ACCOUNTANT), { title: `Hết hạn khiếu nại bảng hoa hồng tháng ${s.month.slice(5)}`, body: 'Trả lời khiếu nại và trình Giám đốc Ban duyệt', link: `/hoa-hong-ban/${s.id}` });
  }

  // QT-16 step 7: a Ban ticket past its deadline goes to the Giám đốc Ban.
  const codes = projects.map((p) => p.projectCode);
  for (const t of await db.saleTicket.findMany({ where: { projectCode: { in: codes }, status: { notIn: ['CLOSED', 'ESCALATED'] }, OR: [{ resolveBy: { lt: now } }, { answeredAt: null, respondBy: { lt: now } }] }, select: { id: true, code: true, title: true, assignedSeat: true, resolveBy: true } })) {
    const resolveLate = t.resolveBy < now;
    if (resolveLate) await db.saleTicket.update({ where: { id: t.id }, data: { status: 'ESCALATED', escalatedAt: now } });
    await once(`ban-ticket:${t.id}:${resolveLate ? 'resolve' : 'respond'}`, [...head, ...(t.assignedSeat ? await seat(t.assignedSeat) : [])], { title: `Phiếu phản ánh quá hạn ${resolveLate ? 'xử lý' : 'phản hồi'}: ${t.code}`, body: t.title, link: ticketLink(t.id) });
  }
}
