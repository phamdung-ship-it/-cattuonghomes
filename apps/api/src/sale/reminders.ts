import type { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import type { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { REPORT_DAYS } from './campaigns.controller';
import { BAN_HEAD, BAN_SALES } from './ban';
import { banCrmReminders } from './ban-crm-reminders';
import { banOpsReminders } from './ban-ops-reminders';
import { banReminders } from './ban-reminders';
import { contactDue, LEAD_MANAGER, leadLink, leadSeat, nextAssignee } from './leads';
import { respondLate, resolveLate, ticketLink } from './tickets.controller';

/** QT-KD-05: the commission sheet is due by the 10th; SAL-01 hears on the 5th if last month's is not started. */
const COMMISSION_NOTICE_DAY = 5;
const COMMISSION_DUE_DAY = 10;
/** Older campaigns are left alone, so the first run does not flood the inbox. */
const LOOK_BACK_DAYS = 30;

/** The sales bells of the hourly run; each alert is claimed in reminderLog so it goes out once. */
export async function saleReminders(db: PrismaService, notifications: NotificationsService, now: Date): Promise<number> {
  const today = vnDay(now);
  let sent = 0;
  const managers = await notifications.holdersOf(LEAD_MANAGER, now);
  const once = async (key: string, people: string[], msg: { title: string; body?: string; link: string }) => {
    const to = [...new Set(people)];
    if (!to.length) return;
    if (!(await db.reminderLog.createMany({ data: [{ key }], skipDuplicates: true })).count) return;
    await notifications.notify(to, msg);
    sent++;
  };

  // QT-KD-01 step 4: a lead nobody called in time goes to the next person in its seat; a sàn's leads stay with the sàn.
  const due = await contactDue(db);
  const waiting = await db.saleLead.findMany({ where: { status: 'ASSIGNED', contactedAt: null, agentId: null, assignedAt: { not: null }, doNotContact: false }, select: { id: true, code: true, name: true, assignedToId: true, assignedAt: true, projectCode: true } });
  for (const l of waiting) {
    if (due(l)!.getTime() >= now.getTime()) continue;
    const seat = await leadSeat(db, l.projectCode);
    const heads = seat === BAN_SALES ? await notifications.holdersOf(BAN_HEAD, now) : managers;
    const to = await nextAssignee(db, notifications, l.assignedToId, seat);
    if (!to) {
      await once(`lead-uncontacted:${l.id}`, heads, { title: `Khách tiềm năng quá hạn liên hệ: ${l.name}`, body: l.code, link: leadLink(l.id) });
      continue;
    }
    await db.saleLead.update({ where: { id: l.id }, data: { assignedToId: to, assignedAt: now } });
    await notifications.notify([to], { title: `Khách tiềm năng chuyển cho bạn: ${l.name}`, body: `${l.code} · quá hạn chưa được liên hệ`, link: leadLink(l.id) });
    await notifications.notify(heads, { title: `Đã phân bổ lại khách tiềm năng ${l.code}`, body: `${l.name} · quá hạn chưa được liên hệ`, link: leadLink(l.id) });
    sent++;
  }

  // QT-04 control point, Ban projects: a lead with no interaction for the project's reclaim days is taken back and shared out again.
  for (const s of await db.saleSetting.findMany({ where: { owner: 'BAN' }, select: { projectCode: true, reclaimDays: true } })) {
    const since = new Date(now.getTime() - s.reclaimDays * 86_400_000);
    const idle = await db.saleLead.findMany({
      where: { projectCode: s.projectCode, agentId: null, doNotContact: false, assignedToId: { not: null }, status: { in: ['CONTACTED', 'QUALIFIED'] }, assignedAt: { lt: since }, interactions: { none: { at: { gte: since } } } },
      select: { id: true, code: true, name: true, assignedToId: true },
    });
    const heads = idle.length ? await notifications.holdersOf(BAN_HEAD, now) : [];
    for (const l of idle) {
      const to = await nextAssignee(db, notifications, l.assignedToId, BAN_SALES);
      await db.saleLead.update({ where: { id: l.id }, data: { assignedToId: to, assignedAt: now, ...(!to && { status: 'NEW' }) } });
      if (to) await notifications.notify([to], { title: `Khách tiềm năng chuyển cho bạn: ${l.name}`, body: `${l.code} · ${s.reclaimDays} ngày không tương tác`, link: leadLink(l.id) });
      await notifications.notify(heads, { title: `Đã thu hồi khách tiềm năng ${l.code}`, body: `${l.name} · ${s.reclaimDays} ngày không tương tác`, link: leadLink(l.id) });
      sent++;
    }
  }

  // QT-01 step 1: papers missing at the stock handover, past the day they were promised.
  for (const h of await db.saleStockHandover.findMany({ select: { id: true, code: true, missing: true } })) {
    const late = ((h.missing ?? []) as { item: string; dueOn: string; doneOn: string | null }[]).filter((m) => !m.doneOn && m.dueOn < today);
    if (late.length) await once(`stock-missing:${h.id}:${today}`, await notifications.holdersOf(BAN_HEAD, now), { title: `Biên bản ${h.code}: ${late.length} hồ sơ quá hạn bổ sung`, body: late.map((m) => m.item).join('; ').slice(0, 300), link: `/ton-kho-ban?tab=handovers&id=${h.id}` });
  }

  // QT-04 (d): a deposit not signed by its deadline goes to the Giám đốc Ban for QT-17.
  const unsigned = await db.saleBooking.findMany({ where: { status: { in: ['DEPOSITED', 'CONVERTED'] }, signBy: { lt: new Date(today) }, OR: [{ contract: null }, { contract: { status: { in: ['DRAFT', 'LEGAL_REVIEW', 'READY'] } } }] }, select: { id: true, code: true, salesUserId: true, unit: { select: { code: true } } } });
  for (const b of unsigned) {
    await once(`sign-late:${b.id}`, [b.salesUserId, ...(await notifications.holdersOf(BAN_HEAD, now))], { title: `Quá hạn ký hợp đồng: ${b.code}`, body: `Căn ${b.unit.code} · xử lý theo quy trình hủy cọc`, link: `/booking?id=${b.id}` });
  }

  const dom = Number(today.slice(8, 10));
  if (dom >= COMMISSION_NOTICE_DAY && dom <= COMMISSION_DUE_DAY) {
    const last = addDays(`${today.slice(0, 8)}01`, -1).slice(0, 7);
    if (!(await db.saleCommission.findUnique({ where: { month: last }, select: { id: true } }))) {
      await once(`sale-commission:${last}`, managers, { title: `Chưa lập bảng hoa hồng tháng ${last}`, body: `Hạn đối soát ngày ${COMMISSION_DUE_DAY}`, link: '/dai-ly?tab=commissions' });
    }
  }

  // Điều 14: the result report is due 15 days after the campaign ends.
  const ended = await db.saleCampaign.findMany({
    where: { status: 'APPROVED', result: '', toOn: { lte: new Date(addDays(today, -REPORT_DAYS)), gte: new Date(addDays(today, -REPORT_DAYS - LOOK_BACK_DAYS)) } },
    select: { id: true, code: true, name: true, toOn: true, createdById: true },
  });
  for (const c of ended) {
    await once(`campaign-report:${c.id}`, [c.createdById, ...managers], { title: `Đến hạn báo cáo kết quả chiến dịch ${c.code}`, body: `${c.name} · kết thúc ${day(c.toOn)!.split('-').reverse().join('/')}`, link: '/marketing' });
  }

  // QT-KD-04: answer within a day, settle within seven (thirty for legal); a breach goes to the seat and SAL-01.
  const banCodes = (await db.saleSetting.findMany({ where: { owner: 'BAN' }, select: { projectCode: true } })).map((x) => x.projectCode);
  // Ban tickets escalate to the Giám đốc Ban in ban-crm-reminders.ts.
  const open = await db.saleTicket.findMany({
    where: { status: { not: 'CLOSED' }, OR: [{ projectCode: null }, { projectCode: { notIn: banCodes } }], AND: [{ OR: [{ resolveBy: { lt: now } }, { answeredAt: null, respondBy: { lt: now } }] }] },
    select: { id: true, code: true, title: true, status: true, answeredAt: true, respondBy: true, resolveBy: true, assignedSeat: true, createdById: true },
  });
  for (const t of open) {
    const people = [...(t.assignedSeat ? await notifications.holdersOf(t.assignedSeat, now) : []), ...managers];
    if (respondLate(t, now)) await once(`ticket-respond:${t.id}`, people, { title: `Quá hạn phản hồi khách: ${t.code}`, body: t.title, link: ticketLink(t.id) });
    if (resolveLate(t, now)) await once(`ticket-resolve:${t.id}`, [...people, ...(t.createdById ? [t.createdById] : [])], { title: `Quá hạn giải quyết: ${t.code}`, body: t.title, link: ticketLink(t.id) });
  }
  await banReminders(db, notifications, now, once);
  await banCrmReminders(db, notifications, now, once);
  await banOpsReminders(db, notifications, now, once);
  return sent;
}
