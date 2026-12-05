/** Their commission rules (BR-KD-117..119): the amounts of one line, in whole đồng. */
export const PIT_FROM = 2_000_000;
const KINDS_WITHOUT_TAX = ['ADVANCE', 'CLAWBACK'];
export const EARNING_KINDS = ['AUTO', 'MANUAL', 'BONUS', 'ADJUST'];

export interface PolicyTerms { rate: number | null; fixed: number | null; minPaidPct: number | null; advancePct: number | null }

/** Withheld personal income tax: a CTV's own rate from 2,000,000; an agency or sàn issues an invoice, so none. */
export function pitOf(amount: number, kind: string, agent: { person: boolean; pitRate: number }): number {
  if (!(amount > 0) || KINDS_WITHOUT_TAX.includes(kind) || !agent.person || amount < PIT_FROM) return 0;
  return Math.round((amount * agent.pitRate) / 100);
}

export function commissionOf(base: number, p: PolicyTerms): number {
  return Math.round((base * (p.rate ?? 0)) / 100) + (p.fixed ?? 0);
}

/** Signed and enough paid: everything; signed only: the advance share; otherwise nothing. */
export function payableOf(amount: number, signed: boolean, paidPct: number, p: PolicyTerms): { payable: number; condPay: boolean } {
  const condPay = paidPct >= (p.minPaidPct ?? 30);
  const advance = p.advancePct ?? 0;
  return { condPay, payable: signed && condPay ? amount : signed && advance > 0 ? Math.round((amount * advance) / 100) : 0 };
}

/** The part of the net that may be paid so far: the net in proportion to the payable share of the amount. */
export const netPayable = (l: { amount: number; net: number; payable: number }) => (l.amount ? Math.round((l.net * l.payable) / l.amount) : 0);
