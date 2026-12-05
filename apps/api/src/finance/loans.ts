import { daysBetween } from '../schedule/plan';

export type AgeBucket = 'current' | 'd30' | 'd60' | 'd90' | 'over90';
/** BC6 «Công nợ Aging»: age runs from the day the money was due to the report day. */
export function ageBucket(dueOn: string, asOf: string): AgeBucket {
  const late = daysBetween(dueOn, asOf);
  if (late <= 0) return 'current';
  if (late <= 30) return 'd30';
  if (late <= 60) return 'd60';
  if (late <= 90) return 'd90';
  return 'over90';
}

export type DueState = 'settled' | 'overdue' | 'd7' | 'd30' | 'later';
/** FIN-28 «Báo cáo lịch trả nợ»: how close a repayment is, from the report's view of today. */
export function dueState(dueOn: string, today: string, left: bigint): DueState {
  if (left <= 0n) return 'settled';
  const days = daysBetween(today, dueOn);
  if (days < 0) return 'overdue';
  if (days <= 7) return 'd7';
  if (days <= 30) return 'd30';
  return 'later';
}

export interface LoanTx { limitId: string; kind: 'DRAW' | 'REPAY'; receiptNo: string; amount: bigint; on: string; dueOn: string | null }

/** Each receipt drawn under a line with what is still owed on it; repayments close the receipt they name. */
export function receiptsOf(txs: LoanTx[]) {
  const out = new Map<string, { limitId: string; receiptNo: string; drawnOn: string; dueOn: string | null; drawn: bigint; repaid: bigint }>();
  for (const t of [...txs].sort((a, b) => a.on.localeCompare(b.on))) {
    const key = `${t.limitId}/${t.receiptNo}`;
    const r = out.get(key) ?? { limitId: t.limitId, receiptNo: t.receiptNo, drawnOn: t.on, dueOn: null, drawn: 0n, repaid: 0n };
    if (t.kind === 'DRAW') { r.drawn += t.amount; r.dueOn = t.dueOn ?? r.dueOn; } else r.repaid += t.amount;
    out.set(key, r);
  }
  return [...out.values()].map((r) => ({ ...r, left: r.drawn - r.repaid }));
}

/** Owed under a line: what was owed when it was entered, plus draws, less principal repaid. */
export function outstandingOf(initial: bigint, txs: Pick<LoanTx, 'kind' | 'amount'>[]): bigint {
  return txs.reduce((s, t) => (t.kind === 'DRAW' ? s + t.amount : s - t.amount), initial);
}

export interface Share { projectCode: string; percent: number }

/** FI-05: interest charged to projects by their shares; the last share takes the rounding so the parts add up to the whole. */
export function splitByShares(amount: bigint, shares: Share[]): Map<string, bigint> {
  const out = new Map<string, bigint>();
  let left = amount;
  shares.forEach((s, i) => {
    const part = i === shares.length - 1 ? left : (amount * BigInt(Math.round(s.percent * 100))) / 10_000n;
    left -= part;
    out.set(s.projectCode, (out.get(s.projectCode) ?? 0n) + part);
  });
  return out;
}

/** Shares are valid when empty (the loan's own project takes all) or summing to exactly 100 with no project twice. */
export function sharesProblem(shares: Share[]): string | null {
  if (!shares.length) return null;
  if (new Set(shares.map((s) => s.projectCode)).size !== shares.length) return 'Mỗi dự án chỉ ghi một lần trong phân bổ lãi vay.';
  if (shares.some((s) => !(s.percent > 0))) return 'Tỷ lệ phân bổ phải lớn hơn 0.';
  return Math.round(shares.reduce((s, x) => s + x.percent, 0) * 100) === 10_000 ? null : 'Tổng tỷ lệ phân bổ lãi vay phải bằng 100%.';
}
