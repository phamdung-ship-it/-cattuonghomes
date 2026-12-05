import { describe, expect, it } from 'vitest';
import { priceOf, refundFor } from './price';

describe('social-housing price', () => {
  it('adds the profit to the cost and spreads it over the floor area sold, then VAT', () => {
    const p = priceOf({ costs: [{ item: 'Xây dựng', amount: '900000000000' }, { item: 'Lãi vay', amount: '100000000000' }], profitRate: 10, saleArea: 50_000, vatRate: 5 });
    expect(p).toEqual({ cost: '1000000000000', profit: '100000000000', perM2BeforeVat: 22_000_000, perM2: 23_100_000 });
  });

  it('gives nothing back when the settled price is not lower', () => {
    expect(refundFor(20_000_000, 19_500_000, 60)).toBe(30_000_000);
    expect(refundFor(20_000_000, 20_400_000, 60)).toBe(0);
  });

  it('prices nothing without a floor area', () => {
    expect(priceOf({ costs: [{ item: 'x', amount: '5' }], profitRate: 0, saleArea: 0, vatRate: 5 }).perM2).toBe(0);
  });
});
