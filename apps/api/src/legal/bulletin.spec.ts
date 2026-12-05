import { describe, expect, it } from 'vitest';
import { cleanItems, daysLeft, draftStatus, matchFields, reviewState } from './bulletin';

const fields = [
  { code: 'TAX', keywords: ['thuế'] },
  { code: 'LAND', keywords: ['cho thuê đất', 'đất đai'] },
  { code: 'HOUSING', keywords: ['nhà ở'] },
];

describe('matchFields', () => {
  it('keeps accents so rent is not tax', () => {
    expect(matchFields('Nghị định về cho thuê đất', fields)).toEqual(['LAND']);
    expect(matchFields('Luật Thuế thu nhập doanh nghiệp', fields)).toEqual(['TAX']);
  });
  it('matches whole words only', () => {
    expect(matchFields('Nhà ởi', fields)).toEqual([]);
    expect(matchFields('Luật Nhà ở (sửa đổi)', fields)).toEqual(['HOUSING']);
  });
});

describe('draft dates', () => {
  it('reads an open draft past its due date as closed', () => {
    expect(draftStatus('OPEN', '2026-11-20', '2026-11-27')).toBe('CLOSED');
    expect(draftStatus('OPEN', '2026-11-27', '2026-11-27')).toBe('OPEN');
    expect(draftStatus('PASSED', '2026-11-20', '2026-11-27')).toBe('PASSED');
    expect(daysLeft('2026-12-04', '2026-11-27')).toBe(7);
  });
});

describe('cleanItems', () => {
  it('drops items without a headline and unknown keys', () => {
    const out = cleanItems([{ headline: ' A ', points: ['x', '', 3], extra: 1, issuedOn: 'bad' }, { summary: 'no headline' }]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ headline: 'A', points: ['x'], issuedOn: null, lawId: null });
    expect(out[0]).not.toHaveProperty('extra');
  });
});

describe('reviewState', () => {
  const sent = new Date('2026-11-20T02:00:00Z');
  const steps = (manager: string, legal: string, decided: Date | null = null) => [
    { order: 0, positionCode: 'MANAGER', status: manager, decidedAt: decided },
    { order: 1, positionCode: 'HOME-ADM-02', status: legal, decidedAt: null },
    { order: 2, positionCode: 'HOME-BOD-01', status: 'WAITING', decidedAt: null },
  ];
  it('waits for the manager first', () => {
    expect(reviewState({ status: 'PENDING', createdAt: sent }, steps('PENDING', 'WAITING'))?.state).toBe('UPCOMING');
  });
  it('is due two days after the step before it', () => {
    expect(reviewState({ status: 'PENDING', createdAt: sent }, steps('APPROVED', 'PENDING', new Date('2026-11-24T03:00:00Z')))).toMatchObject({ state: 'WAITING', due: '2026-11-26' });
  });
  it('says returned when Pháp chế refused, withdrawn when the writer pulled it', () => {
    expect(reviewState({ status: 'REJECTED', createdAt: sent }, steps('APPROVED', 'REJECTED'))?.state).toBe('RETURNED');
    expect(reviewState({ status: 'CANCELLED', createdAt: sent }, steps('APPROVED', 'PENDING'))?.state).toBe('WITHDRAWN');
  });
  it('ignores letters without a legal step', () => {
    expect(reviewState({ status: 'PENDING', createdAt: sent }, [{ order: 0, positionCode: 'MANAGER', status: 'PENDING', decidedAt: null }])).toBeNull();
  });
});

describe('old–new comparison', () => {
  it('copies the old article from the library and keeps known keys only', async () => {
    const { cleanComparison, oldArticle } = await import('./bulletin');
    const laws = [{ id: '00000000-0000-0000-0000-000000000001', number: '15/2021/NĐ-CP', provisions: [{ label: 'Điều 5', heading: 'Hồ sơ', content: 'Nội dung cũ' }] }];
    expect(oldArticle(laws, 'Điều 5 Nghị định 15/2021/NĐ-CP')).toEqual({ lawId: laws[0].id, text: 'Hồ sơ: Nội dung cũ' });
    expect(oldArticle(laws, 'Điều 9')).toBeNull();
    const c = cleanComparison({ relation: 'AMENDS_PART', confidence: 'X', rows: [{ newArticle: 'Điều 1', change: 'WHAT', oldText: 'a' }], oldLaws: [{ id: 'bad' }] });
    expect(c).toMatchObject({ relation: 'AMENDS_PART', confidence: 'LOW', oldLaws: [], rows: [{ change: 'AMENDED', oldText: 'a', oldLawId: null }] });
    expect(cleanComparison(null)).toBeNull();
  });

  it('writes the e-mail text of an issue', async () => {
    const { mailText } = await import('./bulletins.controller');
    const t = mailText({ title: 'Bản tin 11', intro: 'Mở đầu', items: [{ headline: 'Nghị định mới', summary: 'Tóm tắt', points: ['Điểm 1'], advice: 'Làm ngay' }], drafts: [{ title: 'Dự thảo A', commentDue: '2026-12-31' }] });
    expect(t).toContain('1. Nghị định mới\nTóm tắt\n- Điểm 1\nKhuyến nghị: Làm ngay');
    expect(t).toContain('- Dự thảo A (hạn góp ý 31/12/2026)');
  });
});
