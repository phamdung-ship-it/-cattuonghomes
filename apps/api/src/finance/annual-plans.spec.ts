import { describe, expect, it } from 'vitest';
import { annualSummary, balanced } from './annual-plans';
import { bsSummary } from './balance-sheets';

const months = (v: number) => Array<bigint>(12).fill(BigInt(v));

describe('annual plan summary (FIN-AN01)', () => {
  it('runs the cash month by month and puts March closing into the balance sheet', () => {
    const s = annualSummary({ opening: 100n, cashIn: { 'Thu bán hàng': months(50) }, cashOut: { Thuế: months(20), 'Chi khác': months(10) }, revenue: { goods: months(70) }, costs: { operating: months(40) }, balanceSheet: { asset_fixed: 500n, equity_owner: 1000n } });
    expect(s.opening[0]).toBe(100n);
    expect(s.closing[0]).toBe(120n);
    expect(s.opening[1]).toBe(120n);
    expect(s.closingBalance).toBe(100n + 12n * 20n);
    expect(s.profit[3]).toBe(30n);
    expect(s.assets).toBe(340n + 500n);
    expect(s.difference).toBe(840n - 1000n);
    expect(balanced(s.difference)).toBe(false);
    expect(balanced(1n)).toBe(true);
  });
});

describe('actual balance sheet (FIN-26)', () => {
  it('adds totals only, never their detail lines', () => {
    const s = bsSummary({ cash: 10n, receivables_total: 30n, receivables_internal: 5n, receivables_external: 25n, fixed_assets: 60n, trade_payables: 40n, trade_payables_internal: 15n, owner_equity: 60n });
    expect(s.totalAssets).toBe(100n);
    expect(s.totalSources).toBe(100n);
    expect(s.difference).toBe(0n);
    expect(s).toMatchObject({ receivablesInternal: 5n, payablesInternal: 15n });
  });
});
