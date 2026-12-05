import { addDays } from '../schedule/plan';

export interface LoanTerms {
  effOn: string; expOn?: string | null; termMonths: number;
  /** Months per interest period; 0 means one period for the whole term. */
  intPeriod: number;
  intMode: 'RENT' | 'RATE'; rate?: number; rent?: number;
  principal: 'PER_PERIOD' | 'AT_MATURITY' | 'NONE';
  value: number;
}
export interface LoanLine { kind: 'INTEREST' | 'PRINCIPAL'; seq: number; periodFrom: string; periodTo: string; dueOn: string; amount: number }

export function addMonths(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d.toISOString().slice(0, 10);
}

/** Their loan schedule: interest at each period end (rent × months, or principal × rate × months / 12), principal per period or at maturity. */
export function loanPlan(t: LoanTerms): LoanLine[] {
  const n = t.termMonths;
  const per = t.intPeriod || n;
  if (!(n > 0) || !(per > 0)) return [];
  const count = Math.ceil(n / per);
  const each = Math.floor(t.value / count / 1000) * 1000;
  const out: LoanLine[] = [];
  let left = t.value;
  for (let k = 0; k < count; k++) {
    const m = Math.min(per, n - k * per);
    const from = addMonths(t.effOn, k * per);
    const to = k === count - 1 && t.expOn ? t.expOn : addDays(addMonths(t.effOn, k * per + m), -1);
    const interest = t.intMode === 'RATE' ? Math.round((left * (t.rate ?? 0) / 100 * m) / 12) : Math.round((t.rent ?? 0) * m);
    out.push({ kind: 'INTEREST', seq: k + 1, periodFrom: from, periodTo: to, dueOn: to, amount: interest });
    if (t.principal === 'PER_PERIOD' && t.value > 0) {
      const g = k === count - 1 ? left : each;
      out.push({ kind: 'PRINCIPAL', seq: k + 1, periodFrom: from, periodTo: to, dueOn: to, amount: g });
      left -= g;
    }
  }
  if (t.principal === 'AT_MATURITY' && t.value > 0) out.push({ kind: 'PRINCIPAL', seq: count, periodFrom: t.effOn, periodTo: out.at(-1)!.periodTo, dueOn: out.at(-1)!.dueOn, amount: t.value });
  return out;
}
