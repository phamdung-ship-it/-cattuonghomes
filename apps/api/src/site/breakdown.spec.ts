import { describe, expect, it } from 'vitest';
import { breakdown } from './breakdown';

describe('breakdown', () => {
  it('groups signed acceptance by building then floor, as a share of the contract', () => {
    const out = breakdown([
      { location: 'CT-01 Tháp A · Tầng 3', quantity: 10, unitPrice: 100 },
      { location: 'CT-01 Tháp A · Tầng 10', quantity: 5, unitPrice: 100 },
      { location: 'CT-01 Tháp A · Tầng 3', quantity: 5, unitPrice: 100 },
      { location: 'Tuyến N1', quantity: 2, unitPrice: 1000 },
    ], 10_000);
    expect(out).toEqual([
      { name: 'CT-01 Tháp A', value: 2000, percent: 20, floors: [{ name: 'Tầng 3', value: 1500, percent: 15 }, { name: 'Tầng 10', value: 500, percent: 5 }] },
      { name: 'Tuyến N1', value: 2000, percent: 20, floors: [] },
    ]);
  });

  it('reports zero share when the lot has no contract value yet', () => {
    expect(breakdown([{ location: 'CT-02', quantity: 1, unitPrice: 1 }], 0)[0]!.percent).toBe(0);
  });
});
