import { applyRules, type Rule } from '../estimate/rule-engine';
import { buildExplanation, elementFormula, Grid, storeyGroupLabel, storeyLabel, vn, type ExplainElement } from './explain-core';

const el = (stepId: number, over: Partial<ExplainElement>): ExplainElement => ({
  stepId, globalId: `g${stepId}`.padEnd(22, '0'), revitId: String(1000 + stepId), typeNo: 1, storeyNo: 1, storey: 'TẦNG 1', cls: 'IfcColumn', family: 'VTK_Cot_BT', type: 'C 300x400', name: '',
  materials: ['Bê tông'], thkMm: null, sectionArea: 0.12, outsideFrame: null, zmin: 0, zmax: 3, valid: true, volume: 0.36, top: 0.12, bottom: 0.12, side: 4.2,
  dx: 0.3, dy: 0.4, dz: 3, xmin: 0, xmax: 0.3, ymin: 0, ymax: 0.4, ...over,
});
const target = (code: string, unit = 'm3') => [{ no: 1, lineKey: code, section: 'Kết cấu', workCode: code, workName: code, unit, share: 1 }];
const rule = (code: string, over: Partial<Rule>): Rule => ({ code, name: code, group: null, kind: 'DO', priority: 100, exclusionGroup: null, conditions: [], measure: 'volume_m3', factor: 1, deduct: [], fromRules: [], inputKey: null, splitByStorey: false, targets: target(code), ...over });
const grid = new Grid([{ tag: '1', x0: 0, y0: -5, x1: 0, y1: 20 }, { tag: '2', x0: 5, y0: -5, x1: 5, y1: 20 }, { tag: 'A', x0: -5, y0: 0, x1: 20, y1: 0 }, { tag: 'B', x0: -5, y0: 6, x1: 20, y1: 6 }]);

function run(elements: ExplainElement[], rules: Rule[], layout?: Map<number, { axis?: number[]; ops?: never[] }>) {
  const applied = applyRules({ rules, elements, inputs: new Map() });
  return buildExplanation({ applied, rules, elements, inputs: new Map(), layout, grids: null, storeys: null });
}

describe('quantity explanation', () => {
  it('writes numbers the way the settlement sheet does', () => {
    expect([vn(2.35), vn(0.2), vn(5), vn(-0.0004), vn(1234.5678, 4)]).toEqual(['2,35', '0,2', '5', '0', '1234,5678']);
    expect(storeyLabel('TẦNG 2')).toBe('Tầng 2');
    expect(storeyLabel('TẦNG KT')).toBe('Tầng KT');
    expect(storeyGroupLabel(['TẦNG 2', 'TẦNG 3', 'TẦNG 4'])).toBe('Tầng 2-4: 3 tầng');
    expect(storeyGroupLabel(['TẦNG 2', 'TẦNG 4'])).toBe('Tầng 2, Tầng 4: 2 tầng');
  });

  it('explains a wall as axis length × thickness × height minus the part of each door inside it', () => {
    const wall = el(1, { cls: 'IfcWall', type: 'Tường 200', thkMm: 200, dx: 5, dy: 0.2, dz: 3, xmin: 0, xmax: 5, ymin: -0.1, ymax: 0.1, zmin: 0, zmax: 3, volume: 5 * 0.2 * 3 - 0.9 * 2.2 * 0.2 });
    const f = elementFormula(wall, 'volume_m3', wall.volume!, { axis: [0, 0, 5, 0, 5], ops: [{ k: 'door', t: 'Cửa:D1 900x2200:123', w: 0.9, h: 2.2, b: [1, -0.1, 0, 1.9, 0.1, 2.2] }] }, grid);
    expect(f.fromModel).toBe(false);
    expect(f.loc).toBe('Trục A (1–2)');
    expect(f.expr).toBe('5*0,2*3');
    expect(f.deduct).toEqual([{ label: 'Cửa đi D1 900x2200', expr: '0,9*2,2*0,2', value: -0.396 }]);
  });

  it('falls back to the model value when no dimension formula fits', () => {
    const odd = el(1, { cls: 'IfcSlab', type: 'Sàn', dx: 4, dy: 4, dz: 0.2, top: null, volume: 2.5 });
    const f = elementFormula(odd, 'volume_m3', 2.5, undefined, new Grid(null));
    expect(f).toMatchObject({ fromModel: true, expr: '2,5', loc: 'số theo mô hình' });
  });

  it('merges identical storeys and keeps Σ explanation equal to the work quantity', () => {
    const els = [1, 2, 3].flatMap((s) => [el(s * 10, { storey: `TẦNG ${s + 1}`, zmin: 3 * s }), el(s * 10 + 1, { storey: `TẦNG ${s + 1}`, zmin: 3 * s })]).concat([el(99, { storey: 'TẦNG 1', volume: 0.5 })]);
    const out = run(els, [rule('COT', { conditions: [{ field: 'cls', op: 'eq', value: 'IfcColumn' }] })]);
    const w = out.works[0]!;
    expect(w.rows.filter((r) => r.kind === 'STOREY').map((r) => r.text)).toEqual(['- Tầng 1:', '- Tầng 2-4: 3 tầng']);
    expect(w.rows.find((r) => r.text.includes('2*0,3*0,4*3*3'))?.value).toBeCloseTo(2.16, 6);
    expect(w.qtyExplained).toBeCloseTo(w.qtyModel, 6);
    expect(w.warn).toBe(false);
    expect(out.summary).toMatchObject({ nWorks: 1, nElements: 7, nWarn: 0 });
  });

  it('gives derived rules one line from their sources', () => {
    const out = run([el(1, {})], [rule('COT', {}), rule('VAN', { kind: 'SUY', measure: null, fromRules: ['COT'], factor: 10, targets: target('VAN', '100m2') })]);
    const van = out.works.find((w) => w.lineKey === 'VAN')!;
    expect(van.rows[0]!.text).toBe('Suy ra từ COT: 0,36*0,1 = 0,036');
    expect(van.qtyExplained).toBeCloseTo(0.036, 6);
  });
});
