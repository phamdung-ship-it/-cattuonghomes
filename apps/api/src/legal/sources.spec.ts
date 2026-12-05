import { describe, expect, it } from 'vitest';
import { cited, rank, terms, type Source } from './sources';

describe('legal sources', () => {
  it('searches phrases and content words, not stop words', () => {
    const t = terms('Tiền đặt cọc của hợp đồng mua bán nhà ở là bao nhiêu?');
    expect(t).toContain('đặt cọc');
    expect(t).toContain('hợp đồng');
    expect(t).not.toContain('của');
    expect(t).not.toContain('bao nhiêu');
  });

  it('ranks articles by the terms they hold, forgiving accents', () => {
    const rows = [{ heading: 'Đặt cọc', content: 'Tiền đặt cọc không quá 5%' }, { heading: 'Khác', content: 'hop dong mua ban' }, { heading: 'x', content: 'không liên quan' }];
    const r = rank(rows, ['đặt cọc', 'hợp đồng']);
    expect(r.map((x) => x.heading)).toEqual(['Đặt cọc', 'Khác']);
    expect(r[0].score).toBe(2);
  });

  it('keeps only the citations the answer uses, in order', () => {
    const s = [1, 2, 3].map((n) => ({ n, lawId: String(n) }) as Source);
    expect(cited('A [3], B [1] [3], C [9]', s).map((x) => x.n)).toEqual([3, 1]);
  });
});
