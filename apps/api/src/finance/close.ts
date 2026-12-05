import { ConflictException } from '@nestjs/common';
import type { PrismaClient } from '../generated/prisma/client';

/** QT-TC-04: once FIN-01 approves a month's report the month is closed; nothing dated in it is written or undone. */
export async function assertOpen(db: Pick<PrismaClient, 'financeReport'>, day: string): Promise<void> {
  const closed = await db.financeReport.findFirst({ where: { kind: 'MONTH', period: day.slice(0, 7), approvedAt: { not: null } }, select: { period: true } });
  if (closed) throw new ConflictException(`Tháng ${day.slice(5, 7)}/${day.slice(0, 4)} đã khoá sổ.`);
}
