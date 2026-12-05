import type { ControlAnomaly } from '../generated/prisma/client';
import type { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import type { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { BOD_SEAT, CONCLUDE_DAYS, daysLate, ESCALATE_DAYS, IC_SEAT, REPORT_DAYS } from './common';
import { RULES, runRules, type Rule } from './rules';

const DAY = 86_400_000;
const vn = (d: string) => d.split('-').reverse().join('/');

/** BC-D-05: IC-01 hears of each new alert once, as it is raised. */
export async function tellNewAnomalies(db: PrismaService, notifications: NotificationsService, created: ControlAnomaly[]): Promise<number> {
  if (!created.length) return 0;
  const to = await notifications.holdersOf(IC_SEAT);
  let sent = 0;
  for (const a of created) {
    if (!to.length || !(await db.reminderLog.createMany({ data: [{ key: `anomaly:${a.id}` }], skipDuplicates: true })).count) continue;
    await notifications.notify(to, { title: `Cảnh báo kiểm soát: ${a.title}`.slice(0, 300), body: RULES[a.rule as Rule], link: `/canh-bao?id=${a.id}` });
    sent++;
  }
  return sent;
}

/**
 * The internal control part of the hourly run: the rules, overdue recommendations (the owner, then BOD-01), high risks
 * not yet reported to the group, and checks past their conclusion date. Each alert is claimed once in reminderLog.
 */
export async function controlReminders(db: PrismaService, notifications: NotificationsService, now: Date): Promise<number> {
  const today = vnDay(now);
  let sent = 0;
  const once = async (key: string, people: string[], msg: { title: string; body?: string; link: string }) => {
    const to = [...new Set(people)];
    if (!to.length || !(await db.reminderLog.createMany({ data: [{ key }], skipDuplicates: true })).count) return;
    await notifications.notify(to, { ...msg, title: msg.title.slice(0, 300) });
    sent++;
  };

  const { created } = await runRules(db, now);
  sent += await tellNewAnomalies(db, notifications, created);

  const [ic, bod] = await Promise.all([notifications.holdersOf(IC_SEAT, now), notifications.holdersOf(BOD_SEAT, now)]);
  const late = await db.controlAction.findMany({ where: { status: 'OPEN', dueOn: { lt: new Date(today) }, check: { status: 'CONCLUDED' } }, select: { id: true, content: true, ownerSeat: true, dueOn: true, check: { select: { code: true } } } });
  for (const a of late) {
    const n = daysLate(a.dueOn, today);
    const msg = { title: `Kiến nghị quá hạn ${n} ngày: ${a.content}`, body: `${a.check.code} · hạn ${vn(day(a.dueOn)!)}`, link: `/theo-doi-kien-nghi?id=${a.id}` };
    await once(`ic-action-late:${a.id}`, [...(await notifications.holdersOf(a.ownerSeat, now)), ...ic], msg);
    if (n >= ESCALATE_DAYS) await once(`ic-action-escalate:${a.id}`, bod, msg);
  }

  const unreported = await db.risk.findMany({ where: { status: 'OPEN', reportedAt: null, highSince: { lte: new Date(now.getTime() - REPORT_DAYS * DAY) } }, select: { id: true, title: true, highSince: true } });
  for (const r of unreported) {
    await once(`ic-risk-report:${r.id}:${r.highSince!.toISOString()}`, [...bod, ...ic], { title: `Quá hạn báo cáo Tập đoàn rủi ro cao: ${r.title}`, body: `Hạn ${vn(addDays(vnDay(r.highSince!), REPORT_DAYS))}`, link: `/so-rui-ro?id=${r.id}` });
  }

  const overdue = await db.controlCheck.findMany({ where: { status: { in: ['FIELDWORK', 'DRAFT_REPORT'] }, endOn: { lt: new Date(addDays(today, -CONCLUDE_DAYS)) } }, select: { id: true, code: true, title: true, endOn: true } });
  for (const c of overdue) {
    await once(`ic-check-conclude:${c.id}`, ic, { title: `Quá hạn kết luận kiểm tra: ${c.code} · ${c.title}`, body: `Hạn ${vn(addDays(day(c.endOn)!, CONCLUDE_DAYS))}`, link: `/kiem-tra-noi-bo/${c.id}` });
  }
  return sent;
}
