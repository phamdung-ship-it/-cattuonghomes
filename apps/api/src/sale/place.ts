import type { Prisma, PrismaClient } from '../generated/prisma/client';
import type { ListQuery } from '../common/list';

/** The Khối's list toolbar «Dự án → Tòa → Căn» as a filter on units; nothing picked means every unit. */
export function unitPlace(q: ListQuery): Prisma.SaleUnitWhereInput | undefined {
  const blocks = q.block?.split(',').filter(Boolean);
  const where: Prisma.SaleUnitWhereInput = { ...(q.project && { projectCode: q.project }), ...(blocks?.length && { block: { in: blocks } }), ...(q.unit && { code: q.unit }) };
  return Object.keys(where).length ? where : undefined;
}

/** The units «Tòa» / «Căn» keep, for lists that hold a unit id or code instead of a relation; null when neither is picked. */
export async function placeUnits(prisma: PrismaClient, q: ListQuery) {
  if (!q.block && !q.unit) return null;
  return prisma.saleUnit.findMany({ where: unitPlace(q), select: { id: true, code: true } });
}
