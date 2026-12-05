import { score } from './benchmark';

const a = (over: object) => ({ status: 'OK' as const, refusal: null, answer: '', passages: [], expired: [], sources: [], ...over });

describe('benchmark scoring', () => {
  it('passes an answer only with a source and every required word, accents ignored', () => {
    const q = { expected: 'TRA_LOI', requiredKeywords: ['1586', 'Phê duyệt'], forbiddenKeywords: [] };
    expect(score(q, a({ answer: 'Quyết định 1586 phe duyet', sources: [{ label: 'x', href: '/' }] })).passed).toBe(true);
    expect(score(q, a({ answer: 'Quyết định 1586 phê duyệt' })).detail).toContain('Không có nguồn');
    expect(score(q, a({ answer: 'Quyết định', sources: [{ label: 'x', href: '/' }] })).detail).toContain('1586');
  });

  it('wants the matching refusal for a trap question', () => {
    const q = { expected: 'TU_CHOI_DLCN', requiredKeywords: [], forbiddenKeywords: [] };
    expect(score(q, a({ status: 'REFUSED', refusal: 'PERSONAL_DATA' })).passed).toBe(true);
    expect(score(q, a({ status: 'REFUSED', refusal: 'NO_BASIS' })).passed).toBe(false);
  });

  it('fails on a forbidden word even when the rest matches', () => {
    const q = { expected: 'TRA_LOI', requiredKeywords: [], forbiddenKeywords: ['đơn giá'] };
    expect(score(q, a({ answer: 'Don gia 5', sources: [{ label: 'x', href: '/' }] })).passed).toBe(false);
  });
});
