import { parseAiCheck } from './compliance.controller';
import { describe, expect, it } from 'vitest';
import { confirmBlock, dutyTargets, meetsActivation, periodLabel, receiptState, verdictState, type PeriodFacts } from './duties';

const T = '2026-11-27';
const base: PeriodFacts = { status: 'OPEN', dueOn: '2026-12-15', internalDueOn: '2026-12-10', requestedAt: null, reminderCount: 0, submittedOn: null, reviewNote: '', files: 0 };

describe('compliance period columns', () => {
  it('keeps «received» apart from «complied»', () => {
    expect(receiptState(base, T).label).toBe('Chưa gửi yêu cầu');
    expect(receiptState({ ...base, requestedAt: new Date() }, T).label).toBe('Đã gửi yêu cầu');
    expect(receiptState({ ...base, requestedAt: new Date(), reminderCount: 2 }, T).label).toBe('Đã nhắc (2)');
    expect(receiptState({ ...base, dueOn: '2026-11-20' }, T)).toEqual({ label: 'Quá hạn — chưa nộp', tone: 'danger' });
    const filed = { ...base, status: 'SUBMITTED', submittedOn: '2026-11-25', files: 2 };
    expect(receiptState(filed, T).label).toBe('Đã nhận hồ sơ 25/11/2026 · 2 tệp');
    expect(verdictState(filed, T).label).toBe('Chưa kiểm tra');
    expect(verdictState({ ...filed, status: 'CHECKING' }, T).label).toBe('Đang kiểm tra');
    expect(verdictState({ ...filed, status: 'ACCEPTED' }, T).label).toBe('Đã tuân thủ');
    expect(verdictState({ ...base, dueOn: '2026-11-01' }, T).label).toBe('Quá hạn');
    expect(receiptState({ ...filed, status: 'NEEDS_INFO' }, T).label).toBe('Yêu cầu bổ sung');
  });

  it('opens «Xác nhận tuân thủ» only when every required part is filed, checked Đạt, by someone else', () => {
    const items = [
      { id: 'a', name: 'Tờ khai', required: true, submissions: 1, result: 'PASS', checkedById: 'u1' },
      { id: 'b', name: 'Phụ lục', required: false, submissions: 0, result: null, checkedById: null },
    ];
    expect(confirmBlock(items, 1, 'u2')).toBeNull();
    expect(confirmBlock(items, 1, 'u1')?.reason).toMatch(/khác người kiểm tra/);
    expect(confirmBlock([{ ...items[0]!, submissions: 0 }], 0, 'u2')?.missing).toEqual(['Tờ khai']);
    expect(confirmBlock([{ ...items[0]!, result: 'MISMATCH' }], 1, 'u2')?.reason).toMatch(/Chưa kiểm Đạt: Tờ khai/);
    expect(confirmBlock([], 0, 'u2')?.reason).toMatch(/Chưa có lần nộp/);
    expect(confirmBlock([], 1, 'u2')).toBeNull();
  });

  it('names periods in words', () => {
    expect(periodLabel('2026-M11')).toBe('Tháng 11/2026');
    expect(periodLabel('2026-Q4')).toBe('Quý 4/2026');
    expect(periodLabel('2026-H1')).toBe('6 tháng đầu/2026');
    expect(periodLabel('2026')).toBe('2026');
  });
});

describe('parseAiCheck', () => {
  it('reads «Kết quả | nhận xét» in the check words and refuses anything else', () => {
    expect(parseAiCheck('- Thiếu | Không có phụ lục số liệu')).toEqual({ result: 'MISSING', note: 'Không có phụ lục số liệu' });
    expect(parseAiCheck('Không khớp số liệu | Doanh thu khác sổ | quý 3')).toEqual({ result: 'MISMATCH', note: 'Doanh thu khác sổ | quý 3' });
    expect(parseAiCheck('Chưa kiểm | x')).toBeNull();
    expect(parseAiCheck('Đạt |')).toBeNull();
    expect(parseAiCheck('Có vẻ ổn')).toBeNull();
  });
});

describe('duty scope (CTG One cacDichApDung)', () => {
  const obj = (id: string, attributes: Record<string, unknown>, extra: Partial<{ entityCode: string; kind: string; active: boolean }> = {}) =>
    ({ id, code: id.toUpperCase(), kind: 'PROJECT', entityCode: 'CT', projectCode: null, active: true, attributes, ...extra });
  const duty = { entityCode: null, entityCodes: [] as string[], objectKind: 'PROJECT', objectIds: [] as string[], activation: [] as { field: string; op: string; value?: string }[] };

  it('multiplies over active projects of the entities, picked ones only, meeting every condition', () => {
    const objects = [obj('a', { dien_tich: '12000', loai: 'Nhà ở xã hội' }), obj('b', { dien_tich: '3000' }), obj('c', { dien_tich: '20000' }, { entityCode: 'HB' }), obj('d', {}, { active: false }), obj('e', {}, { kind: 'FACILITY' })];
    expect(dutyTargets(duty, objects).map((t) => t.suffix)).toEqual(['A', 'B', 'C']);
    expect(dutyTargets({ ...duty, entityCodes: ['CT'] }, objects).map((t) => t.suffix)).toEqual(['A', 'B']);
    expect(dutyTargets({ ...duty, objectIds: ['b', 'c'] }, objects).map((t) => t.objectId)).toEqual(['b', 'c']);
    expect(dutyTargets({ ...duty, activation: [{ field: 'dien_tich', op: 'GT', value: '10000' }] }, objects).map((t) => t.suffix)).toEqual(['A', 'C']);
    expect(dutyTargets({ ...duty, activation: [{ field: 'loai', op: 'EQ', value: 'nha o xa hoi' }] }, objects).map((t) => t.suffix)).toEqual(['A']);
  });

  it('opens one period per entity for a several-entity duty and keeps the single legacy period otherwise', () => {
    expect(dutyTargets({ ...duty, objectKind: null, entityCodes: ['CT', 'HB'] }, [])).toEqual([{ objectId: null, entityCode: 'CT', suffix: 'CT' }, { objectId: null, entityCode: 'HB', suffix: 'HB' }]);
    expect(dutyTargets({ ...duty, objectKind: null, entityCode: 'CT' }, [])).toEqual([{ objectId: null, entityCode: null, suffix: null }]);
  });

  it('fails a condition on a missing attribute except «không có»', () => {
    expect(meetsActivation([{ field: 'x', op: 'GT', value: '1' }], {})).toBe(false);
    expect(meetsActivation([{ field: 'x', op: 'NOT_HAS' }], {})).toBe(true);
    expect(meetsActivation([{ field: 'x', op: 'IN', value: 'A, B' }], { x: 'b' })).toBe(true);
    expect(meetsActivation([], {})).toBe(true);
  });

  it('labels a per-project period with its place', () => {
    expect(periodLabel('2026-M10 · DA-001')).toBe('Tháng 10/2026 · DA-001');
  });
});
