import { ForbiddenException } from '@nestjs/common';
import type { PrismaClient } from '../generated/prisma/client';
import { WorkCalendar } from '../schedule/calendar';

/** Ban Dự án Kinh doanh 2027: its approval lines, chosen instead of the Khối's when the project's owner is BAN. */
export const BAN_RULE = {
  price: 'SALE_PRICE_BAN',
  discount: 'SALE_DISCOUNT_BAN',
  discountOver: 'SALE_DISCOUNT_BAN_OVER',
  holdExtend: 'SALE_HOLD_EXTEND_BAN',
  signExtend: 'SALE_SIGN_EXTEND_BAN',
  cancel: 'SALE_CANCEL_BAN',
  liquidation: 'SALE_LIQUIDATION_BAN',
  leasePrice: 'SALE_LEASE_PRICE_BAN',
  lease: 'SALE_LEASE_BAN',
  leaseOff: 'SALE_LEASE_BAN_OFF',
  leaseEnd: 'SALE_LEASE_END_BAN',
  repair: 'SALE_REPAIR_BAN',
} as const;

export const BAN_HEAD = 'HOME-BKD-01';
export const BAN_SALES = 'HOME-BKD-05';
export const BAN_MARKETING = 'HOME-BKD-02';
export const BAN_LEASE = 'HOME-BKD-03';
export const BAN_ACCOUNTANT = 'HOME-BKD-04';
export const BAN_CARE = 'HOME-BKD-06';
export const BAN_TITLES = 'HOME-BKD-07';

export const GROUPS = ['A', 'B', 'C', 'D'] as const;
export const GROUP_LABEL: Record<string, string> = { A: 'A · Đang thuê, người thuê có thể mua', B: 'B · Đang thuê, người thuê không mua', C: 'C · Trống, dễ bán', D: 'D · Trống, khó bán' };
export const LEGAL_LABEL: Record<string, string> = { READY: 'Đủ điều kiện', READY_NOTED: 'Đủ điều kiện, có lưu ý', NOT_READY: 'Chưa đủ điều kiện' };

/** The extra discount the Giám đốc Ban may decide for a unit of this group; no group means none. */
export const bandOf = (bands: unknown, group: string | null) => Number((bands as Record<string, number> | null)?.[group ?? ''] ?? 0);

export async function ownerOf(db: PrismaClient, projectCode: string) {
  return (await db.saleSetting.findUnique({ where: { projectCode }, select: { owner: true } }))?.owner ?? 'BLOCK';
}
export const isBan = async (db: PrismaClient, projectCode: string | null | undefined) => !!projectCode && (await ownerOf(db, projectCode)) === 'BAN';

/**
 * Someone whose every seat is outside the Khối (the Ban's staff) works only on the Ban's projects: the Giám đốc Ban holds
 * `sale.products` for the Ban's price rounds, which would otherwise reach the Khối's own projects too.
 */
export async function assertSameUnit(db: PrismaClient, auth: { admin?: boolean; positions: string[] }, projectCode: string) {
  if (auth.admin || !auth.positions.length || (await isBan(db, projectCode))) return;
  const inBlock = await db.position.count({ where: { code: { in: auth.positions }, unit: { inBlock: true } } });
  if (!inBlock) throw new ForbiddenException('Dự án này do phòng Kinh doanh Khối phụ trách, không thuộc Ban.');
}

/** Cost per unit, read only for those who may see it (BM-02). */
export async function costsOf(db: PrismaClient, unitIds: string[]) {
  const rows = await db.saleUnitCost.findMany({ where: { unitId: { in: unitIds } } });
  return new Map(rows.map((r) => [r.unitId, BigInt(r.cost.toFixed(0))]));
}

export async function workCalendar(db: PrismaClient) {
  const days = await db.holiday.findMany({ select: { day: true } });
  return new WorkCalendar([1, 2, 3, 4, 5], new Set(days.map((d) => d.day.toISOString().slice(0, 10))));
}

const HOUR = 3_600_000;
const VN = 7 * HOUR;

/** The moment `hours` working hours after `from`: Vietnam time, from `workFrom` to `workTo` o'clock on the calendar's days. */
export function addWorkHours(from: Date, hours: number, cal: WorkCalendar, workFrom: number, workTo: number): Date {
  let t = from.getTime() + VN;
  let left = hours * HOUR;
  for (let guard = 0; guard < 3660; guard++) {
    const day = new Date(t).toISOString().slice(0, 10);
    const midnight = Date.parse(`${day}T00:00:00Z`);
    const start = midnight + workFrom * HOUR;
    const end = midnight + workTo * HOUR;
    if (cal.isWork(day) && t < end) {
      if (t < start) t = start;
      if (t + left <= end) return new Date(t + left - VN);
      left -= end - t;
    }
    t = midnight + 24 * HOUR;
  }
  throw new Error('Lịch làm việc không có ngày làm việc nào.');
}
