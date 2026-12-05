import { describe, expect, it } from 'vitest';
import { changed, contractStatus, covers, paidOf, pickCustomer, planSteps, priceItem, rentOf, sameBuyer, unitStatus, type TheirPolicy } from '../../scripts/kd-sync';

describe('kd-sync rules', () => {
  it('takes their unit status unless our ledger sold the unit', () => {
    expect(unitStatus('chua_mo_ban', 'AVAILABLE', false)).toEqual({ status: 'NOT_LAUNCHED', why: 'take' });
    expect(unitStatus('giu_cho', 'AVAILABLE', false)).toEqual({ status: 'RESERVED', why: 'take' });
    expect(unitStatus('con_ban', 'AVAILABLE', false)).toEqual({ status: null, why: 'same' });
    expect(unitStatus('chua_mo_ban', 'CONTRACTED', true)).toEqual({ status: null, why: 'ledger' });
    expect(unitStatus('giu_cho', 'CONTRACTED', true)).toEqual({ status: null, why: 'conflict' });
    expect(unitStatus('da_ban_giao', 'CONTRACTED', true)).toEqual({ status: 'HANDED_OVER', why: 'take' });
    expect(unitStatus('khong_ro', 'AVAILABLE', false)).toEqual({ status: null, why: 'unknown' });
  });

  it('refuses a shared phone when the ID cards differ, then falls back to a unique name', () => {
    const a = { id: 'a', name: 'Nguyễn Văn A', idNo: '001' };
    const b = { id: 'b', name: 'Trần Thị B', idNo: '' };
    const imported = new Set(['b']);
    const byId = new Map([['001', a]]);
    const byPhone = new Map([['0900000001', a]]);
    const byName = new Map([['nguyen van a', [a]], ['tran thi b', [b]]]);
    expect(pickCustomer({ name: 'Nguyen Van A', phone: '', idNo: '001' }, byId, byPhone, byName, imported, '')).toBe(a);
    expect(pickCustomer({ name: 'Lê C', phone: '0900000001', idNo: '' }, byId, byPhone, byName, imported, '0900000001')).toBe(a);
    expect(pickCustomer({ name: 'Lê C', phone: '0900000001', idNo: '999' }, byId, byPhone, byName, imported, '0900000001')).toBeNull();
    expect(pickCustomer({ name: 'Trần Thị B', phone: '0900000001', idNo: '999' }, byId, byPhone, byName, imported, '0900000001')).toBe(b);
    expect(pickCustomer({ name: 'Nguyễn Văn A', phone: '0900000001', idNo: '999' }, byId, byPhone, byName, imported, '0900000001')).toBe(a);
  });

  it('writes only fields that really changed, reading Decimal and Date as their export does', () => {
    const decimal = { toFixed: () => '', toString: () => '1161852000' };
    const ours = { amount: decimal, dueOn: new Date('2026-11-26T00:00:00Z'), title: 'Đợt 1', note: '' };
    expect(changed(ours, { amount: '1161852000', dueOn: new Date('2026-11-26'), title: 'Đợt 1', note: null })).toEqual({});
    expect(changed(ours, { amount: 1161852001, title: 'Đợt 2', skip: undefined })).toEqual({ amount: 1161852001, title: 'Đợt 2' });
    expect(changed({ household: [{ relation: 'Chủ hộ', name: 'A' }] }, { household: [{ name: 'A', relation: 'Chủ hộ' }] })).toEqual({});
  });

  it('never pulls a contract of ours back to their draft', () => {
    expect(contractStatus('DRAFT', 'READY')).toBe('READY');
    expect(contractStatus('DRAFT', 'LEGAL_REVIEW')).toBe('LEGAL_REVIEW');
    expect(contractStatus('SIGNED', 'READY')).toBe('SIGNED');
    expect(contractStatus('CANCELLED', 'DRAFT')).toBe('CANCELLED');
    expect(contractStatus('DRAFT', 'SIGNED')).toBe('SIGNED');
    expect(contractStatus('DRAFT', 'DRAFT')).toBe('DRAFT');
  });

  it('sums receipts and dates an installment only when fully paid', () => {
    expect(paidOf(318535500, [{ amount: 300000000, paidOn: '2026-11-26' }, { amount: 18535500, paidOn: '2026-11-25' }])).toEqual({ paidAmount: 318535500, paidOn: '2026-11-26' });
    expect(paidOf(690160250, [{ amount: 1, paidOn: '2026-11-26' }])).toEqual({ paidAmount: 1, paidOn: null });
    expect(paidOf(10, [])).toEqual({ paidAmount: 0, paidOn: null });
  });

  const policy = (p: Partial<TheirPolicy>): TheirPolicy => ({
    code: 'CSBH01', version: 1, kind: 'ban', name: '', docNo: '', projects: ['CTS'], startOn: '2026-11-01', endOn: '2026-12-31', units: '', mode: 'bang_hang', unitPrice: null, maintPct: null,
    vatPct: 5, finishValues: {}, paySchedule: [], finishSchedule: [], maintStep: 3, content: '', sellerTypes: '', rentMode: null, rentPrice: null, rentPriceCorner: null, rentPriceLift: null,
    rentFixed: null, rentVatPct: null, rentTerm: null, depositMode: null, depositMonths: null, rentValues: {}, ...p,
  });
  const unit = { code: 'CTS-K-105', block: 'K', floorArea: 62.5, position: '', pretax: '1019378625', vatPct: '5', priceNet: '1070348000', maintFee: '20388000' };

  it('reads «Căn hộ áp dụng» as their polHas: unit codes, a building, or every unit', () => {
    expect(covers({ units: 'CTS-K-101, CTS-K-105' }, 'cts-k-105', 'K')).toBe(true);
    expect(covers({ units: 'CTS-K-101' }, 'CTS-K-105', 'K')).toBe(false);
    expect(covers({ units: 'K' }, 'CTS-K-105', 'K')).toBe(true);
    expect(covers({ units: '' }, 'CTS-K-105', 'K')).toBe(true);
  });

  it('prices a unit at its own table price, rounded after VAT, with the maintenance fee and the policy finishing value', () => {
    // Their sign-up shows 1.070.348.000 + 20.388.000 = 1.090.736.000, not pretax × 1,05.
    expect(priceItem(unit, policy({ finishValues: { 'CTS-K-105': 350000000 } }))).toEqual({ price: 1019378625, vatRate: 5, total: 1070348000, maintFee: 20388000, finishValue: 350000000 });
    expect(priceItem(unit, null)?.finishValue).toBeNull();
    expect(priceItem({ ...unit, pretax: null, priceNet: null }, null)).toBeNull();
    // «Đơn giá × diện tích thông thủy»: the unit price includes VAT; maintenance 2 % of the price before VAT, to the thousand.
    expect(priceItem(unit, policy({ mode: 'don_gia', unitPrice: 20000000, maintPct: 2 }))).toEqual({ price: 1190476190, vatRate: 5, total: 1250000000, maintFee: 23810000, finishValue: null });
  });

  it('turns their schedule into plan steps, the maintenance row at its own place', () => {
    const rows = [{ dot: 1, pct: 30, days: 0, name: 'Ký HĐ' }, { dot: 2, pct: 65, days: null, name: 'Bàn giao' }, { dot: 3, pct: 5, days: null, name: 'Sổ' }, { maint: true, days: null, name: 'Thu phí bảo trì' }];
    expect(planSteps(rows as never, 3)).toEqual([
      { title: 'Ký HĐ', percent: 30, days: 0 }, { title: 'Bàn giao', percent: 65, days: null }, { title: 'Thu phí bảo trì', percent: 0, days: null, maint: true }, { title: 'Sổ', percent: 5, days: null },
    ]);
    expect(planSteps(rows.slice(0, 3) as never, 3)).toHaveLength(3);
  });

  it('works out their monthly rent: the unit own price or the fixed one, with VAT, plus furniture', () => {
    const lease = policy({ kind: 'thue', rentMode: 'co_dinh', rentFixed: 4000000, rentVatPct: 10, rentValues: { 'CTS-K-105': 5000000 }, finishValues: { 'CTS-K-105': 6000000 } });
    expect(rentOf(lease, unit)).toBe(11500000);
    expect(rentOf(lease, { ...unit, code: 'CTS-K-106' })).toBe(4400000);
    expect(rentOf(policy({ kind: 'thue', rentMode: 'don_gia', rentPrice: 93287, rentVatPct: 0 }), unit)).toBe(5830000);
  });

  it('tells their HĐMB converting our HĐV from a sale to someone else', () => {
    const k = { customer: { name: 'Lê Văn B', idNo: '002' }, coName: 'Nguyễn Thị A', coIdNo: '' };
    expect(sameBuyer({ name: 'Nguyen Thi A', idNo: '' }, k)).toBe(true);
    expect(sameBuyer({ name: 'Trần C', idNo: '002' }, k)).toBe(true);
    expect(sameBuyer({ name: 'Phạm D', idNo: '' }, k, [{ name: 'Phạm D', id_no: '009' }])).toBe(true);
    expect(sameBuyer({ name: 'Phạm D', idNo: '' }, k)).toBe(false);
  });
});
