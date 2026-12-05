import type { PrismaClient } from '../generated/prisma/client';

export interface Block { project: string | null; rule: string; kind: string; ref: string; summary: string }

/**
 * SCR-T3-09 «Lịch sử chặn»: written just before a blocking rule refuses, so Kiểm soát sees attempts that left no record.
 * Never lets its own failure hide the refusal it records.
 */
export async function logBlock(prisma: Pick<PrismaClient, 'blockedAttempt'>, who: { sub: string; positions?: string[] } | null, b: Block) {
  await prisma.blockedAttempt.create({ data: { projectCode: b.project, userId: who?.sub ?? null, seats: who?.positions ?? [], rule: b.rule, recordKind: b.kind, recordRef: b.ref, summary: b.summary.slice(0, 500) } })
    .catch((e) => console.error('blocked attempt not logged', e));
}
