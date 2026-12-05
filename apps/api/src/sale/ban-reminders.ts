import type { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import type { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { BAN_ACCOUNTANT, BAN_CARE, BAN_HEAD, BAN_LEASE, BAN_SALES, BAN_TITLES } from './ban';
import { CARE_RULES, LEASE_RULES, quarterOf, rulesOf } from './lease';

type Once = (key: string, people: string[], msg: { title: string; body?: string; link: string }) => Promise<void>;

/** The hourly bells of the Ban's leasing (QT-08…10, QT-06) and pink books (QT-14, QT-15); each goes out once (reminderLog). */
export async function banReminders(db: PrismaService, notifications: NotificationsService, now: Date, once: Once): Promise<void> {
  const today = vnDay(now);
  const seat = async (...codes: string[]) => (await Promise.all(codes.map((c) => notifications.holdersOf(c, now)))).flat();
  const settings = await db.saleSetting.findMany({ where: { owner: 'BAN' }, select: { projectCode: true, leaseRules: true, careRules: true } });
  if (!settings.length) return;
  const [head, lease] = [await seat(BAN_HEAD), await seat(BAN_LEASE)];

  for (const p of await db.saleLeaseProspect.findMany({ where: { status: 'NEW', contactBy: { lt: now } }, select: { id: true, code: true, name: true, assignedToId: true } })) {
    await once(`lease-prospect:${p.id}`, [...head, ...(p.assignedToId ? [p.assignedToId] : [])], { title: `Khách thuê quá hạn liên hệ: ${p.name}`, body: p.code, link: `/cho-thue?tab=prospects&id=${p.id}` });
  }

  for (const s of settings) {
    const r = rulesOf(s.leaseRules, LEASE_RULES);
    const c = rulesOf(s.careRules, CARE_RULES);
    const leases = await db.saleLease.findMany({
      where: { projectCode: s.projectCode, status: { in: ['SIGNED', 'ACTIVE', 'ENDING'] } },
      include: { periods: { where: { paidOn: null, dueOn: { lte: new Date(addDays(today, r.noticeDays)) } } }, lines: { where: { endedOn: null }, select: { unitId: true } } },
    });
    for (const l of leases) {
      const link = `/cho-thue/${l.id}`;
      for (const p of l.periods) {
        const due = day(p.dueOn)!;
        const late = Math.round((Date.parse(today) - Date.parse(due)) / 86_400_000);
        if (late < 0) await once(`rent-notice:${p.id}`, lease, { title: `Gửi thông báo thu tiền thuê ${l.code} kỳ ${p.no}`, body: `${l.tenantName} · hạn ${due.split('-').reverse().join('/')}`, link });
        if (late >= r.remind1Days) await once(`rent-r1:${p.id}`, lease, { title: `Tiền thuê quá hạn ${late} ngày: ${l.code} kỳ ${p.no}`, body: `${l.tenantName} · liên hệ trực tiếp người thuê`, link });
        if (late >= r.remind2Days) await once(`rent-r2:${p.id}`, [...lease, ...head], { title: `Gửi văn bản nhắc nợ tiền thuê: ${l.code} kỳ ${p.no}`, body: `${l.tenantName} · quá hạn ${late} ngày, Giám đốc Ban ký`, link });
        if (late >= r.debtDays && !p.debtAt) {
          await db.saleLeasePeriod.update({ where: { id: p.id }, data: { debtAt: now } });
          await once(`rent-debt:${p.id}`, [...head, ...(await seat(BAN_ACCOUNTANT, 'HOME-ADM-02'))], { title: `Chuyển xử lý nợ tiền thuê: ${l.code} kỳ ${p.no}`, body: `${l.tenantName} · quá hạn ${late} ngày, trình Tổng giám đốc biện pháp theo hợp đồng`, link: '/cong-no-ban?kind=RENT' });
        }
      }
      if (l.status !== 'ACTIVE' || !l.toOn) continue;
      const end = day(l.toOn)!;
      if (!l.option && end <= addDays(today, r.alertDays)) await once(`lease-expiry:${l.id}:${end}`, [...lease, ...head, ...(await seat(BAN_SALES))], { title: `Hợp đồng thuê ${l.code} hết hạn ${end.split('-').reverse().join('/')}: chọn phương án`, body: `${l.tenantName} · gia hạn, thu hồi hoặc chào bán cho người thuê`, link });
      if (l.option === 'RENEW' && end <= addDays(today, r.extendDays)) await once(`lease-extend:${l.id}:${end}`, [...lease, ...head], { title: `Ký phụ lục gia hạn ${l.code} trước ${end.split('-').reverse().join('/')}`, link });
      const q = quarterOf(today);
      const qStart = `${q.slice(0, 4)}-${String((Number(q.slice(6)) - 1) * 3 + 1).padStart(2, '0')}-01`;
      const checked = await db.saleUnitSurvey.count({ where: { unitId: { in: l.lines.map((x) => x.unitId) }, surveyedOn: { gte: new Date(qStart) } } });
      if (!checked && l.lines.length) await once(`lease-check:${l.id}:${q}`, lease, { title: `Kiểm tra hiện trạng quý ${q.slice(6)}: ${l.code}`, body: `${l.tenantName} · ${l.lines.length} căn, báo trước người thuê`, link });
    }

    for (const t of await db.saleRepair.findMany({ where: { projectCode: s.projectCode, status: { notIn: ['ACCEPTED', 'CLOSED', 'REJECTED'] }, OR: [{ respondedAt: null, respondBy: { lt: now } }, { doneAt: null, dueBy: { lt: now } }] }, select: { id: true, code: true, respondedAt: true, dueBy: true, doneAt: true } })) {
      const link = `/bao-tri?id=${t.id}`;
      if (!t.respondedAt) await once(`repair-respond:${t.id}`, [...lease, ...head], { title: `Phiếu bảo trì ${t.code} quá hạn phản hồi`, link });
      else if (t.dueBy && !t.doneAt) await once(`repair-due:${t.id}`, [...lease, ...head], { title: `Phiếu bảo trì ${t.code} quá hạn thi công`, link });
    }

    for (const o of await db.saleLeaseOffer.findMany({ where: { projectCode: s.projectCode, status: 'OPEN', reply: null, replyBy: { lt: new Date(today) } }, select: { id: true, code: true, createdById: true } })) {
      await once(`offer-reply:${o.id}`, [o.createdById, ...(await seat(BAN_SALES))], { title: `Hết hạn người thuê trả lời thư chào bán ${o.code}`, body: 'Ghi kết quả: căn chuyển nhóm B và mở bán kèm hợp đồng thuê', link: `/cho-thue?tab=offers&id=${o.id}` });
    }

    const fix = await db.saleTitle.findMany({ where: { projectCode: s.projectCode, returnedOn: { not: null }, issuedOn: null, fixBy: { lt: new Date(today) } }, select: { id: true, unitCode: true, fixBy: true } });
    for (const t of fix) await once(`title-fix:${t.id}:${day(t.fixBy)}`, [...(await seat(BAN_TITLES)), ...head], { title: `Hồ sơ sổ căn ${t.unitCode} bị trả lại, quá hạn bổ sung`, link: `/so-do?step=RETURNED` });
    const papers = await db.saleTitle.groupBy({ by: ['batchId'], where: { projectCode: s.projectCode, batchId: { not: null }, papersDoneOn: null, papersDueOn: { lt: new Date(today) } }, _count: true });
    for (const b of papers) await once(`title-papers:${b.batchId}:${today}`, await seat(BAN_CARE), { title: `Lô sổ đỏ: ${b._count} khách quá hạn nộp hồ sơ`, link: `/so-do/lo/${b.batchId}` });
    const idle = await db.saleTitle.count({ where: { projectCode: s.projectCode, issuedOn: { lt: new Date(addDays(today, -c.idleDays)) }, deliveredOn: null } });
    if (idle) await once(`title-idle:${s.projectCode}:${today.slice(0, 7)}`, [...head, ...(await seat(BAN_CARE))], { title: `${idle} sổ dự án ${s.projectCode} chưa có người nhận sau ${c.idleDays} ngày`, body: 'Gửi thông báo lần hai bằng văn bản', link: `/so-do?idle=true` });
  }

  // QT-15 control point: the safe is counted every month with Kế toán Ban.
  const month = today.slice(0, 7);
  if (Number(today.slice(8, 10)) >= 25 && (await db.saleTitle.count({ where: { issuedOn: { not: null }, deliveredOn: null } })) && !(await db.saleTitleCount.findUnique({ where: { month }, select: { id: true } }))) {
    await once(`title-count:${month}`, await seat(BAN_TITLES, BAN_ACCOUNTANT), { title: `Kiểm kê kho sổ tháng ${month.slice(5)}/${month.slice(0, 4)}`, link: '/so-do?tab=stock' });
  }
}
