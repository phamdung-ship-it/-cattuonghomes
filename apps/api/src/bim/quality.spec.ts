import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { quantityRows } from './bim.controller';
import { batches, plan } from './ndjson';
import { evaluate, summarise, type QElement } from './quality';

const el = (o: Partial<QElement>): QElement => ({
  stepId: 1, globalId: 'A'.repeat(22), typeNo: 0, storeyNo: 0, name: null, revitId: '1', nParts: 0, hasRep: true, materials: [{ name: 'BT' }], mainMaterial: 'BT',
  volume: 1, surfaceArea: 6, topArea: 1, faceArea: null, bottomArea: 1, sideArea: 4, length: 1, dz: 1, geomValid: true, outsideFrame: false, qtySource: 'GEOM', closed: false, geomError: null, ...o,
});
const RULES = [
  { code: 'CL-03', sortOrder: 3, name: 'Base Quantities', operator: 'GE', threshold: 90, severity: 'CAO', info: false, recommendation: 'Xuất kèm Base Quantities.' },
  { code: 'CL-09', sortOrder: 9, name: 'GlobalId', operator: 'EQ0', threshold: null, severity: 'CAO', info: false, recommendation: '' },
  { code: 'CL-11', sortOrder: 11, name: 'Khối kín', operator: 'ALWAYS', threshold: null, severity: '', info: true, recommendation: '' },
];

describe('bim summary and quality', () => {
  it('sums per type × storey × material and leaves a column empty when nothing has a number', () => {
    const rows = summarise([el({ stepId: 1 }), el({ stepId: 2, volume: 2 }), el({ stepId: 3, typeNo: 1, closed: true, qtySource: 'COUNT', volume: null, topArea: null, bottomArea: null, sideArea: null, surfaceArea: null, length: null })]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ rowNo: 1, elements: 2, volume: 3, nGeom: 2 });
    expect(rows[1]).toMatchObject({ elements: 1, volume: null, nCount: 1 });
    const q = quantityRows(rows.map((r) => ({ ...r, ifcClass: r.typeNo ? 'IfcDoor' : 'IfcSlab', family: '', typeName: '', storey: 'T1' })), 'storey', {});
    expect(q.rows).toHaveLength(1);
    expect(q.totals).toMatchObject({ elements: 3, volume: 3 });
  });

  it('marks duplicate GlobalIds and models without Base Quantities, and records closed blocks as information', () => {
    const els = [el({ stepId: 1 }), el({ stepId: 2 }), el({ stepId: 3, globalId: 'B'.repeat(22), qtySource: 'MODEL' })];
    const items = evaluate({ read: { ifcSchema: 'IFC2X3', mvd: '', lengthUnit: 'mm', nElements: 3, nClosed: 0 }, disciplines: ['KET_CAU'], rules: RULES, elements: els, types: [{ no: 0, ifcClass: 'IfcSlab', family: '', typeName: '' }], storeys: [{ no: 0, name: 'T1', elevation: 0, elementCount: 3 }] });
    const by = Object.fromEntries(items.map((i) => [i.code, i]));
    expect(by['CL-03']).toMatchObject({ result: 'FAIL', numerator: 1, denominator: 3, severity: 'CAO', recommendation: 'Xuất kèm Base Quantities.' });
    expect(by['CL-09']).toMatchObject({ result: 'FAIL', numerator: 2, exampleTotal: 2 });
    expect(by['CL-11']).toMatchObject({ result: 'PASS', info: true, numerator: 0 });
  });

  it('rejects a reader result whose counts disagree, and drops volumes of closed blocks', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'nd-'));
    const f = join(dir, 'r.ndjson');
    const meta = { meta: { schema: 'IFC2X3', n_elements: 2, storeys: [{ no: 0, name: 'T1', elev_m: 0 }] } };
    const wall = { guid: 'A'.repeat(22), step_id: 5, cls: 'IfcWall', storey_no: 0, main_thickness_mm: 200, geom: { volume_m3: 2, valid: true } };
    const door = { guid: 'B'.repeat(22), step_id: 6, cls: 'IfcDoor', storey_no: 0, geom: { volume_m3: 0.1, valid: true } };
    try {
      writeFileSync(f, [meta, wall, door, { end: { n: 2 } }].map((x) => JSON.stringify(x)).join('\n'));
      const p = await plan(f);
      expect(p.types.map((t) => [t.ifcClass, t.closed])).toEqual([['IfcWall', false], ['IfcDoor', true]]);
      const rows = (await batches(f, 'r', p).next()).value!;
      expect(rows[0]).toMatchObject({ volume: 2, faceArea: 10, qtySource: 'GEOM' });
      expect(rows[1]).toMatchObject({ volume: null, qtySource: 'COUNT', closed: true });
      writeFileSync(f, [meta, wall, { end: { n: 1 } }].map((x) => JSON.stringify(x)).join('\n'));
      await expect(plan(f)).rejects.toThrow('Số cấu kiện không khớp');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
