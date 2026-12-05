import type { NotificationsService } from '../notifications/notifications.service';
import type { PrismaService } from '../prisma.service';
import { vnDate } from '../sale/deal';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { REMIND_AT } from '../legal-entities/record';
import { legalSetting, today } from './common';
import { ensurePeriods, remindPeriods } from './compliance';

const LEGAL = 'HOME-ADM-02';
const HEAD = 'HOME-ADM-01';

/** The Pháp chế bells of the hourly run; each is claimed in reminderLog so it goes out once. */
export async function legalReminders(db: PrismaService, notifications: NotificationsService, now: Date): Promise<number> {
  const t = today(now);
  const s = await legalSetting(db);
  let sent = 0;
  const once = async (key: string, seats: string[], msg: { title: string; body?: string; link: string }) => {
    const people = [...new Set((await Promise.all(seats.map((x) => notifications.holdersOf(x, now)))).flat())];
    if (!people.length) return;
    if (!(await db.reminderLog.createMany({ data: [{ key }], skipDuplicates: true })).count) return;
    await notifications.notify(people, msg);
    sent++;
  };

  // QT-PC-01: 3 (complex 7) working days; Pháp chế hears the day before, its head once it is late.
  for (const r of await db.legalReview.findMany({ where: { status: 'OPEN', dueOn: { lte: new Date(addDays(t, 1)) } }, select: { id: true, subject: true, dueOn: true, round: true } })) {
    const due = day(r.dueOn)!;
    const link = `/ra-soat-phap-ly?id=${r.id}`;
    if (due >= t) await once(`legal-review:${r.id}:${r.round}:soon`, [LEGAL], { title: `Hạn rà soát ${vnDate(due)}: ${r.subject}`.slice(0, 200), link });
    else await once(`legal-review:${r.id}:${r.round}:late`, [LEGAL, HEAD], { title: `Quá hạn rà soát pháp lý: ${r.subject}`.slice(0, 200), body: `Hạn ${vnDate(due)}.`, link });
  }

  // QT-PC-02: first assessment in 3 days, the plan in 10, the lessons 30 days after closing.
  for (const c of await db.legalCase.findMany({ where: { OR: [{ stage: 'RECEIVED', assessDue: { lt: new Date(t) } }, { stage: 'ASSESSED', planDue: { lt: new Date(t) } }, { stage: 'CLOSED', lessonsAt: null, closedOn: { lt: new Date(addDays(t, -s.lessonsDays)) } }] }, select: { id: true, title: true, stage: true } })) {
    const what = c.stage === 'RECEIVED' ? 'đánh giá ban đầu' : c.stage === 'ASSESSED' ? 'trình phương án' : 'ghi bài học kinh nghiệm';
    await once(`legal-case:${c.id}:${c.stage}`, [LEGAL, HEAD], { title: `Quá hạn ${what}: ${c.title}`.slice(0, 200), link: `/tranh-chap?id=${c.id}` });
  }

  // A procedural time limit missed loses the case: a week ahead, the day before, and on the day it passes.
  for (const d of await db.legalCaseDeadline.findMany({ where: { doneAt: null, dueOn: { lte: new Date(addDays(t, 7)) } }, select: { id: true, title: true, dueOn: true, case: { select: { id: true, title: true } } } })) {
    const due = day(d.dueOn)!;
    const stage = due < t ? 'late' : due <= addDays(t, 1) ? 'd1' : 'd7';
    await once(`legal-deadline:${d.id}:${stage}`, stage === 'd7' ? [LEGAL] : [LEGAL, HEAD], { title: `${stage === 'late' ? 'Đã qua' : 'Sắp đến'} thời hạn tố tụng ${vnDate(due)}: ${d.title}`.slice(0, 200), body: d.case.title, link: `/tranh-chap?id=${d.case.id}` });
  }

  // Spec v3 §6: each duty's current period, reminded at the configured milestones by bell and e-mail.
  await ensurePeriods(db);
  sent += await remindPeriods(db, notifications, now);
  // LG-03 / QC-05 Điều 5: licences are flagged ahead.
  for (const r of await db.legalRecord.findMany({ where: { revoked: false, expiresOn: { lte: new Date(addDays(t, s.noticeDays)) } }, select: { id: true, name: true, expiresOn: true, ownerSeat: true } })) {
    const due = day(r.expiresOn)!;
    const stage = due < t ? 'expired' : 'notice';
    await once(`legal-record:${r.id}:${due}:${stage}`, [r.ownerSeat, LEGAL], { title: `${stage === 'expired' ? 'Đã hết hạn' : 'Sắp hết hạn'} ${vnDate(due)}: ${r.name}`.slice(0, 200), link: '/giay-phep' });
  }

  for (const k of await db.lawChangeTask.findMany({ where: { doneAt: null, dueOn: { lt: new Date(t) } }, select: { id: true, ownerSeat: true, content: true, lawChange: { select: { title: true } } } })) {
    await once(`legal-law-task:${k.id}:late`, [k.ownerSeat, LEGAL], { title: `Quá hạn rà soát theo văn bản mới: ${k.lawChange.title}`.slice(0, 200), body: k.content.slice(0, 200), link: '/ho-so-phap-ly?tab=viec' });
  }
  // Spec v3 §5.3 «UQ và nhắc hạn»: 30, 14, 7, 3 and 0 days before a power of attorney ends and the day after, to its holder and
  // Pháp chế, by bell and e-mail. A stage missed while the server was down goes out at the next run.
  const legal = await notifications.holdersOf(LEGAL, now);
  for (const a of await db.signingAuthority.findMany({ where: { revokedOn: null, validTo: { gte: new Date(addDays(t, -1)), lte: new Date(addDays(t, REMIND_AT[0]!)) } } })) {
    const end = day(a.validTo)!;
    const left = Math.round((Date.parse(end) - Date.parse(t)) / 86_400_000);
    const stage = REMIND_AT.filter((x) => x >= left).at(-1)!;
    const people = [...new Set([...(a.granteeId ? [a.granteeId] : []), ...legal])];
    if (!people.length || !(await db.reminderLog.createMany({ data: [{ key: `authority:${a.id}:${end}:${stage}` }], skipDuplicates: true })).count) continue;
    const when = left > 0 ? `còn ${left} ngày, hết hạn ${vnDate(end)}` : left === 0 ? 'hết hạn hôm nay' : `đã hết hạn ngày ${vnDate(end)}`;
    await notifications.notify(people, { title: `Ủy quyền số ${a.number} ${when}`.slice(0, 200), body: `${a.granteeName} · ${a.entityCode}: ${a.scope}`.slice(0, 200), link: `/uy-quyen-nguoi-ky?id=${a.id}` }, {});
    sent++;
  }
  return sent;
}
