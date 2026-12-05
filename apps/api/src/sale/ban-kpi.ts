import type { PrismaClient } from '../generated/prisma/client';
import { BAN_ACCOUNTANT, BAN_CARE, BAN_LEASE, BAN_MARKETING, BAN_SALES, BAN_TITLES } from './ban';
import { banProjects, OPS_RULES, type OpsRules } from './ban-rules';
import { big } from './common';

/** QT-18 step 3: what a KPI item can measure, each read straight from the data (Quy chế Điều 10–15). MANUAL is typed at closing. */
export const KPI_METRICS: Record<string, { label: string; unit: string; down?: boolean; personal?: boolean }> = {
  SIGNED_VALUE: { label: 'Doanh thu ký', unit: 'đ', personal: true },
  COLLECTED: { label: 'Tiền thực thu', unit: 'đ', personal: true },
  DEPOSITS: { label: 'Số cọc mới', unit: 'căn', personal: true },
  VISIT_TO_DEPOSIT: { label: 'Tỷ lệ chuyển đổi từ xem sản phẩm sang đặt cọc', unit: '%', personal: true },
  STOCK_SOLD: { label: 'Tỷ lệ tồn kho đã ký hợp đồng trong năm', unit: '%' },
  QUALIFIED_LEADS: { label: 'Khách hàng tiềm năng đạt chuẩn', unit: 'khách' },
  COST_PER_LEAD: { label: 'Chi phí mỗi khách đạt chuẩn', unit: 'đ', down: true },
  VISIT_RATE: { label: 'Tỷ lệ khách đạt chuẩn đến xem sản phẩm', unit: '%' },
  OCCUPANCY: { label: 'Tỷ lệ lấp đầy sản phẩm chưa bán', unit: '%' },
  RENT_ON_TIME: { label: 'Tỷ lệ thu tiền thuê đúng hạn', unit: '%' },
  LEASES_NEW: { label: 'Hợp đồng thuê mới, gia hạn', unit: 'hợp đồng' },
  RENT_COLLECTED: { label: 'Tiền thuê thực thu', unit: 'đ' },
  OVERDUE_30: { label: 'Nợ quá hạn trên 30 ngày so với phải thu', unit: '%', down: true },
  RECONCILE_DIFF: { label: 'Dự án đối soát còn chênh lệch', unit: 'dự án', down: true },
  TICKETS_24H: { label: 'Phản ánh được phản hồi trong 24 giờ', unit: '%' },
  REFERRALS: { label: 'Khách hàng được giới thiệu', unit: 'khách' },
  TITLES_FILED: { label: 'Hồ sơ sổ đỏ đã nộp', unit: 'hồ sơ' },
  TITLES_DELIVERED: { label: 'Sổ đã trả khách', unit: 'sổ' },
  TITLES_RETURNED: { label: 'Tỷ lệ hồ sơ bị trả lại', unit: '%', down: true },
  MANUAL: { label: 'Chỉ tiêu theo công việc', unit: '' },
};

export interface KpiItem { metric: string; name: string; unit: string; weight: number; target: number; actual: number | null; down: boolean }

const item = (metric: string, weight: number, name?: string): KpiItem => ({ metric, name: name ?? KPI_METRICS[metric]!.label, unit: KPI_METRICS[metric]!.unit, weight, target: 0, actual: null, down: !!KPI_METRICS[metric]!.down });

