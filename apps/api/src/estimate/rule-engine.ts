/**
 * Mapping rules that turn BIM elements into work items, ported from the Khối's app (dutoanct/lib/ap-quy-tac.ts). Pure.
 *   - DO (measured): elements meeting every condition, their quantity summed × factor, minus deductions (input × per unit);
 *   - SUY (derived): Σ of the source rules × factor;  NHAP (input): an input × factor;
 *   - a line's quantity = Σ (rule quantity × share × unit conversion for «100 m²»…); rules with the same line key add up.
 * Exclusion groups keep one rule per element (smallest priority; a tie is a conflict); every element ends matched, waiting,
 * in conflict, excluded or without a number. AI never touches the figures (BR-089).
 */
export interface Condition { field: string; op: string; value: unknown }
export interface Target { no: number; lineKey: string; section: string | null; workCode: string | null; workName: string; unit: string; share: number }
export interface Rule {
  code: string; name: string; group: string | null; kind: 'DO' | 'SUY' | 'NHAP'; priority: number; exclusionGroup: string | null;
  conditions: Condition[]; measure: string | null; factor: number; deduct: { input: string; per_unit: number }[]; fromRules: string[]; inputKey: string | null;
  splitByStorey: boolean; targets: Target[];
}
/** One element of a read, in m, m² and m³. */
export interface Element {
  stepId: number; globalId: string; typeNo: number; storeyNo: number | null; storey: string | null;
  cls: string; family: string; type: string; name: string; materials: string[]; thkMm: number | null; sectionArea: number | null;
  outsideFrame: boolean | null; zmin: number | null; zmax: number | null; valid: boolean;
  volume: number | null; top: number | null; bottom: number | null; side: number | null; dx: number | null; dy: number | null; dz: number | null;
  xmin: number | null; xmax: number | null; ymin: number | null; ymax: number | null;
}

export const MEASURES = ['count', 'volume_m3', 'top_area_m2', 'bottom_area_m2', 'side_area_m2', 'side_bottom_area_m2', 'volume_over_thk_m2', 'nominal_area_m2',
  'bbox_len_x_height_m2', 'length_m', 'steel_weight_t', 'perimeter_bbox_m', 'door_frame_len_m'] as const;
export type Measure = (typeof MEASURES)[number];
export const MEASURE_LABEL: Record<Measure, string> = {
  count: 'Số lượng', volume_m3: 'Thể tích', top_area_m2: 'Diện tích mặt trên', bottom_area_m2: 'Diện tích mặt dưới', side_area_m2: 'Diện tích mặt đứng',
  side_bottom_area_m2: 'Diện tích mặt đứng và mặt dưới', volume_over_thk_m2: 'Diện tích lớp (thể tích ÷ bề dày)', nominal_area_m2: 'Diện tích theo kích thước trong tên (rộng × cao)',
  bbox_len_x_height_m2: 'Diện tích dài × cao hộp bao', length_m: 'Chiều dài', steel_weight_t: 'Khối lượng thép (thể tích × 7,85)',
  perimeter_bbox_m: 'Chu vi hộp bao (2 × (dài + rộng))', door_frame_len_m: 'Chiều dài khuôn cửa (2 × cao + rộng, theo tên kiểu)',
};
export const FIELDS = ['cls', 'family', 'type', 'name', 'storey', 'material', 'thk_mm', 'section_area_m2', 'outside_frame', 'zmin', 'zmax', 'valid'] as const;
export const OPS = ['in', 'not_in', 'eq', 'ne', 'regex', 'not_regex', 'lt', 'le', 'gt', 'ge'] as const;

const DIM = /(\d{2,4})\s*[xX]\s*(\d{2,4})/;
const FRAME_MARGIN_M = 0.5;
const STEEL_T_PER_M3 = 7.85;

/** «Cột 300x400» → 0,12 m². */
export const sectionArea = (type: string, family: string) => { const m = DIM.exec(type) ?? DIM.exec(family); return m ? (Number(m[1]) * Number(m[2])) / 1e6 : null; };

