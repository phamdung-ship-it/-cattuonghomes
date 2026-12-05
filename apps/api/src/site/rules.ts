/** Spec 3.3 (MD-15): quantity used warns at 90% of the ceiling and blocks at 100% (gate C-04). */
export const CEILING_WARN = 0.9;
/** Spec 3.3: a nonconformity is closed within 7 days, 3 when severe. */
export const NCR_DAYS = 7;
export const NCR_SEVERE_DAYS = 3;

/** Thousandths, the precision of Decimal(18, 3) quantities, so sums stay exact. */
export const milli = (v: { toString(): string } | number | string | null | undefined): bigint => {
  if (v === null || v === undefined) return 0n;
  const [whole, frac = ''] = String(v).split('.');
  const sign = whole!.startsWith('-') ? -1n : 1n;
  return sign * (BigInt(whole!.replace('-', '') || '0') * 1000n + BigInt((frac + '000').slice(0, 3)));
};
export const fromMilli = (v: bigint) => (Number(v) / 1000).toString();

/** Percent with two decimals (Decimal(5, 2)) applied to whole đồng, rounded half up. */
export const percentOf = (amount: bigint, rate: { toString(): string } | number | null | undefined): bigint => {
  const bp = milli(rate ?? 0) / 10n; // hundredths of a percent
  const raw = amount * bp;
  return (raw + (raw >= 0n ? 5000n : -5000n)) / 10000n;
};

/** qty (thousandths) × unit price, rounded half up to whole đồng. */
export const amountOf = (qtyMilli: bigint, unitPrice: bigint) => (qtyMilli * unitPrice + 500n) / 1000n;

export interface PaymentInput {
  lines: { accepted: bigint; unitPrice: bigint }[];
  /** Sum of C over approved earlier claims. */
  previous: bigint;
  value: bigint;
  advanceRate: number | string | null;
  recoveryRate: number | string | null;
  retentionRate: number | string | null;
  /** Sum of D over approved earlier claims. */
  recovered: bigint;
  penalty: bigint;
}

/** Spec 7.3, every line worked out here: rates come from the contract (MD-07), none is fixed in code. */
export function paymentFigures(i: PaymentInput) {
  const completed = i.lines.reduce((s, l) => s + amountOf(l.accepted, l.unitPrice), 0n);
  const current = completed - i.previous;
  const advanceLeft = percentOf(i.value, i.advanceRate) - i.recovered;
  const wanted = percentOf(current, i.recoveryRate);
  const recovery = wanted < 0n ? 0n : wanted > advanceLeft ? (advanceLeft > 0n ? advanceLeft : 0n) : wanted;
  const retention = percentOf(current, i.retentionRate);
  return { completed, previous: i.previous, current, recovery, retention, penalty: i.penalty, requested: current - recovery - retention - i.penalty };
}

export type CeilingState = 'ok' | 'warn' | 'full';
export function ceilingState(accepted: bigint, quantity: bigint, extra: bigint): { used: number; state: CeilingState } {
  const cap = quantity + extra;
  const used = cap > 0n ? Number((accepted * 10000n) / cap) / 10000 : accepted > 0n ? Infinity : 0;
  return { used, state: used >= 1 ? 'full' : used >= CEILING_WARN ? 'warn' : 'ok' };
}

export interface PlaceRecord { number: number; activity: string; status: 'REQUESTED' | 'PASSED' | 'FAILED'; signedAt: Date | null; ncrNumber: string | null; ncrClosedAt: Date | null }

/** Gate C-02: what stops a new acceptance request at one place of one lot. */
export function requestBlockers(atPlace: PlaceRecord[]): string[] {
  const out: string[] = [];
  for (const r of atPlace) {
    if (r.status === 'PASSED' && !r.signedAt) out.push(`${r.activity} (yêu cầu số ${r.number}) chưa đủ chữ ký nghiệm thu`);
    if (r.status === 'REQUESTED') out.push(`${r.activity} (yêu cầu số ${r.number}) chưa được kiểm tra`);
    if (r.ncrNumber && !r.ncrClosedAt) out.push(`Còn phiếu không phù hợp ${r.ncrNumber} mở tại vị trí này`);
  }
  return out;
}
