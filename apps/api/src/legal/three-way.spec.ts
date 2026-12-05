import { describe, expect, it } from 'vitest';
import { clausesOf, similarity, threeWay } from './three-way';

const tpl = clausesOf('Điều 1. Giá trị hợp đồng\nGiá trị hợp đồng là năm tỷ đồng chưa gồm thuế\nĐiều 2. Phạt vi phạm\nPhạt tám phần trăm giá trị phần vi phạm\nĐiều 3. Bảo hành\nBảo hành mười hai tháng kể từ nghiệm thu');
const contract = clausesOf('Điều 1. Giá trị hợp đồng\nGiá trị hợp đồng là năm tỷ đồng chưa gồm thuế\nĐiều 2. Phạt vi phạm\nPhạt mười hai phần trăm giá trị toàn hợp đồng\nĐiều 4. Trọng tài\nTranh chấp giải quyết tại trọng tài nước ngoài');

describe('three-way comparison', () => {
  it('scores word overlap', () => {
    expect(similarity('Phạt vi phạm', 'phat vi pham')).toBe(1);
    expect(similarity('hợp đồng', '')).toBe(0);
  });

  it('pairs template and contract clauses and marks kept, edited, missing and extra', () => {
    const rows = threeWay(contract, tpl, [], { checklist: false, partner: false });
    expect(rows.map((r) => [r.label, r.verdict])).toEqual([
      ['Điều 1. Giá trị hợp đồng', 'OK'],
      ['Điều 2. Phạt vi phạm', 'DIFFERENT'],
      ['Điều 3. Bảo hành', 'MISSING'],
      ['Điều 4. Trọng tài', 'EXTRA'],
    ]);
  });

  it('puts checklist items in the middle and flags a contract lacking one', () => {
    const rule = [{ no: 'Mục 1', heading: 'Bảo hành', content: 'Bảo hành' }, { no: 'Mục 2', heading: 'Bất khả kháng', content: 'Bất khả kháng' }];
    const rows = threeWay(contract, [], rule, { checklist: true, partner: true });
    const missing = rows.find((r) => r.rule === 'Bất khả kháng');
    expect(missing).toMatchObject({ verdict: 'MISSING', level: 'MEDIUM', contract: null });
  });
});