/** Elements whose «outside the frame» flag is empty get it from the columns' bounding box widened by 0,5 m. */
export function fillOutsideFrame(els: Element[]) {
  const cols = els.filter((e) => e.cls === 'IfcColumn' && e.xmin != null && e.xmax != null && e.ymin != null && e.ymax != null);
  if (!cols.length) return 0;
  const box = [Math.min(...cols.map((e) => e.xmin!)) - FRAME_MARGIN_M, Math.max(...cols.map((e) => e.xmax!)) + FRAME_MARGIN_M, Math.min(...cols.map((e) => e.ymin!)) - FRAME_MARGIN_M, Math.max(...cols.map((e) => e.ymax!)) + FRAME_MARGIN_M];
  let n = 0;
  for (const e of els) {
    if (e.outsideFrame != null || e.xmin == null || e.xmax == null || e.ymin == null || e.ymax == null) continue;
    const cx = (e.xmin + e.xmax) / 2;
    const cy = (e.ymin + e.ymax) / 2;
    e.outsideFrame = !(box[0]! <= cx && cx <= box[1]! && box[2]! <= cy && cy <= box[3]!);
    n++;
  }
  return n;
}

/** The quantity of one element; null = no number (invalid or missing geometry). */
export function measureOf(e: Element, m: string): number | null {
  switch (m) {
    case 'count': return 1;
    case 'volume_m3': return e.valid ? e.volume : null;
    case 'top_area_m2': return e.top;
    case 'bottom_area_m2': return e.bottom;
    case 'side_area_m2': return e.side;
    case 'side_bottom_area_m2': return e.side == null || e.bottom == null ? null : e.side + e.bottom;
    case 'volume_over_thk_m2': return e.thkMm != null && e.thkMm > 0 && e.valid && e.volume != null ? e.volume / (e.thkMm / 1000) : null;
    case 'nominal_area_m2': {
      if (e.dx == null) return null;
      const d = DIM.exec(e.type);
      if (d) return (Number(d[1]) * Number(d[2])) / 1e6;
      return e.dy == null || e.dz == null ? null : Math.max(e.dx, e.dy) * e.dz;
    }
    case 'bbox_len_x_height_m2': return e.dx == null || e.dy == null || e.dz == null ? null : Math.max(e.dx, e.dy) * e.dz;
    case 'length_m': return e.dx == null || e.dy == null ? null : Math.max(e.dx, e.dy);
    case 'steel_weight_t': return e.valid && e.volume != null ? e.volume * STEEL_T_PER_M3 : null;
    case 'perimeter_bbox_m': return e.dx == null || e.dy == null ? null : 2 * (e.dx + e.dy);
    case 'door_frame_len_m': {
      if (e.dx == null) return null;
      const d = DIM.exec(e.type);
      return d ? (2 * Number(d[2]) + Number(d[1])) / 1000 : null;
    }
    default: throw new Error(`Đại lượng không biết: ${m}`);
  }
}

const reCache = new Map<string, RegExp>();
/** A rule's pattern; nested repeats are refused so a pattern cannot run for ever. */
export function pattern(p: string): RegExp {
  let r = reCache.get(p);
  if (!r) {
    if (p.length > 200) throw new Error('Mẫu khớp quá dài (tối đa 200 ký tự).');
    if (/\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)[+*{]/.test(p)) throw new Error('Mẫu khớp có nhóm lặp lồng — không dùng được.');
    r = new RegExp(p);
    reCache.set(p, r);
  }
  return r;
}

function field(e: Element, f: string): string | number | boolean | string[] | null {
  switch (f) {
    case 'cls': return e.cls;
    case 'family': return e.family;
    case 'type': return e.type;
    case 'name': return e.name;
    case 'storey': return e.storey;
    case 'material': return e.materials;
    case 'thk_mm': return e.thkMm;
    case 'section_area_m2': return e.sectionArea;
    case 'outside_frame': return e.outsideFrame;
    case 'zmin': return e.zmin;
    case 'zmax': return e.zmax;
    case 'valid': return e.valid;
    default: throw new Error(`Trường điều kiện không biết: ${f}`);
  }
}

