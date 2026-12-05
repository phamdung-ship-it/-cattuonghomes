import type { PrismaService } from '../prisma.service';

/**
 * The engine calls a subsystem back only on approval. A request rejected, or withdrawn from the
 * approvals screen, is caught up when its document is next read: request id to the document's new status.
 */
export async function lapsed(prisma: PrismaService, requestIds: (string | null)[]): Promise<Map<string, 'REJECTED' | 'DRAFT'>> {
  const ids = requestIds.filter((x): x is string => !!x);
  if (!ids.length) return new Map();
  const rows = await prisma.approvalRequest.findMany({ where: { id: { in: ids }, status: { in: ['REJECTED', 'CANCELLED'] } }, select: { id: true, status: true } });
  return new Map(rows.map((r) => [r.id, r.status === 'REJECTED' ? 'REJECTED' : 'DRAFT']));
}
