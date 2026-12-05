import { ConflictException } from '@nestjs/common';
import type { ApprovalsService, Submission } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import type { PrismaService } from '../prisma.service';

/** What a record with «Nháp → Gửi → Kiểm tra → Duyệt» shares: a status, the approval request, the time it was approved. */
interface Delegate {
  update(a: { where: { id: string }; data: Record<string, unknown> }): Promise<unknown>;
  updateMany(a: { where: Record<string, unknown>; data: Record<string, unknown> }): Promise<{ count: number }>;
}
type Status = 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED';

/** Moves the record to APPROVED when the matrix approves the request that carries its id under `key`. */
export function approveInto(approvals: ApprovalsService, rule: string, key: string, model: () => Delegate) {
  approvals.onApproved(rule, async (r) => {
    const id = (r.payload as Record<string, unknown>)[key];
    if (typeof id !== 'string') return;
    const moved = await model().updateMany({ where: { id, status: 'PENDING' }, data: { status: 'APPROVED', approvedAt: new Date() } });
    if (!moved.count) throw new ConflictException('Hồ sơ này không còn chờ duyệt.');
  });
}

/** «Gửi»: a draft or a returned record goes to the matrix; anything else is refused. */
export async function sendRecord(approvals: ApprovalsService, model: Delegate, row: { id: string; status: string }, s: Submission) {
  if (row.status !== 'DRAFT' && row.status !== 'REJECTED') throw new ConflictException('Hồ sơ này đã gửi duyệt.');
  const request = await approvals.submit(s);
  await model.update({ where: { id: row.id }, data: { status: 'PENDING', requestId: request.id } });
  return { ok: true, requestId: request.id };
}

export async function withdrawRecord(approvals: ApprovalsService, model: Delegate, row: { id: string; status: string; requestId: string | null }, userId: string) {
  if (row.status !== 'PENDING' || !row.requestId) throw new ConflictException('Hồ sơ này không ở bước chờ duyệt.');
  await approvals.cancel(row.requestId, userId);
  await model.update({ where: { id: row.id }, data: { status: 'DRAFT', requestId: null } });
  return { ok: true };
}

/** Requests rejected or withdrawn in the approvals screen move their records back before a screen reads them. */
export async function catchUp<T extends { id: string; status: string; requestId: string | null }>(prisma: PrismaService, model: Delegate, rows: T[]): Promise<T[]> {
  const moved = await lapsed(prisma, rows.filter((r) => r.status === 'PENDING').map((r) => r.requestId));
  if (!moved.size) return rows;
  return Promise.all(rows.map(async (r) => {
    const to = r.requestId && r.status === 'PENDING' ? moved.get(r.requestId) : undefined;
    if (!to) return r;
    await model.update({ where: { id: r.id }, data: { status: to, ...(to === 'DRAFT' && { requestId: null }) } });
    return { ...r, status: to as Status, requestId: to === 'DRAFT' ? null : r.requestId };
  }));
}

/** Approved or waiting records are the books: only a draft or a returned one is changed. */
export function assertEditable(row: { status: string }) {
  if (row.status === 'PENDING') throw new ConflictException('Hồ sơ đang chờ duyệt; rút về trước khi sửa.');
  if (row.status === 'APPROVED' || row.status === 'ISSUED') throw new ConflictException('Hồ sơ đã duyệt không sửa, không xoá được.');
}