export function matches(e: Element, c: Condition): boolean {
  const v = field(e, c.field);
  const val = c.value;
  switch (c.op) {
    case 'in': return Array.isArray(v) ? v.some((x) => (val as string[]).includes(x)) : (val as unknown[]).includes(v);
    case 'not_in': return Array.isArray(v) ? !v.some((x) => (val as string[]).includes(x)) : !(val as unknown[]).includes(v);
    case 'eq': return v === val;
    case 'ne': return v !== val;
    case 'regex':
    case 'not_regex': {
      const re = pattern(String(val));
      const hit = (Array.isArray(v) ? v : [v]).some((s) => typeof s === 'string' && re.test(s));
      return c.op === 'regex' ? hit : !hit;
    }
    default: break;
  }
  if (typeof v !== 'number') return false;
  const n = val as number;
  switch (c.op) {
    case 'lt': return v < n;
    case 'le': return v <= n + 1e-9;
    case 'gt': return v > n;
    case 'ge': return v >= n - 1e-9;
    default: throw new Error(`Phép so sánh không biết: ${c.op}`);
  }
}

/** «100m2» → 0,01, «10m» → 0,1. */
export function unitFactor(unit: string | null | undefined) {
  const u = (unit ?? '').trim().toLowerCase().replace(/\s+/g, '');
  if (u.startsWith('100')) return 0.01;
  if (u.startsWith('10m')) return 0.1;
  return 1;
}

export type ElementState = 'MATCHED' | 'WAITING' | 'CONFLICT' | 'EXCLUDED' | 'NO_NUMBER';
export interface Exclusion { typeNo: number; storeyNo: number | null; reason: string }
export interface RuleResult { code: string; kind: string; n: number; skipped: number; raw: number; qty: number; byStorey: Map<string, { raw: number; n: number }> | null }
export interface OutLine { key: string; section: string | null; lineKey: string; storey: string | null; group: string | null; workCode: string | null; workName: string; unit: string; qty: number; ruleCodes: string[]; parts: { ruleCode: string; targetNo: number; qty: number }[]; order: number }

