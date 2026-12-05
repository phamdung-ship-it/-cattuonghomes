import { describe, expect, it } from 'vitest';
import { afterVat, agingBand, dealPrice, lateFee, lateInterest, render, schedule, withVat } from './deal';
import { finishOwed, wholeProject } from './ledger';

describe('sales deal arithmetic', () => {
  it('prices a deal from the list price, policy discounts and the extra discount', () => {
    const r = dealPrice(2_000_000_000n, [{ id: 'a', kind: 'DISCOUNT', percent: 2, amount: null }, { id: 'b', kind: 'DISCOUNT', percent: null, amount: 10_000_000 }, { id: 'c', kind: 'GIFT', percent: null, amount: null }], 40_000_000n);
    expect(r).toEqual({ policy: 50_000_000n, net: 1_910_000_000n, extraPercent: 2 });
    expect(withVat(1_910_000_000n, 10)).toBe(2_101_000_000n);
    expect(() => dealPrice(100n, [], 100n)).toThrow();
  });

  it('splits the total into installments due after signing, the last one taking the rounding', () => {
    const s = schedule(1_000_000_001n, [{ title: 'Ký HĐ', percent: 30, days: 0 }, { title: 'Đợt 2', percent: 40, days: 90 }, { title: 'Bàn giao', percent: 30, days: 365 }], '2026-12-01');
    expect(s.map((x) => [x.amount, x.dueOn])).toEqual([[300_000_000n, '2026-12-01'], [400_000_000n, '2027-03-01'], [300_000_001n, '2027-12-01']]);
  });

  it('takes a row by amount first and shares the rest by percent', () => {
    const s = schedule(1_000_000_001n, [{ title: 'Ký HĐ', percent: 0, amount: 100_000_000, days: 0 }, { title: 'Đợt 2', percent: 50, days: 30 }, { title: 'Bàn giao', percent: 50, days: null, event: 'HANDOVER' }], '2026-12-01');
    expect(s.map((x) => [x.percent, x.amount])).toEqual([[null, 100_000_000n], [50, 450_000_001n], [50, 450_000_000n]]);
  });

  it('puts the Khối maintenance fee on its own row, due with the row before, outside the share of the total', () => {
    const plan = [{ title: 'Ký', percent: 30, days: 0 }, { title: 'Bàn giao', percent: 65, days: 30 }, { title: 'Phí bảo trì', percent: 0, days: null, maint: true }, { title: 'Sổ', percent: 5, days: 60 }];
    const s = schedule(1_061_785_000n, plan, '2026-11-26', 20_224_000n);
    expect(s.map((x) => [x.no, x.amount, x.dueOn])).toEqual([[1, 318_535_500n, '2026-11-26'], [2, 690_160_250n, '2026-12-26'], [3, 20_224_000n, '2026-12-26'], [4, 53_089_250n, '2027-01-25']]);
    // Their figure: 1.061.785.000 after VAT + 20.224.000 maintenance = 1.082.009.000.
    expect(s.reduce((t, x) => t + x.amount, 0n)).toBe(1_082_009_000n);
    expect(schedule(1_000n, plan, '2026-11-26')).toHaveLength(3);
  });

  it('keeps the price list own rounded after-VAT figure until a discount moves the price', () => {
    expect(afterVat(1_019_378_625n, 1_019_378_625n, 5, 1_070_348_000n)).toBe(1_070_348_000n);
    expect(afterVat(1_019_378_625n, 1_019_378_625n, 5, null)).toBe(withVat(1_019_378_625n, 5));
    expect(afterVat(1_000_000_000n, 1_019_378_625n, 5, 1_070_348_000n)).toBe(1_050_000_000n);
  });

  it('counts the whole project as their dashboard: units on sale, sold by status, contract value else table price', () => {
    const units = [
      { project: '07', code: 'A', status: 'CONTRACTED', price: 1_000 }, { project: '07', code: 'B', status: 'AVAILABLE', price: 2_000 },
      { project: '07', code: 'C', status: 'HANDED_OVER', price: null }, { project: '07', code: 'D', status: 'NOT_LAUNCHED', price: null },
    ];
    expect(wholeProject(units, [{ project: '07', unitCode: 'A', total: 1_500 }, { project: '07', unitCode: 'A', total: 300 }, { project: '07', unitCode: 'C', total: 900 }]).get('07'))
      .toEqual({ units: 4, sold: 2, saleValue: 1_800 + 2_000 + 900, noPrice: 1 });
  });

  it('pays the earliest finishing rows first and keeps what the schedule does not cover', () => {
    expect(finishOwed({ project: '07', unitCode: 'A', value: 300, paid: 100, rows: [{ amount: 150, dueOn: '2026-12-06' }, { amount: 150, dueOn: '2026-11-26' }] }))
      .toEqual([{ dueOn: '2026-11-26', owed: 50 }, { dueOn: '2026-12-06', owed: 150 }]);
    expect(finishOwed({ project: '07', unitCode: 'A', value: 300, paid: 0, rows: [] })).toEqual([{ dueOn: null, owed: 300 }]);
  });

  it('fines only past the grace days, each late payment for its own days', () => {
    // 100 m due 01/12, paid 60 m on 05/12 (4 days, within grace) and 40 m on 21/12 (20 days): 40 m × 0.05 % × 20.
    expect(lateFee(100_000_000n, '2026-12-01', [{ amount: 60_000_000n, paidOn: '2026-12-05' }, { amount: 40_000_000n, paidOn: '2026-12-21' }], '2027-01-10', 0.05, 10)).toBe(400_000n);
    // Still owing 100 m 15 days on: 100 m × 0.05 % × 15.
    expect(lateFee(100_000_000n, '2026-12-01', [], '2026-12-16', 0.05, 10)).toBe(750_000n);
    expect(lateFee(100_000_000n, '2026-12-01', [], '2026-12-08', 0.05, 10)).toBe(0n);
    expect([0, 3, 10, 11, 30, 31, 91].map(agingBand)).toEqual(['', '1-10', '1-10', '11-30', '11-30', '31-90', '>90']);
  });

  it('fills the template and leaves unknown keys visible', () => {
    expect(render('Bên mua {{ten_khach}}, căn {{ ma_can }}, {{la}}', { ten_khach: 'An', ma_can: 'A-1201' })).toBe('Bên mua An, căn A-1201, {{la}}');
  });

  it('charges Khối late interest per year after the contract\'s 90 free days (BR-KD-79)', () => {
    // dac-ta example: 400 tr due 01/03, paid in full 30/06, 12 %/year → 121 days, 90 free, 31 charged.
    const row = { id: 'a', amount: 400_000_000n, dueOn: '2027-03-01', paid: [{ amount: 400_000_000n, paidOn: '2027-06-30' }] };
    const r = lateInterest([row], 12, '2027-07-15');
    expect([r.total, r.lateDays, r.freeUsed, r.paidDays, r.perRow.get('a')]).toEqual([4_076_712n, 121, 90, 31, 4_076_712n]);
    // No rate: not zero but unknown, while the days still count.
    expect(lateInterest([row], null, '2027-07-15')).toMatchObject({ total: null, lateDays: 121, freeLeft: 0 });
    // The free fund is spent once for the whole contract; a second late row only pays.
    const two = lateInterest([{ id: 'a', amount: 100n * 1_000_000n, dueOn: '2027-01-01', paid: [{ amount: 100_000_000n, paidOn: '2027-03-02' }] }, { id: 'b', amount: 365_000_000n, dueOn: '2027-04-01', paid: [] }], 10, '2027-05-01');
    // 60 free days on row a, then 30 more free on row b (30 days: 01/04 → 01/05), nothing charged yet.
    expect([two.freeUsed, two.paidDays, two.total]).toEqual([90, 0, 0n]);
    expect(lateInterest([{ id: 'b', amount: 365_000_000n, dueOn: '2027-01-01', paid: [] }], 10, '2027-04-11').total).toBe(1_000_000n);
  });
});
