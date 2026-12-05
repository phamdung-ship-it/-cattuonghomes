import { describe, expect, it } from 'vitest';
import { household, money, papers, terms, type TheirContract } from '../../scripts/load-kd-records';

const contract = {
  number: 'HDCH.2612-0001', kind: 'hdmb', status: 'du_thao', signStatus: 'chua_lien_he', signedOn: null, contractOn: '2026-12-01', unit: 'CTS-M2-105A', customer: null, noxhRef: null,
  pretax: null, vatAmount: '105622909', afterTax: '1161852000', unitTotal: null, discount: null, basePrice: '15000000', areaNet: '70.5', areaFloor: null, cornerPct: null,
  cornerAmount: null, maintFee: '21000000', finishValue: null, fireInsurance: null, commonArea: null, lateRate: null, permanentAddress: '', tempAddress: '', requestOn: null,
  coSpouse: true, coName: 'Trần Thị B', coIdNo: '001200000002', coIdOn: null, coIdBy: '', sellerName: 'Công ty CP Cát Tường', sellerAddress: 'Thanh Hoá', sellerPhone: '',
  sellerTaxCode: '', sellerBankAccount: '', sellerBank: '', sellerRep: '', sellerRepTitle: '', sellerProxyNo: '', planSignOn: null, signPlace: '', loanStatus: null, loanBank: '',
  loanDoc3: null, note: '',
} satisfies TheirContract;

describe('load-kd-records mapping', () => {
  it('takes their total and tax, and the price before tax as the difference', () => {
    expect(money(contract, { priceNet: 1, listPrice: 1, taxAmount: 1 })).toEqual({ price: '1056229091', vatAmount: '105622909', total: '1161852000', discount: '0' });
  });

  it('falls back to the unit price build-up, and refuses a contract with no price at all', () => {
    const bare = { ...contract, afterTax: null, vatAmount: null };
    expect(money(bare, { priceNet: '900000000', listPrice: null, taxAmount: '80000000' })).toMatchObject({ price: '820000000', total: '900000000' });
    expect(money(bare, { priceNet: null, listPrice: null, taxAmount: null })).toBeNull();
  });

  it('keeps only filled detail fields under our names and maps the signing status', () => {
    expect(terms(contract)).toEqual({ coSpouse: true, coName: 'Trần Thị B', coIdNo: '001200000002', sellerName: 'Công ty CP Cát Tường', sellerAddress: 'Thanh Hoá', basePricePerM2: 15000000, areaNet: 70.5, maintFee: 21000000, signStatus: 'NOT_CONTACTED' });
  });

  it('builds the household from members, or from the file customer when members are empty', () => {
    expect(household([{ name: 'Nguyễn Văn Công', id_no: '010086006801', bday: '5', bmonth: '8', byear: '1986' }], null)).toEqual([{ name: 'Nguyễn Văn Công', idNo: '010086006801', phone: '', relation: 'Chủ hộ', birthDate: '1986-08-05' }]);
    expect(household([], { name: 'Lê C', phone: '0900000003', idNo: '' })).toEqual([{ name: 'Lê C', idNo: '', phone: '0900000003', relation: 'Chủ hộ' }]);
  });

  it('marks a paper received only when they ticked it', () => {
    expect(papers([{ n: 'Đơn đăng ký mua nhà', st: '', qty: 1 }, { n: 'Xác nhận đối tượng', st: 'da_nhan', qty: 2 }])).toEqual([{ item: 'Đơn đăng ký mua nhà', qty: 1, ok: false }, { item: 'Xác nhận đối tượng', qty: 2, ok: true }]);
  });
});