export function applyRules(input: { rules: Rule[]; elements: Element[]; inputs: Map<string, number>; exclusions?: Exclusion[] }) {
  const warnings: string[] = [];
  fillOutsideFrame(input.elements);
  const measured = input.rules.filter((r) => r.kind === 'DO');
  const raw = new Map(measured.map((r) => [r.code, 0]));
  const hit = new Map(measured.map((r) => [r.code, 0]));
  const skip = new Map(measured.map((r) => [r.code, 0]));
  const storeys = new Map<string, Map<string, { raw: number; n: number }>>();
  const state = new Map<number, ElementState>();
  // Per element, the rules it was counted under and its raw value: the quantity explanation lists them one by one.
  const hits = new Map<number, { code: string; value: number }[]>();
  const exclusions = input.exclusions ?? [];
  for (const e of input.elements) {
    if (exclusions.some((x) => x.typeNo === e.typeNo && (x.storeyNo == null || x.storeyNo === (e.storeyNo ?? -1)))) { state.set(e.stepId, 'EXCLUDED'); continue; }
    const candidates: { r: Rule; v: number }[] = [];
    let noNumber = false;
    for (const r of measured) {
      if (!r.conditions.every((c) => matches(e, c))) continue;
      const v = measureOf(e, r.measure!);
      if (v === null || !Number.isFinite(v)) { skip.set(r.code, skip.get(r.code)! + 1); noNumber = true; continue; }
      candidates.push({ r, v });
    }
    const kept = candidates.filter((u) => !u.r.exclusionGroup);
    let conflict = false;
    const groups = new Map<string, typeof candidates>();
    for (const u of candidates) if (u.r.exclusionGroup) groups.set(u.r.exclusionGroup, [...(groups.get(u.r.exclusionGroup) ?? []), u]);
    for (const L of groups.values()) {
      const min = Math.min(...L.map((u) => u.r.priority));
      const best = L.filter((u) => u.r.priority === min);
      if (best.length > 1) { conflict = true; continue; }
      kept.push(best[0]!);
    }
    if (kept.length) {
      for (const u of kept) {
        raw.set(u.r.code, raw.get(u.r.code)! + u.v);
        hit.set(u.r.code, hit.get(u.r.code)! + 1);
        if (u.r.splitByStorey) {
          const m = storeys.get(u.r.code) ?? new Map<string, { raw: number; n: number }>();
          const x = m.get(e.storey ?? '') ?? { raw: 0, n: 0 };
          x.raw += u.v; x.n += 1;
          storeys.set(u.r.code, m.set(e.storey ?? '', x));
        }
      }
      hits.set(e.stepId, kept.map((u) => ({ code: u.r.code, value: u.v })));
      state.set(e.stepId, 'MATCHED');
    } else state.set(e.stepId, conflict ? 'CONFLICT' : noNumber ? 'NO_NUMBER' : 'WAITING');
  }
  const byCode = new Map(input.rules.map((r) => [r.code, r]));
  const results = new Map<string, RuleResult>();
  const busy = new Set<string>();
  const resolve = (code: string): RuleResult => {
    const done = results.get(code);
    if (done) return done;
    const r = byCode.get(code);
    if (!r) throw new Error(`Quy tắc nguồn "${code}" không có trong bộ`);
    if (busy.has(code)) throw new Error(`Quy tắc "${code}" suy ra vòng tròn`);
    busy.add(code);
    let out: RuleResult;
    if (r.kind === 'DO') {
      let q = raw.get(code)! * r.factor;
      for (const d of r.deduct) {
        const v = input.inputs.get(d.input);
        if (v === undefined) warnings.push(`Quy tắc ${code}: thiếu đầu vào "${d.input}" để trừ — coi như 0.`);
        q -= (v ?? 0) * d.per_unit;
      }
      const s = storeys.get(code);
      out = { code, kind: 'DO', n: hit.get(code)!, skipped: skip.get(code)!, raw: raw.get(code)!, qty: q, byStorey: s ? new Map([...s].map(([k, v]) => [k, { raw: v.raw * r.factor, n: v.n }])) : null };
    } else if (r.kind === 'SUY') {
      const src = r.fromRules.map(resolve);
      out = { code, kind: 'SUY', n: src.reduce((a, x) => a + x.n, 0), skipped: 0, raw: 0, qty: src.reduce((a, x) => a + x.qty, 0) * r.factor, byStorey: null };
    } else {
      const v = input.inputs.get(r.inputKey!);
      if (v === undefined) warnings.push(`Quy tắc ${code}: thiếu đầu vào "${r.inputKey}" — coi như 0.`);
      out = { code, kind: 'NHAP', n: 0, skipped: 0, raw: 0, qty: (v ?? 0) * r.factor, byStorey: null };
    }
    busy.delete(code);
    results.set(code, out);
    return out;
  };
  for (const r of input.rules) resolve(r.code);
  const lines = new Map<string, OutLine>();
  let order = 0;
  for (const r of input.rules) {
    const res = results.get(r.code)!;
    for (const t of r.targets) {
      const conv = unitFactor(t.unit);
      const parts = r.splitByStorey && res.byStorey ? [...res.byStorey].map(([k, v]) => ({ storey: k || null, q: v.raw })) : [{ storey: null, q: res.qty }];
      for (const p of parts) {
        const key = `${t.section ?? ''}\u0000${t.lineKey}\u0000${p.storey ?? ''}`;
        let l = lines.get(key);
        if (!l) lines.set(key, (l = { key, section: t.section, lineKey: t.lineKey, storey: p.storey, group: r.group, workCode: t.workCode, workName: t.workName, unit: t.unit, qty: 0, ruleCodes: [], parts: [], order: order++ }));
        else if (l.unit !== t.unit) warnings.push(`Dòng ${t.lineKey}: quy tắc ${r.code} dùng đơn vị "${t.unit}" khác "${l.unit}" của quy tắc đầu — giữ đơn vị đầu.`);
        const q = p.q * t.share * conv;
        l.qty += q;
        if (!l.ruleCodes.includes(r.code)) l.ruleCodes.push(r.code);
        l.parts.push({ ruleCode: r.code, targetNo: t.no, qty: q });
      }
    }
  }
  const counts: Record<ElementState, number> = { MATCHED: 0, WAITING: 0, CONFLICT: 0, EXCLUDED: 0, NO_NUMBER: 0 };
  for (const s of state.values()) counts[s]++;
  return { rules: results, state, hits, counts, warnings, lines: [...lines.values()].sort((a, b) => a.lineKey.localeCompare(b.lineKey) || (a.section ?? '').localeCompare(b.section ?? '') || (a.storey ?? '').localeCompare(b.storey ?? '')) };
}
