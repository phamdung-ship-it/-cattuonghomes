/** Quy chế tài chính Điều 6: a line is flagged at 80% used and spending past it needs the over-budget approval. */
export const BUDGET_WARN = 0.8;
/** Điều 7: the fiscal year starts on 1 April. */
export const FISCAL_START_MONTH = 4;
/** Điều 18: papers for an advance come back within 30 days of the job. */
export const SETTLE_DAYS = 30;
/** QT-TC-02/03: calendar days from sending a request to the money leaving: contracts 7, costs 3, advances 2 to approve plus 1 to pay. */
export const SPEND_SLA_DAYS = { CONTRACT_PAYMENT: 7, EXPENSE: 3, SETTLEMENT: 3, ADVANCE: 3 } as const;
/** QT-TC-03 step 5: an advance this many days past its settle-by date goes to BOD-01 for a pay deduction. */
export const ADVANCE_DEDUCT_DAYS = 60;
/** QT-TC-01 step 5: moving up to this share of a line between lines is BOD-01's call; more goes to the group. */
export const TRANSFER_SHARE = 10;

/** The day a request should have been paid by, or null before it is sent. */
export function slaDue(kind: keyof typeof SPEND_SLA_DAYS, submittedAt: Date | null): string | null {
  if (!submittedAt) return null;
  const d = new Date(submittedAt.getTime() + 7 * 3_600_000 + SPEND_SLA_DAYS[kind] * 86_400_000);
  return d.toISOString().slice(0, 10);
}

/** Điều 8: a shortfall is reported at least 60 days ahead. */
export const SHORTFALL_DAYS = 60;

/** The fiscal year a day or month («yyyy-mm…») falls in, named by the year it starts. */
export function fiscalYearOf(d: string): number {
  const y = Number(d.slice(0, 4)), m = Number(d.slice(5, 7));
  return m >= FISCAL_START_MONTH ? y : y - 1;
}

/** Fiscal quarter 1..4 (April–June is 1). */
export const fiscalQuarterOf = (d: string) => Math.floor(((Number(d.slice(5, 7)) - FISCAL_START_MONTH + 12) % 12) / 3) + 1;

/** The twelve months of a fiscal year as «yyyy-mm». */
export function fiscalMonths(year: number): string[] {
  return Array.from({ length: 12 }, (_, i) => {
    const m = ((FISCAL_START_MONTH - 1 + i) % 12) + 1;
    return `${m < FISCAL_START_MONTH ? year + 1 : year}-${String(m).padStart(2, '0')}`;
  });
}

/** The month n months after «yyyy-mm». */
export function addMonths(month: string, n: number): string {
  const t = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}

export type BudgetState = 'ok' | 'warn' | 'over' | 'empty';

/** How much of a line is taken; committed counts signed contracts and requests on their way, not only what was paid. */
export function budgetState(amount: bigint, committed: bigint): { used: number; state: BudgetState } {
  if (amount <= 0n) return { used: committed > 0n ? Infinity : 0, state: committed > 0n ? 'over' : 'empty' };
  const used = Number((committed * 10000n) / amount) / 10000;
  return { used, state: used > 1 ? 'over' : used >= BUDGET_WARN ? 'warn' : 'ok' };
}

/** An operating line by quarter: the given shares, or the year split evenly. */
export function quarterAmounts(amount: bigint, shares: number[]): bigint[] {
  const pct = shares.length === 4 && shares.some((s) => s > 0) ? shares : [25, 25, 25, 25];
  const q = pct.map((p) => (amount * BigInt(Math.round(p * 100))) / 10000n);
  // Rounding leftovers go to the last quarter so the four add up to the year.
  q[3]! += amount - q.reduce((s, v) => s + v, 0n);
  return q;
}

export interface CashMonth { month: string; inflow: bigint; outflow: bigint; opening: bigint; closing: bigint }

/** Opening + in − out, month after month. */
export function rollCash(opening: bigint, months: { month: string; inflow: bigint; outflow: bigint }[]): CashMonth[] {
  let cash = opening;
  return months.map((m) => {
    const row = { ...m, opening: cash, closing: cash + m.inflow - m.outflow };
    cash = row.closing;
    return row;
  });
}

/** Spreads what is left on a contract evenly over the months until it ends, from this month on. */
export function spread(amount: bigint, from: string, until: string): Map<string, bigint> {
  const out = new Map<string, bigint>();
  if (amount <= 0n) return out;
  const last = until < from ? from : until;
  const months: string[] = [];
  for (let m = from; m <= last; m = addMonths(m, 1)) months.push(m);
  const each = amount / BigInt(months.length);
  months.forEach((m, i) => out.set(m, i === months.length - 1 ? amount - each * BigInt(months.length - 1) : each));
  return out;
}
