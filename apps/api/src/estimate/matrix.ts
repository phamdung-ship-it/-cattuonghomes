import { lapsed } from '../approvals/lapsed';
import type { PrismaService } from '../prisma.service';

/** Price books, rule sets and estimates now go through the approval matrix (T3_BO_GIA, T3_QUY_TAC_GHEP, T3_DUTOAN_CT). */
export const PRICE_BOOK_RULE = 'PRICE_BOOK';
export const RULE_SET_RULE = 'MAPPING_RULE_SET';
export const ESTIMATE_RULE = 'DETAIL_ESTIMATE';
export const IN_MATRIX = 'Hồ sơ đang duyệt theo ma trận phê duyệt; duyệt, trả lại ở «Chờ tôi duyệt».';

type Kind = 'priceBook' | 'mappingRuleSet' | 'estimate';
interface Rows { findMany(a: object): Promise<{ id: string; requestId: string | null }[]>; updateMany(a: object): Promise<unknown> }

/** Who signed the last step: kept as the record's decider, as the direct «Duyệt» did. */
export async function lastSigner(prisma: PrismaService, requestId: string) {
  return (await prisma.approvalStep.findFirst({ where: { requestId, decidedById: { not: null } }, orderBy: { decidedAt: 'desc' }, select: { decidedById: true } }))?.decidedById ?? null;
}

/** A request rejected or withdrawn in «Chờ tôi duyệt» sends its record back before a screen reads it. */
export async function settle(prisma: PrismaService, kind: Kind, back: { rejected: string; cancelled: string }) {
  const model = prisma[kind] as unknown as Rows;
  const rows = await model.findMany({ where: { status: 'PENDING', requestId: { not: null } }, select: { id: true, requestId: true } });
  const moved = await lapsed(prisma, rows.map((r) => r.requestId));
  for (const r of rows) {
    const how = r.requestId ? moved.get(r.requestId) : undefined;
    if (how) await model.updateMany({ where: { id: r.id, status: 'PENDING' }, data: { status: how === 'REJECTED' ? back.rejected : back.cancelled, requestId: null } });
  }
}
