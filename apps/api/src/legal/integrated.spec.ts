import { describe, expect, it } from 'vitest';
import { deviations, obligationsIn, riskLines, sourceStatus } from './integrated';

describe('integrated contract review', () => {
  it('pairs a changed article and keeps added and missing lines apart', () => {
    const tpl = 'Điều 1. Giá trị {{gia_tri}} đồng\nĐiều 2. Phạt chậm 0,05%/ngày\nĐiều 3. Bảo hành 12 tháng';
    const draft = 'Điều 1. Giá trị 5.000.000 đồng\nĐiều 2. Phạt chậm 0,01%/ngày\nĐiều 4. Trọng tài nước ngoài';
    const f = deviations(tpl, draft);
    expect(f.map((x) => [x.clause, x.change])).toEqual([['Điều 2', 'MODIFIED'], ['Điều 3', 'MISSING'], ['Điều 4', 'ADDED']]);
    expect(f[0]).toMatchObject({ template: 'Điều 2. Phạt chậm 0,05%/ngày', draft: 'Điều 2. Phạt chậm 0,01%/ngày' });
  });

  it('reads the AI risk lines', () => {
    const r = riskLines('- Cao | Điều 7 | Phạt vượt 8% | [2] Luật Thương mại Điều 301 | Hạ xuống 8%\n- ghi chú tự do không theo khuôn');
    expect(r[0]).toMatchObject({ level: 'HIGH', clause: 'Điều 7', basis: '[2] Luật Thương mại Điều 301', suggestion: 'Hạ xuống 8%' });
    expect(r[1]).toMatchObject({ level: 'MEDIUM', draft: 'ghi chú tự do không theo khuôn' });
  });

  it('finds dated duties in the signed text', () => {
    const o = obligationsIn('Bên A thanh toán đợt 1 trước ngày 15/1/2027\nBảo hành đến 31/12/2028\nKhông có ngày ở đây: thanh toán');
    expect(o.map((x) => [x.kind, x.dueOn])).toEqual([['PAYMENT', '2027-01-15'], ['WARRANTY', '2028-12-31']]);
  });

  it('tells the sender where the review stands', () => {
    const base = { round: 1, aiAt: null, texts: [] };
    expect(sourceStatus({ ...base, status: 'OPEN' })).toBe('WAITING');
    expect(sourceStatus({ ...base, status: 'OPEN', texts: [{}] })).toBe('REVIEWING');
    expect(sourceStatus({ ...base, status: 'OPEN', round: 2 })).toBe('REREVIEW');
    expect(sourceStatus({ ...base, status: 'RETURNED' })).toBe('NEEDS_MORE');
  });
});
