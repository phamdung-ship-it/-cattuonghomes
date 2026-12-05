import { fold } from '@home/server-kit';
import type { SpendKind } from '../generated/prisma/client';

/** A month's plan line in force: not a line of an annual plan, not replaced by an approved adjustment (FIN-11). */
export const MONTH_LINE = { annualPlanId: null, supersededAt: null };

export type PlanStatus = 'DRAFT' | 'CONTROL' | 'APPROVAL' | 'APPROVED' | 'REJECTED';

/** Where a monthly-plan line stands, from its own approval and the approval request it went with. */
export function planStatus(l: { approvedAt: Date | null; approvalRequestId: string | null }, request?: { status: string; check: boolean } | null): PlanStatus {
  if (l.approvedAt) return 'APPROVED';
  if (!l.approvalRequestId || !request) return 'DRAFT';
  if (request.status === 'PENDING') return request.check ? 'CONTROL' : 'APPROVAL';
  return request.status === 'APPROVED' ? 'APPROVED' : 'REJECTED';
}

/** The groups of money borrowed and repaid: a receipt or payment in them must name its loan, as in the Khối's app. */
export const LOAN_IN = 'Giải ngân vay';
export const LOAN_OUT = 'Trả nợ vay';
// HTQT reads the group's name, not one fixed group: the Khối's catalogue now holds «Thu vay ngân hàng» and «Chi trả nợ
// gốc vay ngân hàng», while the two fixed names above are switched off. A personal loan names no bank contract.
export const isLoanIn = (g?: string | null) => !!g && (g === LOAN_IN || (fold(g).includes('vay') && fold(g).includes('ngan hang')));
export const isLoanOut = (g?: string | null) => {
  const t = fold(g ?? '');
  return !!g && (g === LOAN_OUT || (t.includes('tra') && t.includes('goc') && (t.includes('vay') || t.includes('no')) && t.includes('ngan hang')));
};

/** The cash-flow group an actual payment counts in, by the kind of its spend request. */
export const OUT_GROUP: Record<SpendKind, string> = { CONTRACT_PAYMENT: 'Chi thanh toán hợp đồng', ADVANCE: 'Chi tạm ứng', SETTLEMENT: 'Chi phí hoạt động', EXPENSE: 'Chi phí hoạt động' };

/** The cash-flow group an actual receipt from a buyer counts in. */
export const inGroup = (kind: string) => (kind === 'DEPOSIT' ? 'Thu tiền đặt cọc' : 'Thu bán hàng');

export interface GroupRow { group: string; plan: bigint; actual: bigint }

/** FIN-16 per group: plan, actual, what is left and the share done; groups with neither are left out. */
export function execution(groups: readonly string[], plan: Map<string, bigint>, actual: Map<string, bigint>) {
  const names = [...groups, ...[...plan.keys(), ...actual.keys()].filter((g) => !groups.includes(g))];
  return [...new Set(names)]
    .map((group) => ({ group, plan: plan.get(group) ?? 0n, actual: actual.get(group) ?? 0n }))
    .filter((r) => r.plan || r.actual)
    .map((r) => ({ group: r.group, plan: r.plan.toString(), actual: r.actual.toString(), left: (r.plan - r.actual).toString(), done: r.plan > 0n ? Number((r.actual * 1000n) / r.plan) / 10 : null }));
}
