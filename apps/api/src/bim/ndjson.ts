/**
 * The IFC reader's NDJSON (services/cad/read_ifc.py) checked and turned into rows, ported from the Khối's app
 * (bim/lib/nap-ndjson.ts). The file is untrusted: every line is checked, a line is at most 256 KB, the element
 * count must agree three ways, step ids are unique and NUL characters are dropped (Postgres refuses them).
 * Two passes keep memory small: the first builds storeys, types and counts, the second yields element batches.
 */
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';

export class LoadError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}

const MAX_LINE = 262_144;
const CLOSED = ['IfcDoor', 'IfcWindow', 'IfcFurnishingElement', 'IfcFlowTerminal', 'IfcFlowFitting', 'IfcDistributionControlElement', 'IfcFlowController'];

export interface Meta {
  schema: string; mvd?: string | null; exporter?: string | null; unit_scale_to_m?: number; length_unit?: string; tool?: string; threads?: number; n_elements: number;
  n_geom?: number; n_geom_fail?: number; n_geom_invalid?: number; sec_open?: number | null; sec_read?: number | null; sec_geom?: number | null;
  storeys?: { no: number; guid?: string | null; name: string; elev_m?: number | null }[];
}
type Raw = Record<string, unknown>;
type Geom = Record<string, number | boolean | null>;

export interface Plan {
  meta: Meta;
  storeys: { no: number; guid: string | null; name: string; elevation: number | null; elementCount: number }[];
  types: { no: number; ifcClass: string; family: string; typeName: string; closed: boolean; elementCount: number; hasVolumeCount: number; storeyCount: number }[];
  typeByKey: Map<string, number>;
  total: number;
}

const bad = (m: string) => new LoadError('BAD_RESULT', m);

async function* lines(path: string): AsyncGenerator<string> {
  const rl = createInterface({ input: createReadStream(path, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const l of rl) {
    if (l.length > MAX_LINE) throw bad('Kết quả đọc có dòng quá dài.');
    if (l.trim()) yield l;
  }
}

const parse = (l: string): Raw => {
  try { return JSON.parse(l.replace(/\\u0000/g, '')) as Raw; } catch { throw bad('Kết quả đọc có dòng không phải JSON.'); }
};

const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v !== '' ? v.replace(/\u0000/g, '').slice(0, max) : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const round = (v: number | null | undefined, d: number) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d);
const isClosed = (r: Raw) => (typeof r.closed === 'boolean' ? r.closed : CLOSED.includes(String(r.cls)));
const typeKey = (r: Raw) => [r.cls, r.family ?? '', r.type ?? ''].join('│');

function checkElement(r: Raw) {
  if (typeof r.guid !== 'string' || r.guid.length !== 22) return 'GlobalId';
  if (!Number.isInteger(r.step_id) || (r.step_id as number) < 1) return 'step_id';
  if (typeof r.cls !== 'string' || !/^Ifc[A-Za-z0-9]{1,56}$/.test(r.cls)) return 'cls';
  if (r.storey_no != null && (!Number.isInteger(r.storey_no) || (r.storey_no as number) < 0)) return 'storey_no';
  if (r.materials != null && (!Array.isArray(r.materials) || r.materials.length > 64)) return 'materials';
  if (r.psets != null && (typeof r.psets !== 'object' || Array.isArray(r.psets))) return 'psets';
  if (r.geom != null && typeof r.geom !== 'object') return 'geom';
  return null;
}

/** Pass 1: checks the whole file and builds storeys, types and counts. */
export async function plan(path: string): Promise<Plan> {
  let meta: Meta | null = null;
  let end: number | null = null;
  let n = 0;
  const steps = new Set<number>();
  const types = new Map<string, Plan['types'][number] & { storeySet: Set<number> }>();
  const perStorey = new Map<number, number>();
  for await (const l of lines(path)) {
    const r = parse(l);
    if (meta === null) {
      const m = r.meta as Meta | undefined;
      if (!m || typeof m.schema !== 'string' || !Number.isInteger(m.n_elements)) throw bad('Kết quả đọc thiếu dòng mô tả hợp lệ.');
      meta = m;
      continue;
    }
    if (r.end !== undefined) {
      const e = r.end as { n?: unknown };
      if (!Number.isInteger(e?.n)) throw bad('Dòng kết thúc không hợp lệ.');
      end = e.n as number;
      continue;
    }
    if (end !== null) throw bad('Có dữ liệu sau dòng kết thúc.');
    const wrong = checkElement(r);
    if (wrong) throw bad(`Kết quả đọc có dòng cấu kiện sai cấu trúc (${wrong}).`);
    const id = r.step_id as number;
    if (steps.has(id)) throw bad('Kết quả đọc có mã STEP trùng.');
    steps.add(id);
    n++;
    const closed = isClosed(r);
    const key = typeKey(r);
    let t = types.get(key);
    if (!t) types.set(key, (t = { no: types.size, ifcClass: String(r.cls), family: str(r.family, 200) ?? '', typeName: str(r.type, 200) ?? '', closed, elementCount: 0, hasVolumeCount: 0, storeyCount: 0, storeySet: new Set() }));
    t.elementCount++;
    if (!closed && num((r.geom as Geom | null)?.volume_m3) != null) t.hasVolumeCount++;
    if (typeof r.storey_no === 'number') { perStorey.set(r.storey_no, (perStorey.get(r.storey_no) ?? 0) + 1); t.storeySet.add(r.storey_no); }
  }
  if (meta === null) throw bad('Kết quả đọc rỗng.');
  if (end === null) throw bad('Kết quả đọc bị cụt (thiếu dòng kết thúc).');
  if (end !== n || meta.n_elements !== n) throw bad(`Số cấu kiện không khớp (mô tả ${meta.n_elements}, dòng kết thúc ${end}, đếm được ${n}).`);
  const storeys = (meta.storeys ?? []).map((s) => ({ no: s.no, guid: str(s.guid, 40), name: (s.name ?? '').slice(0, 100), elevation: num(s.elev_m), elementCount: perStorey.get(s.no) ?? 0 }));
  const known = new Set(storeys.map((s) => s.no));
  for (const k of perStorey.keys()) if (!known.has(k)) throw bad('Cấu kiện trỏ tới tầng không có trong danh sách tầng.');
  return {
    meta, storeys, total: n,
    types: [...types.values()].map(({ storeySet, ...t }) => ({ ...t, storeyCount: storeySet.size })),
    typeByKey: new Map([...types].map(([k, v]) => [k, v.no])),
  };
}

function clean<T>(x: T): T {
  if (typeof x === 'string') return x.replace(/\u0000/g, '') as T;
  if (Array.isArray(x)) return x.map(clean) as T;
  if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x as Raw).map(([k, v]) => [k.replace(/\u0000/g, ''), clean(v)])) as T;
  return x;
}

