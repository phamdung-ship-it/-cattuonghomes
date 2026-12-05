import { describe, expect, it } from 'vitest';
import { plain, splitArticles, validityOn } from './laws';

describe('law library', () => {
  it('splits a pasted text into articles, keeping the preamble and the chapter lines', () => {
    const parts = splitArticles(['LUẬT NHÀ Ở', 'Căn cứ Hiến pháp;', '', 'Chương I', 'Điều 1. Phạm vi điều chỉnh', 'Luật này quy định…', 'Điều 2: Đối tượng áp dụng', '1. Tổ chức', '2. Cá nhân', 'Điều 10a. Điều mới'].join('\r\n'));
    expect(parts.map((p) => p.label)).toEqual(['Phần mở đầu', 'Điều 1', 'Điều 2', 'Điều 10a']);
    expect(parts[0].content).toBe('LUẬT NHÀ Ở\nCăn cứ Hiến pháp;\n\nChương I');
    expect(parts[1]).toMatchObject({ heading: 'Phạm vi điều chỉnh', content: 'Luật này quy định…' });
    expect(parts[2]).toMatchObject({ heading: 'Đối tượng áp dụng', content: '1. Tổ chức\n2. Cá nhân' });
  });

  it('drops an empty preamble and does not take «điều kiện» in a sentence for an article', () => {
    expect(splitArticles('Điều 1. A\nđủ điều kiện theo Điều 5 Luật này').map((p) => p.label)).toEqual(['Điều 1']);
  });

  it('reads validity on the chosen day, and a replacing document ends the old one', () => {
    const doc = { validFrom: '2025-08-01', validTo: null };
    expect(validityOn(doc, '2025-07-31')).toBe('NOT_YET');
    expect(validityOn(doc, '2025-08-01')).toBe('IN_FORCE');
    expect(validityOn(doc, '2026-01-01', '2026-01-01')).toBe('ENDED');
    expect(validityOn({ validFrom: '2020-01-01', validTo: '2025-08-01' }, '2025-08-01')).toBe('ENDED');
    expect(validityOn({ validFrom: null, validTo: null }, '2026-01-01')).toBe('UNKNOWN');
  });

  it('searches without diacritics', () => {
    expect(plain('Nhà ở xã hội Đại Hưng Phát')).toBe('nha o xa hoi dai hung phat');
  });
});

describe('repeated risks', () => {
  it('counts only points marked not met, most frequent first, with how many were in high-risk reviews', async () => {
    const { repeatedRisks } = await import('./knowledge');
    const r = repeatedRisks([
      { risk: 'HIGH', checklist: [{ item: 'Bảo lãnh', ok: false }, { item: 'Giá', ok: true }] },
      { risk: 'LOW', checklist: [{ item: 'Bảo lãnh', ok: false }, { item: 'Tiến độ', ok: false }, { item: 'Giá', ok: null }] },
      { risk: null, checklist: null },
    ]);
    expect(r).toEqual([{ item: 'Bảo lãnh', times: 2, high: 1 }, { item: 'Tiến độ', times: 1, high: 0 }]);
  });
});

describe('contract drafts', () => {
  it('lists the fields a template asks for once, in order, with their labels', async () => {
    const { fieldsOf } = await import('./drafts.controller');
    expect(fieldsOf('Số: {{so_hop_dong}}\nBên B: {{nha_thau}} ({{ma_so_thue}})\nKý lại {{ so_hop_dong }}, {{la_ma}}')).toEqual([
      { key: 'so_hop_dong', label: 'Số hợp đồng' }, { key: 'nha_thau', label: 'Nhà thầu / đối tác' }, { key: 'ma_so_thue', label: 'Mã số thuế đối tác' }, { key: 'la_ma', label: 'la ma' },
    ]);
  });
});
