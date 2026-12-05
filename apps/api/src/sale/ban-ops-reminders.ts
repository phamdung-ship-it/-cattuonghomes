import type { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import type { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { BAN_ACCOUNTANT, BAN_HEAD } from './ban';
import { dataChecks } from './ban-data.controller';
import { kpiLink } from './ban-kpi.controller';
import { lockWeek, reportLink } from './ban-report.controller';
import { banProjects, mondayOf } from './ban-rules';

type Once = (key: string, people: string[], msg: { title: string; body?: string; link: string }) => Promise<void>;
const MONTHLY_SERIES = 'Họp tháng Ban Dự án Kinh doanh';

/** The hourly bells and the Friday lock of QT-13, QT-18, QT-19 and QT-20; each bell goes out once (reminderLog). */
export async function banOpsReminders(db: PrismaService, notifications: NotificationsService, now: Date, once: Once): Promise<void> {
  const projects = await banProjects(db);
  if (!projects.length) return;
  const r = projects[0]!.ops;
  const today = vnDay(now);
  const dom = Number(today.slice(8, 10));
  const hour = (now.getUTCHours() + 7) % 24;
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
  const seat = async (...codes: string[]) => (await Promise.all(codes.map((c) => notifications.holdersOf(c, now)))).flat();
  const head = await seat(BAN_HEAD);
  const accountant = await seat(BAN_ACCOUNTANT);
  const month = today.slice(0, 7);
  const lastMonth = addDays(`${month}-01`, -1).slice(0, 7);
  const nextMonth = addDays(`${month}-28`, 7).slice(0, 7);

  // QT-13 (a): papers of a spend approved by phone, past their day.
  const urgent = await db.spendRequest.findMany({ where: { urgent: true, papersDue: { lt: new Date(today) }, status: { notIn: ['REJECTED', 'CANCELLED'] } }, select: { id: true, code: true, purpose: true, createdById: true } });
  for (const s of urgent) {
    if (await db.storedFile.count({ where: { ownerType: 'spend', ownerId: s.id, deletedAt: null } })) continue;
    await once(`ban-urgent-papers:${s.id}:${today}`, [s.createdById, ...accountant, ...head], { title: `Chưa hoàn thiện chứng từ khoản chi khẩn ${s.code}`, body: s.purpose, link: `/de-nghi-chi/${s.id}` });
  }

  // QT-18 step 3, 5, 6: next month given by the 28th, last month closed by the 3rd and sent to HR by the 5th.
  if (dom >= r.kpiAssignDay - 2) {
    const given = await db.saleBanKpi.count({ where: { month: nextMonth, assignedAt: { not: null } } });
    if (!given) await once(`ban-kpi-assign:${nextMonth}${dom >= r.kpiAssignDay ? ':late' : ''}`, head, { title: `Giao KPI tháng ${nextMonth.slice(5)} ${dom >= r.kpiAssignDay ? 'đã quá hạn' : `trước ngày ${r.kpiAssignDay}`}`, link: kpiLink(nextMonth) });
  }
  const last = await db.saleBanKpiMonth.findUnique({ where: { month: lastMonth } });
  const lastGiven = await db.saleBanKpi.count({ where: { month: lastMonth, assignedAt: { not: null } } });
  if (lastGiven && (!last || last.status === 'OPEN') && dom >= r.kpiCloseDay) await once(`ban-kpi-close:${lastMonth}`, [...accountant, ...head], { title: `Chưa chốt KPI tháng ${lastMonth.slice(5)} (hạn ngày ${r.kpiCloseDay})`, link: kpiLink(lastMonth) });
  if (lastGiven && last?.status !== 'SENT' && dom >= r.kpiHrDay) await once(`ban-kpi-hr:${lastMonth}`, [...accountant, ...head], { title: `Chưa gửi Nhân sự kết quả KPI tháng ${lastMonth.slice(5)} (hạn ngày ${r.kpiHrDay})`, link: kpiLink(lastMonth) });

  // QT-19: figures locked at the set hour on Friday; the report due Monday morning.
  if (weekday === 5 && hour >= r.reportLockHour) {
    const rep = await lockWeek(db, mondayOf(today), null);
    await once(`ban-week-lock:${today}`, [...head, ...accountant], { title: 'Số liệu tuần của Ban đã khóa', body: 'Lập báo cáo tuần gửi Tổng giám đốc trước 9 giờ thứ Hai', link: reportLink(rep.id) });
  }
  if (weekday === 1 && hour >= r.reportSendHour) {
    const prev = await db.saleBanReport.findUnique({ where: { kind_weekOf: { kind: 'WEEKLY', weekOf: new Date(addDays(today, -7)) } } });
    if (prev && prev.status !== 'SENT') await once(`ban-week-late:${today}`, head, { title: 'Báo cáo tuần của Ban chưa gửi Tổng giám đốc', link: reportLink(prev.id) });
  }

  // QT-19: the monthly meeting before the 7th; two days ahead nobody has written its minutes, the Giám đốc Ban hears.
  if (dom >= 5 && dom <= 7) {
    const series = await db.meetingSeries.findFirst({ where: { title: MONTHLY_SERIES, active: true }, select: { id: true } });
    const held = series ? await db.meeting.count({ where: { seriesId: series.id, heldOn: { gte: new Date(`${month}-01`), lte: new Date(today) } } }) : 1;
    if (!held) await once(`ban-meeting:${month}`, head, { title: `Chưa họp tháng ${month.slice(5)} của Ban (trước ngày 07)`, link: '/lich-hop' });
  }

  // QT-20 step 3: Friday's data checks, to Kế toán Ban.
  if (weekday === 5) {
    const rows = await dataChecks(db);
    if (rows.length) await once(`ban-data:${today}`, accountant, { title: `${rows.length} lỗi dữ liệu của Ban cần giao người sửa`, body: `Sửa trong ${r.dataFixDays} ngày`, link: '/du-lieu-ban' });
  }

  // Step 5: papers lent and not back by their day.
  const late = await db.saleDocLoan.findMany({ where: { returnedOn: null, dueOn: { lt: new Date(today) } }, select: { id: true, code: true, document: true, borrowerId: true } });
  for (const l of late) await once(`ban-loan:${l.id}:${today}`, [l.borrowerId, ...accountant], { title: `Quá hạn trả hồ sơ gốc ${l.code}`, body: l.document, link: '/du-lieu-ban?tab=loans' });

  // QT-01 step 2: finance answers the reconciliation within the set days.
  const waiting = await db.saleStockCheck.findMany({ where: { status: 'SENT', updatedAt: { lt: new Date(now.getTime() - r.stockCheckDays * 86_400_000) } }, select: { id: true, projectCode: true } });
  for (const c of waiting) await once(`ban-stock-check:${c.id}`, [...(await seat('HOME-FIN-01', 'HOME-FIN-02')), ...head], { title: `Bảng đối chiếu tồn kho dự án ${c.projectCode} quá ${r.stockCheckDays} ngày chưa xác nhận`, link: `/ton-kho-ban?tab=reconcile&id=${c.id}` });
}
