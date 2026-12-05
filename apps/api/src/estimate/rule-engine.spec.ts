import { compare } from './compare';
import { applyRules, type Element, type Rule } from './rule-engine';

const el = (stepId: number, over: Partial<Element>): Element => ({
  stepId, globalId: `g${stepId}`, typeNo: 1, storeyNo: 1, storey: 'TẦNG 1', cls: 'IfcColumn', family: 'VTK_Cot_BT', type: 'C 300x400', name: '', materials: ['Bê tông'],
  thkMm: null, sectionArea: 0.12, outsideFrame: null, zmin: 0, zmax: 3, valid: true, volume: 0.36, top: 0.12, bottom: 0.12, side: 4.2, dx: 0.3, dy: 0.4, dz: 3,
  xmin: 0, xmax: 0.3, ymin: 0, ymax: 0.4, ...over,
});
const rule = (code: string, over: Partial<Rule>): Rule => ({ code, name: code, group: null, kind: 'DO', priority: 100, exclusionGroup: null, conditions: [], measure: 'volume_m3', factor: 1, deduct: [], fromRules: [], inputKey: null, splitByStorey: false, targets: [], ...over });

describe('mapping rule engine', () => {
  it('measures, derives and converts units into work lines, and marks each element', () => {
    const out = applyRules({
      elements: [el(1, {}), el(2, { storey: 'TẦNG 2' }), el(3, { cls: 'IfcWall', volume: 1 }), el(4, { volume: null, valid: false })],
      inputs: new Map([['san_lo', 0.06]]),
      rules: [
        rule('COT', { conditions: [{ field: 'cls', op: 'in', value: ['IfcColumn'] }, { field: 'family', op: 'regex', value: '^VTK_Cot' }], deduct: [{ input: 'san_lo', per_unit: 1 }], targets: [{ no: 1, lineKey: 'AF.12', section: 'Kết cấu', workCode: 'AF.12', workName: 'Bê tông cột', unit: 'm3', share: 1 }] }),
        rule('VAN', { kind: 'SUY', fromRules: ['COT'], factor: 10, measure: null, targets: [{ no: 1, lineKey: 'AF.86', section: 'Kết cấu', workCode: 'AF.86', workName: 'Ván khuôn cột', unit: '100m2', share: 1 }] }),
      ],
    });
    expect(out.counts).toEqual({ MATCHED: 2, WAITING: 1, CONFLICT: 0, EXCLUDED: 0, NO_NUMBER: 1 });
    expect(out.lines.map((l) => [l.workCode, Number(l.qty.toFixed(4))])).toEqual([['AF.12', 0.66], ['AF.86', 0.066]]);
  });

  it('keeps one rule per exclusion group and calls a tie a conflict', () => {
    const r = (code: string, priority: number) => rule(code, { exclusionGroup: 'G', priority, conditions: [{ field: 'cls', op: 'eq', value: 'IfcColumn' }] });
    expect(applyRules({ elements: [el(1, {})], inputs: new Map(), rules: [r('A', 1), r('B', 2)] }).rules.get('A')!.n).toBe(1);
    expect(applyRules({ elements: [el(1, {})], inputs: new Map(), rules: [r('A', 1), r('B', 1)] }).counts.CONFLICT).toBe(1);
  });

  it('splits a difference into quantity and price', () => {
    const base = [{ code: 'AF.1', name: 'Bê tông', unit: 'm3', quantity: 10, unitPrice: 100, amount: 1000 }];
    const other = [{ code: 'AF.1', name: 'Bê tông', unit: 'm3', quantity: 12, unitPrice: 110, amount: 1320 }, { code: '', name: 'Thép', unit: 't', quantity: 1, unitPrice: 50, amount: 50 }];
    const c = compare(base, [other]);
    expect(c.rows[0]!.others[0]).toMatchObject({ dAmount: 320, fromQuantity: 200, fromPrice: 120 });
    expect(c.totals[0]).toMatchObject({ dAmount: 370 });
  });
});
