import { describe, expect, it } from 'vitest';
import { allocate, irr, yearly } from './cost-of-sales';

describe('cost of sales and actual IRR (FI-06)', () => {
  it('finds the monthly rate that brings the net cash to zero', () => {
    expect(irr([-100, 110])).toBeCloseTo(0.1, 8);
    // −1000 now, 12 × 100: the textbook 2.92% a month.
    expect(irr([-1000, ...Array(12).fill(100)])).toBeCloseTo(0.02923, 4);
    expect(yearly(0.01)).toBeCloseTo(0.126825, 6);
  });

  it('has no IRR when the cash never changes sign', () => {
    expect(irr([-100, -50])).toBeNull();
    expect(irr([100, 50])).toBeNull();
    expect(irr([])).toBeNull();
  });

  it('keeps a saleable work its own cost and spreads the rest by saleable area', () => {
    const { rows, unallocated } = allocate([
      { code: '01.CT1', name: 'Tháp A', area: 1000, revenue: 5000n, direct: 2000n },
      { code: '01.CT2', name: 'Tháp B', area: 3000, revenue: null, direct: 4000n },
      { code: '01.QL', name: 'Quản lý', area: null, revenue: null, direct: 300n },
    ], 100n);
    expect(rows.map((r) => [r.code, r.shared, r.total])).toEqual([['01.CT1', 100n, 2100n], ['01.CT2', 300n, 4300n], ['01.QL', 0n, 0n]]);
    expect(rows[0]).toMatchObject({ perM2: 2.1, margin: 2900n });
    expect(rows[1]!.margin).toBeNull();
    expect(unallocated).toBe(0n);
    expect(rows.reduce((s, r) => s + r.total, 0n)).toBe(6400n);
  });

  it('leaves the pool unallocated when no work has a saleable area', () => {
    expect(allocate([{ code: 'X', name: 'X', area: null, revenue: null, direct: 5n }], 7n).unallocated).toBe(12n);
  });
});
