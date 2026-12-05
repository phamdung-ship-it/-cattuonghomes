import { ConflictException } from '@nestjs/common';
import type { PrismaClient } from '../generated/prisma/client';
import { isBan } from './ban';

/**
 * QT-20 (a): money dated in a closed month of a Ban project changes only for the person whose unlock the Giám đốc Ban
 * approved, while it lasts.
 */
export async function assertBanOpen(db: PrismaClient, projectCode: string | null | undefined, on: string, userId: string, now = new Date()) {
  if (!(await isBan(db, projectCode))) return;
  const month = on.slice(0, 7);
  if (!(await db.saleBanLock.findUnique({ where: { month } }))) return;
  const open = await db.saleBanUnlock.findFirst({ where: { month, status: 'APPROVED', requestedById: userId, until: { gt: now } } });
  if (!open) throw new ConflictException(`Tháng ${month.slice(5)}/${month.slice(0, 4)} của Ban đã chốt số liệu; xin mở khóa và chờ Giám đốc Ban duyệt.`);
}

export interface Change { id: bigint; at: Date; tableName: string; field: string; before: string | null; after: string | null }
export interface Write { at: Date; userId: string | null }

/**
 * Who made each change: the last write request that started within `windowMs` before it. The trigger cannot know the
 * user; shortcut: two people saving in the same second may be swapped, upgrade by passing the user into the transaction.
 */
export function attribute(changes: Change[], writes: Write[], windowMs = 60_000): (string | null)[] {
  const sorted = writes.filter((w) => w.userId).sort((a, b) => a.at.getTime() - b.at.getTime());
  return changes.map((c) => {
    let who: string | null = null;
    for (const w of sorted) {
      if (w.at.getTime() > c.at.getTime()) break;
      if (c.at.getTime() - w.at.getTime() <= windowMs) who = w.userId;
    }
    return who;
  });
}

export const FIELD_LABEL: Record<string, string> = {
  'sale_unit.status': 'Trạng thái căn', 'sale_unit.list_price': 'Giá niêm yết', 'sale_unit.group': 'Nhóm hàng',
  'sale_contract.status': 'Trạng thái hợp đồng', 'sale_contract.price': 'Giá bán trước thuế', 'sale_contract.discount': 'Chiết khấu', 'sale_contract.total': 'Tổng giá trị',
  'sale_installment.amount': 'Số tiền đợt', 'sale_installment.due_on': 'Hạn thanh toán đợt', 'sale_installment.paid_amount': 'Đã thu của đợt', 'sale_installment.waived': 'Miễn phạt của đợt',
  'sale_lease_period.amount': 'Tiền thuê kỳ', 'sale_lease_period.due_on': 'Hạn kỳ thuê', 'sale_lease_period.paid_amount': 'Đã thu kỳ thuê',
};
