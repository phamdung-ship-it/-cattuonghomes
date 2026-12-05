import { ceilingFor, contractPaymentHits, discountHits, duplicateCommissionHits, nearLimitHits, newPartnerHits, sharedOwnerHits, splitHits, type CommissionRow, type PartnerRow, type RequestRow } from './rules';

const M = 1_000_000;
const at = (d: string) => new Date(`${d}T03:00:00Z`);
const req = (id: string, amount: number, d: string, extra: Partial<RequestRow> = {}): RequestRow => ({
  id, ruleCode: 'ADMIN_EXPENSE', title: id, amount, partnerKey: 'cong ty a', packageCode: null, projectCode: null, link: null, createdAt: at(d), ...extra,
});
const ceilings = new Map([['ADMIN_EXPENSE', [10 * M, 30 * M, 100 * M]]]);
const names = new Map([['ADMIN_EXPENSE', 'Chi phí hành chính']]);
const partner = (taxCode: string, extra: Partial<PartnerRow> = {}): PartnerRow => ({
  taxCode, name: `Công ty ${taxCode}`, representative: '', phone: '', email: '', bank: 'VCB', accountNo: taxCode, createdAt: at('2026-01-01'), ...extra,
});

describe('IC-02 rules', () => {
  it('picks the ceiling of the tier an amount falls in', () => {
    expect(ceilingFor([10 * M, 30 * M], 9 * M)).toBe(10 * M);
    expect(ceilingFor([10 * M, 30 * M], 10 * M)).toBe(10 * M);
    expect(ceilingFor([10 * M, 30 * M], 31 * M)).toBeUndefined();
  });

  it('finds requests split under a ceiling within 30 days, once per run', () => {
    const hits = splitHits([req('a', 8 * M, '2026-11-01'), req('b', 7 * M, '2026-11-20'), req('c', 9 * M, '2026-12-25')], ceilings, names);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ rule: 'SPLIT', refKey: 'SPLIT:a', amount: 15 * M });
    expect(splitHits([req('a', 4 * M, '2026-11-01'), req('b', 5 * M, '2026-11-02')], ceilings, names)).toEqual([]);
    expect(splitHits([req('a', 8 * M, '2026-11-01'), req('b', 7 * M, '2026-11-02', { partnerKey: 'khac' })], ceilings, names)).toEqual([]);
    expect(splitHits([req('a', 8 * M, '2026-11-01'), req('b', 7 * M, '2026-11-02', { packageCode: 'G2' })], ceilings, names)).toEqual([]);
  });

  it('flags a single request at 90% of its ceiling or more', () => {
    expect(nearLimitHits([req('a', 9.5 * M, '2026-11-01'), req('b', 8 * M, '2026-11-01'), req('c', 200 * M, '2026-11-01')], ceilings, names).map((h) => h.refKey)).toEqual(['NEAR_LIMIT:a']);
  });

  it('flags contract payments without an accepted claim past the advance, and payments past the value', () => {
    const c = { id: 'k', number: 'HD1', name: 'Thi công', contractor: 'A', projectCode: '08', value: 100 * M, appendixValue: null, settledValue: null, advanceRate: 10, signedOn: at('2026-01-01') };
    expect(contractPaymentHits([c], [{ id: 's1', code: 'DNC1', contractId: 'k', paymentClaimId: null, amount: 10 * M }])).toEqual([]);
    expect(contractPaymentHits([c], [{ id: 's1', code: 'DNC1', contractId: 'k', paymentClaimId: null, amount: 15 * M }]).map((h) => h.rule)).toEqual(['NO_ACCEPTANCE']);
    expect(contractPaymentHits([{ ...c, signedOn: null }], [{ id: 's1', code: 'DNC1', contractId: 'k', paymentClaimId: null, amount: M }]).map((h) => h.rule)).toEqual(['NO_ACCEPTANCE']);
    const over = contractPaymentHits([c], [{ id: 's1', code: 'DNC1', contractId: 'k', paymentClaimId: 'p1', amount: 80 * M }, { id: 's2', code: 'DNC2', contractId: 'k', paymentClaimId: 'p2', amount: 30 * M }]);
    expect(over).toEqual([expect.objectContaining({ rule: 'OVER_CONTRACT', amount: 10 * M })]);
    expect(contractPaymentHits([{ ...c, appendixValue: 20 * M }], [{ id: 's1', code: 'DNC1', contractId: 'k', paymentClaimId: 'p1', amount: 110 * M }])).toEqual([]);
  });

  it('groups partners sharing a representative, phone, email or account', () => {
    const hits = sharedOwnerHits([
      partner('1', { representative: 'Nguyễn Văn A', phone: '0901 234 567' }),
      partner('2', { representative: 'nguyen van a', phone: '+84901234567' }),
      partner('3', { email: 'x@y.vn' }),
    ]);
    expect(hits.map((h) => h.refKey).sort()).toEqual(['SHARED_OWNER:PHONE:0901234567', 'SHARED_OWNER:REP:nguyen van a']);
  });

  it('flags a partner paid within 30 days of being entered', () => {
    const p = [partner('0101', { createdAt: at('2026-11-01') }), partner('0202', { createdAt: at('2026-01-01') })];
    const pay = (payee: string, d: string) => ({ requestId: 'r', code: 'DNC', payee, paidOn: at(d), amount: M, projectCode: null });
    expect(newPartnerHits(p, [pay('Công ty 0101', '2026-11-10'), pay('0101', '2026-11-12'), pay('0202', '2026-11-10')]).map((h) => h.refKey)).toEqual(['NEW_PARTNER:0101']);
    expect(newPartnerHits(p, [pay('0101', '2026-12-15')])).toEqual([]);
  });

  it('flags an extra discount above 7% and a contract discounting more than allowed', () => {
    const hits = discountHits(
      [{ id: 'b1', code: 'GC1', unit: 'A1', projectCode: '08', basePrice: 100 * M, policyDiscount: 0, extraDiscount: 8 * M }, { id: 'b2', code: 'GC2', unit: 'A2', projectCode: '08', basePrice: 100 * M, policyDiscount: 0, extraDiscount: 7 * M }],
      [{ id: 'c1', code: 'HD1', unit: 'A3', projectCode: '08', discount: 5 * M, allowed: 3 * M }, { id: 'c2', code: 'HD2', unit: 'A4', projectCode: '08', discount: 3 * M, allowed: 3 * M }],
    );
    expect(hits.map((h) => h.refKey)).toEqual(['DISCOUNT:B:b1', 'DISCOUNT:C:c1']);
  });

  it('flags the same contract paid twice and one customer split between payees', () => {
    const line = (contractId: string, customerId: string, payee: 'AGENT' | 'STAFF', who: string, month: string): CommissionRow => ({
      contractId, contractCode: contractId, customer: 'Khách', unit: 'A1', projectCode: '08', payee, agentId: payee === 'AGENT' ? who : null, userId: payee === 'STAFF' ? who : null, name: who, base: '0', rate: 1, amount: String(M), month, customerId,
    });
    const hits = duplicateCommissionHits([line('k1', 'c1', 'AGENT', 'a', '2026-10'), line('k1', 'c1', 'AGENT', 'a', '2026-11'), line('k2', 'c2', 'AGENT', 'a', '2026-10'), line('k3', 'c2', 'STAFF', 'u', '2026-11')]);
    expect(hits.map((h) => h.refKey)).toEqual(['DUP_COMMISSION:K:k1', 'DUP_COMMISSION:C:c2']);
  });
});