/** The Quy chế's measures per seat as a starting sheet; the Giám đốc Ban sets the targets and may change everything. */
export const KPI_TEMPLATES: Record<string, KpiItem[]> = {
  [BAN_MARKETING]: [item('QUALIFIED_LEADS', 40), item('COST_PER_LEAD', 30), item('VISIT_RATE', 30)],
  [BAN_LEASE]: [item('OCCUPANCY', 40), item('RENT_ON_TIME', 30), item('LEASES_NEW', 30)],
  [BAN_ACCOUNTANT]: [item('RECONCILE_DIFF', 40), item('OVERDUE_30', 40), item('MANUAL', 20, 'Bảng hoa hồng đúng hạn')],
  [BAN_SALES]: [item('SIGNED_VALUE', 40), item('COLLECTED', 40), item('VISIT_TO_DEPOSIT', 20)],
  [BAN_CARE]: [item('TICKETS_24H', 50), item('REFERRALS', 20), item('MANUAL', 30, 'Hồ sơ khách hàng đủ ngay lần đầu')],
  [BAN_TITLES]: [item('TITLES_FILED', 30), item('TITLES_DELIVERED', 50), item('TITLES_RETURNED', 20)],
};
export const KPI_SEATS = Object.keys(KPI_TEMPLATES);
/** Điều 17.1: the seats sharing the support fund by their KPI. */
export const SUPPORT_SEATS = [BAN_MARKETING, BAN_CARE, BAN_ACCOUNTANT, BAN_LEASE];

/** One item's completion in percent, capped: above target is better, or below it for a `down` measure. */
export function completion(actual: number | null, target: number, down: boolean, cap: number): number {
  if (actual === null) return 0;
  let r: number;
  if (down) r = actual <= 0 ? 100 : target <= 0 ? 0 : (target / actual) * 100;
  else r = target <= 0 ? (actual > 0 ? 100 : 0) : (actual / target) * 100;
  return Math.min(cap, Math.max(0, r));
}

/** BM-22 total: the weighted completion of the items, two decimals. */
export function kpiScore(items: Pick<KpiItem, 'actual' | 'target' | 'down' | 'weight'>[], cap: number): number {
  return Math.round(items.reduce((s, i) => s + (i.weight * completion(i.actual, i.target, i.down, cap)) / 100, 0) * 100) / 100;
}

/** Điều 16.3: performance pay in percent of its maximum: nothing below the floor, the score itself up to the cap. */
export function payRate(score: number, r: Pick<OpsRules, 'kpiFloor' | 'kpiCap'>): number {
  return score < r.kpiFloor ? 0 : Math.min(score, r.kpiCap);
}

/** Step 3: at most `kpiMaxItems` items whose weights add to 100, each with a known measure and a target. Returns why not, or null. */
export function checkItems(items: KpiItem[], r: Pick<OpsRules, 'kpiMaxItems'> = OPS_RULES): string | null {
  if (!items.length || items.length > r.kpiMaxItems) return `Mỗi người từ 1 đến ${r.kpiMaxItems} chỉ tiêu.`;
  if (items.some((i) => !KPI_METRICS[i.metric])) return 'Có chỉ tiêu không đo được từ hệ thống.';
  if (items.some((i) => !(i.weight > 0))) return 'Trọng số mỗi chỉ tiêu phải lớn hơn 0.';
  if (Math.abs(items.reduce((s, i) => s + i.weight, 0) - 100) > 0.001) return 'Tổng trọng số phải bằng 100 %.';
  if (items.some((i) => i.target < 0 || (!i.down && i.metric !== 'MANUAL' && i.target <= 0))) return 'Nhập kế hoạch cho từng chỉ tiêu.';
  return null;
}

/** QT-18 (c): the latest closed months, newest first, all below the floor for `kpiLowMonths` months running. */
export function lowRun(scores: (number | null)[], r: Pick<OpsRules, 'kpiFloor' | 'kpiLowMonths'>): boolean {
  const last = scores.slice(0, r.kpiLowMonths);
  return last.length === r.kpiLowMonths && last.every((s) => s !== null && s < r.kpiFloor);
}

const pctOf = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 10_000) / 100 : 0);
const range = (month: string) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return { from: new Date(Date.UTC(y, m - 1, 1)), to: new Date(Date.UTC(y, m, 1)), year: y };
};
const UNSOLD = ['NOT_LAUNCHED', 'AVAILABLE', 'RESERVED', 'DEPOSITED', 'LEASED', 'BLOCKED'] as const;

/**
 * Each measure for a month from the Ban's data. `userId` narrows the personal measures to a consultant's own deals; for every
 * other seat the measure is the Ban's. Occupancy and overdue debt are read as they stand today (no history is kept of them).
 */
