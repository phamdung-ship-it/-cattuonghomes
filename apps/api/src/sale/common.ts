import { can } from '@home/auth';
import type { AuthedRequest } from '../auth/auth.guard';
import type { PrismaClient } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';

export const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');

type Coded = { findFirst(args: { where: { code: { startsWith: string } }; orderBy: { code: 'desc' }; select: { code: true } }): Promise<{ code: string } | null> };

/** `PREFIX-YYYY-0001`, one run per prefix and year; the next number follows the highest one taken. */
export async function nextCode(table: Coded, prefix: string, now = new Date()): Promise<string> {
  const head = `${prefix}-${vnDay(now).slice(0, 4)}-`;
  const last = await table.findFirst({ where: { code: { startsWith: head } }, orderBy: { code: 'desc' }, select: { code: true } });
  return `${head}${String((last ? Number(last.code.slice(head.length)) : 0) + 1).padStart(4, '0')}`;
}

/** Digits only, a leading 84 read as 0, so the same phone typed two ways is one person (SL-06 «chống trùng khách»). */
export const phoneKey = (phone: string) => {
  const d = phone.replace(/\D/g, '');
  return d.startsWith('84') && d.length > 9 ? `0${d.slice(2)}` : d;
};

/** An earlier lead or customer with the same phone or ID number, the first one found. */
export async function findDuplicate(db: PrismaClient, phone: string, idNo = '', exceptLeadId?: string) {
  const key = phoneKey(phone);
  if (key.length >= 9) {
    const lead = await db.saleLead.findFirst({ where: { phone: key, ...(exceptLeadId && { id: { not: exceptLeadId } }) }, orderBy: { createdAt: 'asc' }, select: { code: true, name: true, agentId: true, assignedToId: true } });
    if (lead) return { kind: 'lead' as const, ...lead };
    const customer = await db.saleCustomer.findFirst({ where: { phone: key }, select: { code: true, name: true, agentId: true } });
    if (customer) return { kind: 'customer' as const, ...customer, assignedToId: null };
  }
  if (idNo.trim()) {
    const customer = await db.saleCustomer.findFirst({ where: { idNo: idNo.trim() }, select: { code: true, name: true, agentId: true } });
    if (customer) return { kind: 'customer' as const, ...customer, assignedToId: null };
  }
  return null;
}

export const UNIT_STATUS_LABEL: Record<string, string> = {
  NOT_LAUNCHED: 'Chưa mở bán', AVAILABLE: 'Còn bán', RESERVED: 'Đang giữ chỗ', DEPOSITED: 'Đã đặt cọc', CONTRACTED: 'Đã ký hợp đồng', HANDED_OVER: 'Đã bàn giao', TITLED: 'Đã có sổ', BLOCKED: 'Tạm khóa', LEASED: 'Đang cho thuê',
};

/** The agent an account belongs to, or null for Khối staff; an agent sees only its own rows. */
export async function agentOf(db: PrismaClient, userId: string): Promise<string | null> {
  return (await db.user.findUnique({ where: { id: userId }, select: { saleAgentId: true } }))?.saleAgentId ?? null;
}

/** What a Ban agent's account may see (QT-05 step 4): its projects and, when listed, groups; empty lists mean everything. */
export async function opened(db: PrismaClient, userId: string): Promise<{ agentId: string; projects: string[]; groups: string[] } | null> {
  const u = await db.user.findUnique({ where: { id: userId }, select: { saleAgentId: true } });
  if (!u?.saleAgentId) return null;
  const a = await db.saleAgent.findUnique({ where: { id: u.saleAgentId }, select: { owner: true, projects: true, groups: true } });
  return a?.owner === 'BAN' ? { agentId: u.saleAgentId, projects: a.projects, groups: a.groups } : { agentId: u.saleAgentId, projects: [], groups: [] };
}

/** Accounts holding any of these seats today. */
export async function holdersOf(db: PrismaClient, ...seats: string[]): Promise<string[]> {
  const today = new Date(vnDay(new Date()));
  const rows = await db.positionHolder.findMany({ where: { positionCode: { in: seats }, startsOn: { lte: today }, OR: [{ endsOn: null }, { endsOn: { gte: today } }], user: { status: 'ACTIVE' } }, select: { userId: true } });
  return [...new Set(rows.map((r) => r.userId))];
}

/** Files on a record today (the latest version of each, not deleted): photos, signed scans. */
export const filesOn = (db: PrismaClient, ownerType: string, ownerId: string) => db.storedFile.count({ where: { ownerType, ownerId, latest: true, deletedAt: null } });

export const vnToday = () => vnDay(new Date());

export function groupBy<T, K>(xs: T[], key: (x: T) => K): Map<K, T[]> {
  const m = new Map<K, T[]>();
  for (const x of xs) m.set(key(x), [...(m.get(key(x)) ?? []), x]);
  return m;
}

/** Last three digits only: a CCCD is personal data under Nghị định 13/2023. */
export const maskId = (idNo: string) => (idNo.length > 3 ? `${'•'.repeat(idNo.length - 3)}${idNo.slice(-3)}` : idNo);
/** Who reads a customer's full CCCD and bank account: the people who deal with the customer. */
export const seesPii = (req: AuthedRequest) => can(req.auth, 'sale.pii');
/** Đặc tả KD §2.5: a seat without «Dữ liệu cả phòng» (the sales staff) sees only its own customers, logs and bookings. */
export const ownOnly = (req: AuthedRequest) => (can(req.auth, 'sale.view') && !can(req.auth, 'sale.team') ? req.auth.sub : null);
export const OTHER_STAFF = 'Bản ghi thuộc phạm vi của nhân viên khác.';
/** A masked value the form sent back unchanged keeps the stored one. */
export const unmasked = (sent: string | undefined, stored: string) => (sent?.includes('•') ? stored : sent ?? '');

/** Their «Tổng tiền (giá trị hợp đồng)» = after VAT + the maintenance fee, which ours keeps in the contract terms. */
export const maintOf = (terms: unknown) => BigInt(Math.round(Number((terms as { maintFee?: number } | null)?.maintFee ?? 0)) || 0);
