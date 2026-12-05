import { NOT_DUE_ON, customerKey, installments, unitKind } from '../../scripts/load-sale-contracts';

const sum = (xs: { amount: number; paidAmount: number }[]) => ({ total: xs.reduce((s, x) => s + x.amount, 0), paid: xs.reduce((s, x) => s + x.paidAmount, 0) });

describe('legacy contracts from the debt workbook', () => {
  it('keeps the workbook figures: total, due to date and paid add up as stated', () => {
    const p = installments({ total: 1000, dueToDate: 600, paid: 400 }, '2026-11-23');
    expect(p).toEqual([
      { no: 1, title: expect.any(String), amount: 600, paidAmount: 400, dueOn: '2026-11-23', paidOn: null },
      { no: 2, title: expect.any(String), amount: 400, paidAmount: 0, dueOn: NOT_DUE_ON, paidOn: null },
    ]);
  });

  it('puts money paid ahead of the due date on the part not yet due, and keeps an overpayment', () => {
    expect(installments({ total: 1000, dueToDate: 600, paid: 800 }, '2026-11-23').map((x) => x.paidAmount)).toEqual([600, 200]);
    const over = installments({ total: 1000, dueToDate: 1000, paid: 1200 }, '2026-11-23');
    expect(sum(over)).toEqual({ total: 1000, paid: 1200 });
    expect(over[0]!.paidOn).toBe('2026-11-23');
    const early = installments({ total: 1000, dueToDate: 0, paid: 1100 }, '2026-11-23');
    expect(sum(early)).toEqual({ total: 1000, paid: 1100 });
  });

  it('caps a due figure above the price and a fully paid contract has one closed line', () => {
    expect(sum(installments({ total: 1000, dueToDate: 1500, paid: 0 }, '2026-11-23'))).toEqual({ total: 1000, paid: 0 });
    expect(installments({ total: 1000, dueToDate: 1000, paid: 1000 }, '2026-11-23')).toHaveLength(1);
  });

  it('one buyer is one customer by code and name, accents and spaces aside', () => {
    expect(customerKey(' kh01 ', 'Nguyễn  Văn Đức')).toBe(customerKey('KH01', 'nguyen van duc'));
    expect(customerKey('KH01', 'Nguyễn Văn Đức')).not.toBe(customerKey('KH01', 'Trần Thị B'));
  });

  it('shophouse rows are houses', () => {
    expect(unitKind('TNS-OTM.8-7')).toBe('Nhà liền kề');
    expect(unitKind('CTS-K-0202')).toBe('Căn hộ');
    expect(unitKind('TN_N1_0211')).toBe('Căn hộ');
  });
});
