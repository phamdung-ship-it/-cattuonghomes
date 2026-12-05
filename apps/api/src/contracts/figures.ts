import type { Contract, PrismaClient } from '../generated/prisma/client';
import { day } from '../schedule/schedule.service';
import { buildLedger, type LedgerLine } from './ledger';
import { moneyOf, remaining } from './money';

const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');

export interface Figures {
  /** Giá HĐ hiệu lực: the settled value once there is one, else the value plus signed appendices. */
  effective: bigint;
  accepted: bigint;
  acceptances: number;
  lastAcceptance: { number: number; minutesOn: string } | null;
  advanced: bigint;
  recovered: bigint;
  retained: bigint;
  pending: number;
  pendingAmount: bigint;
  approvedClaims: number;
  /**
   * «Đã duyệt chi»: approved advances, the net of approved claims and the approved finance spend requests raised on the
   * contract straight (not through a claim), or the paid total when that is larger. Null while
   * nothing is approved, never 0 (customer QĐ-146).
   */
  approvedSpend: bigint | null;
}

/**
 * SCR-T3-04/05 figures for many contracts in four queries. Acceptance records are the minutes with a value; a contract
 * paid through site claims instead counts the approved claims' «kỳ này» as accepted, never both.
 */
export async function figuresOf(prisma: PrismaClient, contracts: (Pick<Contract, 'id' | 'value' | 'appendixValue' | 'settledValue'> & { paid?: Contract['paid'] })[]): Promise<Map<string, Figures>> {
  const ids = contracts.map((c) => c.id);
  const [acc, last, adv, claims, waiting, spends] = await Promise.all([
    prisma.contractAcceptance.groupBy({ by: ['contractId'], where: { contractId: { in: ids }, status: 'APPROVED' }, _sum: { value: true }, _count: true }),
    prisma.contractAcceptance.findMany({ where: { contractId: { in: ids } }, orderBy: { number: 'desc' }, distinct: ['contractId'], select: { contractId: true, number: true, minutesOn: true } }),
    prisma.contractAdvance.groupBy({ by: ['contractId'], where: { contractId: { in: ids }, status: 'APPROVED' }, _sum: { amount: true }, _count: true }),
    prisma.paymentClaim.findMany({ where: { contractId: { in: ids }, status: { not: 'REJECTED' } }, select: { contractId: true, status: true, current: true, recovery: true, retention: true, requested: true } }),
    Promise.all([
      prisma.contractAdvance.findMany({ where: { contractId: { in: ids }, status: 'PENDING' }, select: { contractId: true, amount: true } }),
      prisma.contractAcceptance.findMany({ where: { contractId: { in: ids }, status: 'PENDING' }, select: { contractId: true, value: true } }),
      prisma.contractInvoice.findMany({ where: { contractId: { in: ids }, status: 'PENDING' }, select: { contractId: true, total: true } }),
    ]).then(([a, b, i]) => [...a.map((x) => ({ contractId: x.contractId, amount: x.amount })), ...b.map((x) => ({ contractId: x.contractId, amount: x.value })), ...i.map((x) => ({ contractId: x.contractId, amount: x.total }))]),
    prisma.spendRequest.findMany({ where: { contractId: { in: ids }, paymentClaimId: null, kind: 'CONTRACT_PAYMENT', status: { in: ['APPROVED', 'PAID_PART', 'PAID'] } }, select: { contractId: true, amount: true, approvedAmount: true } }),
  ]);
  const out = new Map<string, Figures>();
  for (const c of contracts) {
    const a = acc.find((x) => x.contractId === c.id);
    const approved = claims.filter((x) => x.contractId === c.id && x.status === 'APPROVED');
    const open = claims.filter((x) => x.contractId === c.id && x.status !== 'APPROVED');
    const l = last.find((x) => x.contractId === c.id);
    const a2 = adv.find((x) => x.contractId === c.id);
    const queued = waiting.filter((x) => x.contractId === c.id);
    const spent = spends.filter((x) => x.contractId === c.id);
    const viaSystem = approved.length || a2 || spent.length ? big(a2?._sum.amount) + approved.reduce((s, x) => s + big(x.requested), 0n) + spent.reduce((s, x) => s + big(x.approvedAmount ?? x.amount), 0n) : null;
    out.set(c.id, {
      effective: c.settledValue !== null ? big(c.settledValue) : big(c.value) + big(c.appendixValue),
      accepted: a ? big(a._sum.value) : approved.reduce((s, x) => s + big(x.current), 0n),
      acceptances: a?._count ?? 0,
      lastAcceptance: l ? { number: l.number, minutesOn: day(l.minutesOn)! } : null,
      advanced: big(a2?._sum.amount),
      recovered: approved.reduce((s, x) => s + big(x.recovery), 0n),
      retained: approved.reduce((s, x) => s + big(x.retention), 0n),
      pending: open.length + queued.length,
      pendingAmount: open.reduce((s, x) => s + big(x.requested), 0n) + queued.reduce((s, x) => s + big(x.amount), 0n),
      approvedClaims: approved.length + spent.length + (a2?._count ?? 0),
      // Money already paid was approved, even when the approvals predate this system.
      approvedSpend: c.paid && big(c.paid) > (viaSystem ?? 0n) ? big(c.paid) : viaSystem,
    });
  }
  return out;
}