export interface ElementRow {
  readId: string; stepId: number; globalId: string; typeNo: number; storeyNo: number | null; name: string | null; revitId: string | null; parentStepId: number | null;
  nParts: number; hasRep: boolean; materials: { name: string | null; thk_mm?: number }[]; mainMaterial: string | null; mainThicknessMm: number | null;
  nOpenings: number; openingsArea: number | null; psets: Raw; qto: Raw | null;
  volume: number | null; surfaceArea: number | null; topArea: number | null; bottomArea: number | null; sideArea: number | null; faceArea: number | null; length: number | null;
  dx: number | null; dy: number | null; dz: number | null; zmin: number | null; zmax: number | null; xmin: number | null; xmax: number | null; ymin: number | null; ymax: number | null;
  geomValid: boolean; outsideFrame: boolean | null; qtySource: 'MODEL' | 'GEOM' | 'COUNT' | 'NONE'; closed: boolean; geomError: string | null;
}

/**
 * One element row. Closed blocks and invalid geometry (volume larger than the bounding box) keep only the count and
 * the box; the quantity source follows BR-249 (c): Base Quantities, else geometry, else a count.
 */
export function toRow(readId: string, r: Raw, p: Plan): ElementRow {
  const closed = isClosed(r);
  const g = (r.geom as Geom | null) ?? null;
  const valid = g ? g.valid !== false : true;
  const qto = r.qto && typeof r.qto === 'object' ? (r.qto as Raw) : null;
  const drop = closed || !valid;
  const source = (qto || r.src === 'qto') && !closed ? 'MODEL' : closed || !valid ? 'COUNT' : g ? 'GEOM' : 'NONE';
  const materials = (Array.isArray(r.materials) ? (r.materials as Raw[]) : []).map((m) => ({ name: str(m?.name, 200), ...(num(m?.thk_mm) != null ? { thk_mm: num(m.thk_mm)! } : {}) }));
  const thk = round(num(r.main_thickness_mm), 3);
  const volume = drop ? null : round(num(g?.volume_m3), 6);
  return clean({
    readId, stepId: r.step_id as number, globalId: r.guid as string, typeNo: p.typeByKey.get(typeKey(r))!, storeyNo: typeof r.storey_no === 'number' ? r.storey_no : null,
    name: str(r.name, 500), revitId: str(r.eid, 30), parentStepId: num(r.parent_step_id), nParts: num(r.n_parts) ?? 0, hasRep: typeof r.has_rep === 'boolean' ? r.has_rep : !!g,
    materials, mainMaterial: str(r.main_material, 200), mainThicknessMm: thk,
    nOpenings: num(r.n_openings) ?? 0, openingsArea: round(num(r.openings_area_m2), 4), psets: (r.psets as Raw | undefined) ?? {}, qto,
    volume, surfaceArea: drop ? null : round(num(g?.area_m2), 6), topArea: drop ? null : round(num(g?.top_area_m2), 6),
    bottomArea: drop ? null : round(num(g?.bottom_area_m2), 6), sideArea: drop ? null : round(num(g?.side_area_m2), 6),
    faceArea: volume != null && thk != null && thk > 0 ? round(volume / (thk / 1000), 6) : null,
    length: drop ? null : round(num(g?.len_xy_m), 6),
    dx: round(num(g?.dx), 4), dy: round(num(g?.dy), 4), dz: round(num(g?.dz), 4), zmin: round(num(g?.zmin), 4), zmax: round(num(g?.zmax), 4),
    xmin: round(num(g?.xmin), 4), xmax: round(num(g?.xmax), 4), ymin: round(num(g?.ymin), 4), ymax: round(num(g?.ymax), 4),
    geomValid: valid, outsideFrame: typeof r.outside_frame === 'boolean' ? r.outside_frame : null, qtySource: source, closed, geomError: str(r.geom_error, 200),
  });
}

/** Pass 2: element rows in batches. */
export async function* batches(path: string, readId: string, p: Plan, size = 2000): AsyncGenerator<ElementRow[]> {
  let out: ElementRow[] = [];
  let first = true;
  for await (const l of lines(path)) {
    if (first) { first = false; continue; }
    const r = parse(l);
    if (r.end !== undefined) break;
    out.push(toRow(readId, r, p));
    if (out.length >= size) { yield out; out = []; }
  }
  if (out.length) yield out;
}
