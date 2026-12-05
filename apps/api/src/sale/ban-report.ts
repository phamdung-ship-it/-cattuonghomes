import type { PrismaClient } from '../generated/prisma/client';
import { banProjects } from './ban-rules';
import { big } from './common';

/** BM-23's rows: sales, leases, money, pink books, and the care line. A `level` is read as it stands; a flow is summed over the period. */
export const REPORT_ROWS = [
  { key: 'QUALIFIED_LEADS', group: 'Bán', label: 'Số khách đạt chuẩn mới', unit: 'khách', level: false, down: false },
  { key: 'VISITS', group: 'Bán', label: 'Số lượt xem sản phẩm', unit: 'lượt', level: false, down: false },
  { key: 'DEPOSITS', group: 'Bán', label: 'Số cọc mới', unit: 'căn', level: false, down: false },
  { key: 'SIGNED_VALUE', group: 'Bán', label: 'Doanh thu ký', unit: 'đ', level: false, down: false },
  { key: 'OCCUPANCY', group: 'Thuê', label: 'Tỷ lệ lấp đầy', unit: '%', level: true, down: false },
  { key: 'LEASES_NEW', group: 'Thuê', label: 'Hợp đồng thuê mới, gia hạn', unit: 'hợp đồng', level: false, down: false },
  { key: 'COLLECTED', group: 'Tiền', label: 'Thực thu từ bán', unit: 'đ', level: false, down: false },
  { key: 'RENT_COLLECTED', group: 'Tiền', label: 'Thực thu từ cho thuê', unit: 'đ', level: false, down: false },
  { key: 'OVERDUE_30', group: 'Tiền', label: 'Nợ quá hạn trên 30 ngày', unit: 'đ', level: true, down: true },
  { key: 'TITLES_FILED', group: 'Sổ đỏ', label: 'Hồ sơ đã nộp', unit: 'hồ sơ', level: false, down: false },
  { key: 'TITLES_DELIVERED', group: 'Sổ đỏ', label: 'Sổ đã trả khách', unit: 'sổ', level: false, down: false },
  { key: 'TICKETS_LATE', group: 'Chăm sóc', label: 'Phản ánh quá hạn', unit: 'phiếu', level: true, down: true },
] as const;
export type ReportKey = (typeof REPORT_ROWS)[number]['key'];
export interface Figure { week: number; month: number; monthPlan: number | null; year: number; yearPlan: number | null }
export type PlanMonths = { month: number; values: Partial<Record<ReportKey, number>> }[];

/** The month's plan of a row, and the year's: a flow adds its months, a level is what the year should end at (December). */
export function planOf(months: PlanMonths, key: ReportKey, month: number): { monthPlan: number | null; yearPlan: number | null } {
  const row = REPORT_ROWS.find((r) => r.key === key)!;
  const at = (m: number) => months.find((x) => x.month === m)?.values[key];
  const all = months.map((m) => m.values[key]).filter((v): v is number => typeof v === 'number');
  return { monthPlan: at(month) ?? null, yearPlan: row.level ? (at(12) ?? null) : all.length ? all.reduce((a, b) => a + b, 0) : null };
}

const UNSOLD = ['NOT_LAUNCHED', 'AVAILABLE', 'RESERVED', 'DEPOSITED', 'LEASED', 'BLOCKED'] as const;