export const advanceBalance = (f: Figures) => (f.advanced > f.recovered ? f.advanced - f.recovered : 0n);

/** Execution stage (customer `tinh-trang.ts`), worked out from the status, a completion acceptance and the settled value. */
export function stageOf(c: Pick<Contract, 'status' | 'settledValue'>, completed: boolean): { code: string; label: string } {
  if (c.status === 'DRAFT') return { code: 'NOT_SIGNED', label: 'Chưa ký' };
  if (c.status === 'CLOSED') return { code: 'LIQUIDATED', label: 'Đã thanh lý' };
  if (c.status === 'SUSPENDED') return { code: 'TERMINATED', label: 'Chấm dứt' };
  // Their app moves a contract to «Đã quyết toán» once the settlement is entered (customer L38).
  if (c.settledValue !== null) return { code: 'LIQUIDATED', label: 'Đã quyết toán, thanh lý' };
  if (completed) return { code: 'ACCEPTED', label: 'Đã nghiệm thu hoàn thành' };
  return { code: 'IN_PROGRESS', label: 'Đang thực hiện' };
}

export const FLAG_LABEL: Record<string, string> = {
  SUNK_COST: 'Chi phí chìm', RELATED_PARTY: 'Bên liên quan', HISTORY: 'Lịch sử', MISSING_COST_CODE: 'Thiếu gói/mã chi phí', PARTY_A_FIXED: 'Bên A đã sửa',
  OLD_BASIS: 'Căn cứ cũ', NEEDS_CONFIRMATION: 'Cần xác nhận', OVERPAID: 'Trả vượt',
};

/** The stored flags plus the two the figures decide. */
export function flagsOf(c: Pick<Contract, 'flags' | 'costCode' | 'number' | 'status' | 'value' | 'appendixValue' | 'settledValue' | 'paid'>): string[] {
  const left = remaining(moneyOf(c));
  return [...c.flags, ...(c.costCode ? [] : ['MISSING_COST_CODE']), ...(left !== null && left < 0n ? ['OVERPAID'] : [])];
}

/** SCR-T3-05 «Công nợ»: acceptances raise the debt, advances and approved claims' net lower it. */
export async function contractLedger(prisma: PrismaClient, id: string) {
  const [c, acceptances, advances, claims, appendices] = await Promise.all([
    prisma.contract.findUniqueOrThrow({ where: { id } }),
    prisma.contractAcceptance.findMany({ where: { contractId: id, status: 'APPROVED' } }),
    prisma.contractAdvance.findMany({ where: { contractId: id, status: 'APPROVED' } }),
    prisma.paymentClaim.findMany({ where: { contractId: id, status: 'APPROVED' } }),
    prisma.contractAppendix.findMany({ where: { contractId: id, status: 'SIGNED' } }),
  ]);
  const lines: LedgerLine[] = [
    ...appendices.map((a): LedgerLine => ({ on: day(a.signedOn), kind: 'APPENDIX', refCode: a.number, description: `Phụ lục ${a.number}: điều chỉnh giá hợp đồng`, debit: 0n, credit: 0n, info: big(a.value) })),
    ...advances.map((a): LedgerLine => ({ on: day(a.requestedOn), kind: 'ADVANCE', refCode: a.documentRef || null, description: `Tạm ứng lần ${a.number}`, debit: 0n, credit: big(a.amount), info: null })),
    ...acceptances.map((a): LedgerLine => ({ on: day(a.minutesOn), kind: 'ACCEPTANCE', refCode: a.minutesRef || null, description: `Nghiệm thu kỳ ${a.number}`, debit: big(a.value), credit: 0n, info: null })),
  ];
  for (const p of claims) {
    const on = day(p.periodTo);
    if (!acceptances.length) lines.push({ on, kind: 'ACCEPTANCE', refCode: null, description: `Nghiệm thu theo đợt thanh toán ${p.number}`, debit: big(p.current), credit: 0n, info: null });
    lines.push({ on, kind: 'PAYMENT', refCode: null, description: `Thanh toán đợt ${p.number}`, debit: 0n, credit: big(p.requested), info: null });
    if (p.recovery.gt(0)) lines.push({ on, kind: 'ADVANCE_RECOVERY', refCode: null, description: 'Thu hồi tạm ứng, đã trừ trong đợt thanh toán', debit: 0n, credit: 0n, info: big(p.recovery) });
    if (p.retention.gt(0)) lines.push({ on, kind: 'RETENTION', refCode: null, description: 'Giữ lại, đã trừ trong đợt thanh toán', debit: 0n, credit: 0n, info: big(p.retention) });
  }
  if (c.settledValue !== null) lines.push({ on: null, kind: 'SETTLEMENT', refCode: null, description: 'Quyết toán hợp đồng (chốt số)', debit: 0n, credit: 0n, info: big(c.settledValue) });
  return buildLedger(lines);
}