export async function measure(db: PrismaClient, metric: string, month: string, userId: string | null): Promise<number | null> {
  const codes = (await banProjects(db)).map((p) => p.projectCode);
  const { from, to, year } = range(month);
  const inMonth = { gte: from, lt: to };
  const mine = userId && KPI_METRICS[metric]?.personal ? userId : null;
  switch (metric) {
    case 'SIGNED_VALUE': {
      const ks = await db.saleContract.findMany({ where: { projectCode: { in: codes }, signedOn: inMonth, status: { in: ['SIGNED', 'LIQUIDATING'] }, legacy: false }, select: { price: true, discount: true, salesUserId: true, shares: true } });
      return ks.reduce((s, k) => {
        const value = Number(big(k.price) - big(k.discount));
        if (!mine) return s + value;
        const shares = (k.shares as { userId: string; percent: number }[]) ?? [];
        const share = shares.length ? (shares.find((x) => x.userId === mine)?.percent ?? 0) : k.salesUserId === mine ? 100 : 0;
        return s + Math.round((value * share) / 100);
      }, 0);
    }
    case 'COLLECTED': {
      const bookings = await db.saleBooking.findMany({ where: { unit: { projectCode: { in: codes } }, depositOn: { not: null }, ...(mine && { salesUserId: mine }) }, select: { id: true } });
      const rs = await db.saleReceipt.aggregate({
        where: { paidOn: inMonth, kind: { not: 'PENALTY' }, OR: [{ contract: { projectCode: { in: codes }, ...(mine && { salesUserId: mine }) } }, { bookingId: { in: bookings.map((x) => x.id) } }] },
        _sum: { amount: true },
      });
      return Number(big(rs._sum.amount));
    }
    case 'DEPOSITS':
      return db.saleBooking.count({ where: { depositOn: inMonth, unit: { projectCode: { in: codes } }, ...(mine && { salesUserId: mine }) } });
    case 'VISIT_TO_DEPOSIT': {
      const [visits, deposits] = await Promise.all([
        db.saleInteraction.count({ where: { kind: 'VISIT', at: inMonth, lead: { projectCode: { in: codes } }, ...(mine && { userId: mine }) } }),
        db.saleBooking.count({ where: { depositOn: inMonth, unit: { projectCode: { in: codes } }, ...(mine && { salesUserId: mine }) } }),
      ]);
      return pctOf(deposits, visits);
    }
    case 'STOCK_SOLD': {
      const [sold, left] = await Promise.all([
        db.saleContract.count({ where: { projectCode: { in: codes }, signedOn: { gte: new Date(Date.UTC(year, 0, 1)), lt: to }, status: { in: ['SIGNED', 'LIQUIDATING'] }, legacy: false } }),
        db.saleUnit.count({ where: { projectCode: { in: codes }, status: { in: [...UNSOLD] } } }),
      ]);
      return pctOf(sold, sold + left);
    }
    case 'QUALIFIED_LEADS':
      return db.saleLead.count({ where: { projectCode: { in: codes }, screenedAt: inMonth, status: { not: 'LOST' } } });
    case 'COST_PER_LEAD': {
      const [spend, leads] = await Promise.all([
        db.saleChannelSpend.aggregate({ where: { projectCode: { in: codes }, weekOf: inMonth }, _sum: { amount: true } }),
        db.saleLead.count({ where: { projectCode: { in: codes }, screenedAt: inMonth, status: { not: 'LOST' } } }),
      ]);
      return leads ? Math.round(Number(big(spend._sum.amount)) / leads) : Number(big(spend._sum.amount)) ? Number(big(spend._sum.amount)) : 0;
    }
    case 'VISIT_RATE': {
      const leads = await db.saleLead.findMany({ where: { projectCode: { in: codes }, screenedAt: inMonth, status: { not: 'LOST' } }, select: { id: true } });
      const seen = await db.saleInteraction.findMany({ where: { kind: 'VISIT', leadId: { in: leads.map((l) => l.id) } }, select: { leadId: true }, distinct: ['leadId'] });
      return pctOf(seen.length, leads.length);
    }
    case 'OCCUPANCY': {
      const [leased, unsold] = await Promise.all([
        db.saleUnit.count({ where: { projectCode: { in: codes }, status: 'LEASED' } }),
        db.saleUnit.count({ where: { projectCode: { in: codes }, status: { in: [...UNSOLD] } } }),
      ]);
      return pctOf(leased, unsold);
    }
    case 'RENT_ON_TIME': {
      const ps = await db.saleLeasePeriod.findMany({ where: { dueOn: inMonth, lease: { projectCode: { in: codes } } }, select: { amount: true, paidAmount: true, paidOn: true, dueOn: true } });
      return pctOf(ps.filter((p) => big(p.paidAmount) >= big(p.amount) && p.paidOn && p.paidOn <= p.dueOn).length, ps.length);
    }
    case 'LEASES_NEW': {
      const leases = await db.saleLease.findMany({ where: { projectCode: { in: codes } }, select: { moneyAt: true, legacy: true, extensions: true } });
      const m = month;
      return leases.reduce((n, l) => n + (!l.legacy && l.moneyAt && l.moneyAt >= from && l.moneyAt < to ? 1 : 0) + (l.extensions as { status: string; signedOn: string | null }[]).filter((e) => e.status === 'SIGNED' && e.signedOn?.slice(0, 7) === m).length, 0);
    }
    case 'RENT_COLLECTED': {
      const ps = await db.saleLeasePeriod.aggregate({ where: { paidOn: inMonth, lease: { projectCode: { in: codes } } }, _sum: { paidAmount: true } });
      return Number(big(ps._sum.paidAmount));
    }
    case 'OVERDUE_30': {
      const cut = new Date(Date.now() - 30 * 86_400_000);
      const open = await db.saleInstallment.findMany({ where: { contract: { projectCode: { in: codes }, status: 'SIGNED' } }, select: { amount: true, paidAmount: true, dueOn: true } });
      const owed = open.reduce((s, i) => s + Number(big(i.amount) - big(i.paidAmount)), 0);
      const late = open.filter((i) => i.dueOn < cut).reduce((s, i) => s + Number(big(i.amount) - big(i.paidAmount)), 0);
      return pctOf(late, owed);
    }
    case 'RECONCILE_DIFF': {
      const recs = await db.saleReconciliation.findMany({ where: { projectCode: { in: codes }, month }, select: { projectCode: true, collected: true, bookCollected: true } });
      return codes.length - recs.filter((r) => r.bookCollected !== null && big(r.bookCollected) === big(r.collected)).length;
    }
    case 'TICKETS_24H': {
      const ts = await db.saleTicket.findMany({ where: { projectCode: { in: codes }, createdAt: inMonth }, select: { createdAt: true, answeredAt: true } });
      return pctOf(ts.filter((t) => t.answeredAt && t.answeredAt.getTime() - t.createdAt.getTime() <= 24 * 3_600_000).length, ts.length);
    }
    case 'REFERRALS':
      return db.saleLead.count({ where: { projectCode: { in: codes }, source: 'REFERRAL', createdAt: inMonth } });
    case 'TITLES_FILED':
      return db.saleTitle.count({ where: { projectCode: { in: codes }, submittedOn: inMonth } });
    case 'TITLES_DELIVERED':
      return db.saleTitle.count({ where: { projectCode: { in: codes }, deliveredOn: inMonth, recordNo: { not: '' } } });
    case 'TITLES_RETURNED': {
      const [returned, filed] = await Promise.all([
        db.saleTitle.count({ where: { projectCode: { in: codes }, returnedOn: inMonth } }),
        db.saleTitle.count({ where: { projectCode: { in: codes }, submittedOn: inMonth } }),
      ]);
      return pctOf(returned, filed);
    }
    default:
      return null;
  }
}

/** The items with their actuals read now; a MANUAL item keeps what was typed. */
export async function withActuals(db: PrismaClient, items: KpiItem[], month: string, userId: string, positionCode: string): Promise<KpiItem[]> {
  const personal = positionCode === BAN_SALES ? userId : null;
  return Promise.all(items.map(async (i) => (i.metric === 'MANUAL' ? i : { ...i, actual: await measure(db, i.metric, month, personal) })));
}
