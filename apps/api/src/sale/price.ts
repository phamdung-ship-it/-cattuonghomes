/** Nghị định 100/2024 Điều 22 khoản 1: the profit in a social-housing price is at most 10 % of the cost. */
export const MAX_PROFIT = 10;
/** Điều 22 khoản 2c: sales and overhead are counted at 2 % of the investment cost unless an estimate shows more. */
export const BUSINESS_COST_RATE = 2;

export interface CostLine { item: string; amount: string }
export interface PriceInput { costs: CostLine[]; profitRate: number; saleArea: number; vatRate: number }

/** Điều 32 khoản 2: price per m² = (cost + profit) / floor area sold × (1 + VAT), before the floor coefficient Ki. */
export function priceOf(p: PriceInput) {
  const cost = p.costs.reduce((s, c) => s + BigInt(c.amount || '0'), 0n);
  const profit = (cost * BigInt(Math.round(p.profitRate * 100))) / 10_000n;
  const area = p.saleArea > 0 ? p.saleArea : 0;
  const beforeVat = area ? Number(cost + profit) / area : 0;
  return { cost: cost.toString(), profit: profit.toString(), perM2BeforeVat: Math.round(beforeVat), perM2: Math.round(beforeVat * (1 + p.vatRate / 100)) };
}

/** What a buyer of `area` m² gets back when the settled price comes out lower (Điều 35 khoản 3e); never charged more. */
export function refundFor(proposedPerM2: number, settledPerM2: number, area: number) {
  return settledPerM2 < proposedPerM2 ? Math.round((proposedPerM2 - settledPerM2) * area) : 0;
}
