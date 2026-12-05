import { isLate, lineResult, score, type LineInput } from './vouchers';

const l = (p: Partial<LineInput>): LineInput => ({ level: 'REQUIRED', onMissing: 'BLOCK', applicability: null, answered: false, originalCheck: null, ...p });

describe('voucher check scoring (L3)', () => {
  it('judges one line', () => {
    expect(lineResult(l({}))).toBe('MISSING');
    expect(lineResult(l({ level: 'CONDITIONAL' }))).toBe('AWAITING_CONFIRMATION');
    expect(lineResult(l({ level: 'CONDITIONAL', applicability: 'NOT_APPLICABLE' }))).toBe('NOT_APPLICABLE');
    expect(lineResult(l({ answered: true }))).toBe('MET');
    expect(lineResult(l({ answered: true, originalCheck: 'MISMATCH' }))).toBe('COPY_FAILED');
  });

  it('blocks on a missing blocking line, only warns for the old books', () => {
    const lines = [l({ answered: true }), l({ onMissing: 'BLOCK' }), l({ level: 'CONDITIONAL', onMissing: 'WARN' })];
    expect(score(lines, false)).toMatchObject({ result: 'MISSING', handling: 'BLOCK', unmetCount: 2, missingCount: 1, tabs: ['MISSING_BLOCK', 'AWAITING_CONFIRMATION', 'AWAITING_ORIGINAL'], percent: 33 });
    expect(score(lines, true).handling).toBe('WARN');
    expect(score([l({ answered: true, originalCheck: 'MATCH' }), l({ level: 'CONDITIONAL', applicability: 'NOT_APPLICABLE' })], false)).toMatchObject({ result: 'MET', handling: 'NONE', tabs: ['MET'], percent: 100 });
  });

  it('marks a paper «Lập bổ sung» when dated after signing or attached late, history excepted', () => {
    const r = { start: '2026-11-02', maxDays: 5, workdays: (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000) };
    const at = (d: string) => new Date(`${d}T03:00:00Z`);
    expect(isLate({ voucherCode: 'CT-QDCDT', documentOn: at('2026-11-10'), attachedAt: at('2026-11-10') }, 'BEFORE_SIGNING', '2026-11-05', r)).toBe(true);
    expect(isLate({ voucherCode: 'CT-HD', documentOn: at('2026-11-10'), attachedAt: at('2026-11-10') }, 'BEFORE_SIGNING', '2026-11-05', r)).toBe(false);
    expect(isLate({ voucherCode: 'CT-BBNT', documentOn: at('2026-11-03'), attachedAt: at('2026-11-20') }, 'PAYMENT', null, r)).toBe(true);
    expect(isLate({ voucherCode: 'CT-BBNT', documentOn: at('2026-10-01'), attachedAt: at('2026-11-20') }, 'PAYMENT', null, r)).toBe(false);
    expect(score([l({ answered: true, originalCheck: 'MATCH', late: true })], false).tabs).toEqual(['LATE', 'MET']);
  });
});