/** One BM-23 figure of the Ban between two moments (a flow) or now (a level). */
export async function figure(db: PrismaClient, key: ReportKey, from: Date, to: Date): Promise<number> {
  const codes = (await banProjects(db)).map((p) => p.projectCode);
  const span = { gte: from, lt: to };
  switch (key) {
    case 'QUALIFIED_LEADS':
      return db.saleLead.count({ where: { projectCode: { in: codes }, screenedAt: span, status: { not: 'LOST' } } });
    case 'VISITS':
      return db.saleInteraction.count({ where: { kind: 'VISIT', at: span, lead: { projectCode: { in: codes } } } });
    case 'DEPOSITS':
      return db.saleBooking.count({ where: { depositOn: span, unit: { projectCode: { in: codes } } } });
    case 'SIGNED_VALUE': {
      const ks = await db.saleContract.findMany({ where: { projectCode: { in: codes }, signedOn: span, status: { in: ['SIGNED', 'LIQUIDATING'] }, legacy: false }, select: { price: true, discount: true } });
      return ks.reduce((s, k) => s + Number(big(k.price) - big(k.discount)), 0);
    }
    case 'OCCUPANCY': {
      const [leased, unsold] = await Promise.all([
        db.saleUnit.count({ where: { projectCode: { in: codes }, status: 'LEASED' } }),
        db.saleUnit.count({ where: { projectCode: { in: codes }, status: { in: [...UNSOLD] } } }),
      ]);
      return unsold ? Math.round((leased / unsold) * 10_000) / 100 : 0;
    }
    case 'LEASES_NEW': {
      const leases = await db.saleLease.findMany({ where: { projectCode: { in: codes } }, select: { moneyAt: true, legacy: true, extensions: true } });
      const f = from.toISOString().slice(0, 10), t = to.toISOString().slice(0, 10);
      return leases.reduce((n, l) => n + (!l.legacy && l.moneyAt && l.moneyAt >= from && l.moneyAt < to ? 1 : 0) + (l.extensions as { status: string; signedOn: string | null }[]).filter((e) => e.status === 'SIGNED' && !!e.signedOn && e.signedOn >= f && e.signedOn < t).length, 0);
    }
    case 'COLLECTED': {
      const bookings = await db.saleBooking.findMany({ where: { unit: { projectCode: { in: codes } }, depositOn: { not: null } }, select: { id: true } });
      const r = await db.saleReceipt.aggregate({ where: { paidOn: span, kind: { not: 'PENALTY' }, OR: [{ contract: { projectCode: { in: codes } } }, { bookingId: { in: bookings.map((b) => b.id) } }] }, _sum: { amount: true } });
      return Number(big(r._sum.amount));
    }
    case 'RENT_COLLECTED': {
      const r = await db.saleLeasePeriod.aggregate({ where: { paidOn: span, lease: { projectCode: { in: codes } } }, _sum: { paidAmount: true } });
      return Number(big(r._sum.paidAmount));
    }
    case 'OVERDUE_30': {
      const cut = new Date(Date.now() - 30 * 86_400_000);
      const late = await db.saleInstallment.findMany({ where: { dueOn: { lt: cut }, contract: { projectCode: { in: codes }, status: 'SIGNED' } }, select: { amount: true, paidAmount: true } });
      return late.reduce((s, i) => s + Math.max(0, Number(big(i.amount) - big(i.paidAmount))), 0);
    }
    case 'TITLES_FILED':
      return db.saleTitle.count({ where: { projectCode: { in: codes }, submittedOn: span } });
    case 'TITLES_DELIVERED':
      return db.saleTitle.count({ where: { projectCode: { in: codes }, deliveredOn: span, recordNo: { not: '' } } });
    case 'TICKETS_LATE':
      return db.saleTicket.count({ where: { projectCode: { in: codes }, status: 'ESCALATED' } });
  }
}

const utc = (d: string) => new Date(`${d}T00:00:00Z`);
const plusDays = (d: string, n: number) => new Date(utc(d).getTime() + n * 86_400_000).toISOString().slice(0, 10);

/** The three spans of a week's report: the week from its Monday, the month and the year of its Friday, all up to the week's end. */
export function spans(monday: string) {
  const friday = plusDays(monday, 4);
  const end = utc(plusDays(monday, 7));
  return { week: { from: utc(monday), to: end }, month: { from: utc(`${friday.slice(0, 7)}-01`), to: end }, year: { from: utc(`${friday.slice(0, 4)}-01-01`), to: end }, friday };
}

/** Every BM-23 row for the week of `monday`, against the year plan as it stands. */
export async function weekFigures(db: PrismaClient, monday: string): Promise<Record<ReportKey, Figure>> {
  const s = spans(monday);
  const plan = await db.saleBanPlan.findUnique({ where: { year: Number(s.friday.slice(0, 4)) } });
  const months = (plan?.months ?? []) as unknown as PlanMonths;
  const out = {} as Record<ReportKey, Figure>;
  for (const r of REPORT_ROWS) {
    const [week, month, year] = r.level ? await figure(db, r.key, s.week.from, s.week.to).then((v) => [v, v, v]) : await Promise.all([figure(db, r.key, s.week.from, s.week.to), figure(db, r.key, s.month.from, s.month.to), figure(db, r.key, s.year.from, s.year.to)]);
    out[r.key] = { week: week!, month: month!, year: year!, ...planOf(months, r.key, Number(s.friday.slice(5, 7))) };
  }
  return out;
}
