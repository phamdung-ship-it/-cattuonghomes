/**
 * The quantity explanation of each work line (D4 «Diễn giải»), ported from the Khối's app (diengiai/lib/dien-giai.ts). Pure.
 * It mirrors the settlement sheet DGKLHT: work line → "- Tầng 1:" → "Trục 1 (A–C): 2,89*0,3*5,55 = 4,8119" → "Trừ cửa, lỗ mở:" →
 * typical storeys merged as "- Tầng 2-9: 8 tầng". An element is explained by a rounded-dimension formula only when the formula
 * matches the model value within the element tolerance (default 0,5%, the same as the warning threshold, so Σ explanation can only
 * drift from the work quantity by rounding); otherwise a «số theo mô hình» line carries the model value. Derived and input rules get
 * one line per part. Every figure comes from code, never AI (BR-089).
 */
import { unitFactor, type Element, type OutLine, type Rule, type RuleResult } from '../estimate/rule-engine';

export interface Opening { k: 'door' | 'win' | 'hole'; g?: string; w?: number | null; h?: number | null; t?: string | null; fg?: string | null; b?: number[] | null }
/** From the reader's layout file: wall axis [x0, y0, x1, y1, length] (m), openings with their world box [xmin, ymin, zmin, xmax, ymax, zmax]. */
export interface ElementLayout { axis?: number[] | null; ops?: Opening[] | null }
export interface GridAxis { tag: string; x0: number; y0: number; x1: number; y1: number }
export interface ExplainElement extends Element { revitId: string | null; openingsArea?: number | null }

export type RowKind = 'STOREY' | 'GROUP' | 'LINE' | 'DEDUCT_HEAD' | 'DEDUCT' | 'NOTE';
export interface Row { kind: RowKind; text: string; value: number | null; n: number; globalIds: string[]; revitIds: string[]; fromModel: boolean }
export interface Work {
  workNo: number; key: string; section: string | null; lineKey: string; storey: string | null; group: string | null; workCode: string | null; workName: string; unit: string;
  ruleCodes: string[]; qtyModel: number; qtyExplained: number; diff: number; diffPct: number | null; warn: boolean; nElements: number; nModelRows: number; rows: Row[];
}
export interface Summary {
  nWorks: number; nRows: number; nWarn: number; maxAbsDiffPct: number; nElements: number; nFormula: number; nModel: number; hasLayout: boolean; nGridAxes: number;
  qtyModelAbs: number; qtyExplainedAbs: number;
}
export interface ExplainInput {
  applied: { rules: Map<string, RuleResult>; hits: Map<number, { code: string; value: number }[]>; lines: OutLine[] };
  rules: Rule[]; elements: ExplainElement[]; inputs: Map<string, number>;
  layout?: Map<number, ElementLayout> | null; grids?: GridAxis[] | null; storeys?: { name: string; elevation: number | null }[] | null;
  thresholdPct?: number; elementTolerancePct?: number;
}

export const DEFAULT_THRESHOLD_PCT = 0.5;
const MAX_IDS = 5000;
const MAX_TERMS = 12;
const STEEL_T_PER_M3 = 7.85;
const DIM = /(\d{2,4})\s*[xX]\s*(\d{2,4})/;

/** A number as the sheet writes it: decimal comma, no thousands separator, no trailing zeros (2,35; 0,2; 5). */
export function vn(x: number, digits = 3): string {
  if (!Number.isFinite(x)) return '0';
  const f = 10 ** digits;
  let s = (Math.round(x * f + Math.sign(x) * 1e-9) / f).toFixed(digits);
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  if (s === '-0') s = '0';
  return s.replace('.', ',');
}
/** A coefficient, possibly tiny (0,000126): 6 significant digits. */
export function vnFactor(x: number): string {
  if (!Number.isFinite(x)) return '0';
  if (Number.isInteger(x)) return String(x);
  const s = Number(x.toPrecision(6)).toString();
  if (/e/i.test(s)) return vn(x, 10);
  return s.replace('.', ',');
}
const r2 = (x: number) => Math.round(x * 100) / 100;
const r3 = (x: number) => Math.round(x * 1000) / 1000;
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
const hasPlusMinus = (expr: string) => {
  let depth = 0;
  for (let i = 1; i < expr.length; i++) {
    const c = expr[i];
    if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (depth === 0 && (c === '+' || c === '-')) return true;
  }
  return false;
};
const wrap = (expr: string) => (hasPlusMinus(expr) ? `(${expr})` : expr);

export class Grid {
  /** Axes parallel to Y (constant x), usually the numbered ones. */
  X: [string, number][] = [];
  /** Axes parallel to X (constant y), usually the lettered ones. */
  Y: [string, number][] = [];
  constructor(grids: GridAxis[] | null | undefined) {
    for (const g of grids ?? []) {
      if (Math.abs(g.x0 - g.x1) < 1e-3) this.X.push([g.tag, g.x0]);
      else if (Math.abs(g.y0 - g.y1) < 1e-3) this.Y.push([g.tag, g.y0]);
    }
    this.X.sort((a, b) => a[1] - b[1]);
    this.Y.sort((a, b) => a[1] - b[1]);
  }
  get any() { return this.X.length > 0 || this.Y.length > 0; }
  private static nearest(list: [string, number][], v: number) {
    let best: [string, number] | null = null;
    for (const t of list) if (!best || Math.abs(t[1] - v) < Math.abs(best[1] - v)) best = t;
    return best;
  }
  private static span(list: [string, number][], v0: number, v1: number) {
    const a = Grid.nearest(list, Math.min(v0, v1));
    const b = Grid.nearest(list, Math.max(v0, v1));
    if (!a || !b) return null;
    return a[0] === b[0] ? a[0] : `${a[0]}–${b[0]}`;
  }
  /** A segment (wall or beam axis): «Trục B (1–3)», «Song song trục B, lệch 1,2 m (1–3)», «Xiên, ô 2/B». */
  segment(x0: number, y0: number, x1: number, y1: number): string | null {
    if (!this.any) return null;
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const L = Math.hypot(dx, dy) || 1;
    if (dy <= 0.02 * L && this.Y.length) {
      const y = (y0 + y1) / 2;
      const t = Grid.nearest(this.Y, y)!;
      const sp = Grid.span(this.X, x0, x1);
      const d = Math.abs(y - t[1]);
      return (d <= 0.35 ? `Trục ${t[0]}` : `Song song trục ${t[0]}, lệch ${vn(d, 2)} m`) + (sp ? ` (${sp})` : '');
    }
    if (dx <= 0.02 * L && this.X.length) {
      const x = (x0 + x1) / 2;
      const t = Grid.nearest(this.X, x)!;
      const sp = Grid.span(this.Y, y0, y1);
      const d = Math.abs(x - t[1]);
      return (d <= 0.35 ? `Trục ${t[0]}` : `Song song trục ${t[0]}, lệch ${vn(d, 2)} m`) + (sp ? ` (${sp})` : '');
    }
    return `Xiên, ${this.point((x0 + x1) / 2, (y0 + y1) / 2, 0)}`;
  }
  /** The grid cell holding a box: «ô 1–3/A–C». */
  cell(xmin: number, xmax: number, ymin: number, ymax: number): string | null {
    if (!this.any) return null;
    const a = this.X.length ? Grid.span(this.X, xmin + 0.2, Math.max(xmin + 0.2, xmax - 0.2)) : null;
    const b = this.Y.length ? Grid.span(this.Y, ymin + 0.2, Math.max(ymin + 0.2, ymax - 0.2)) : null;
    return `ô ${[a, b].filter(Boolean).join('/')}`;
  }
  /** A point (column centre): «trục 2/B» near a grid crossing, else the cell. */
  point(cx: number, cy: number, slack = 0.6): string {
    const a = Grid.nearest(this.X, cx);
    const b = Grid.nearest(this.Y, cy);
    if (a && b && Math.abs(a[1] - cx) <= slack && Math.abs(b[1] - cy) <= slack) return `trục ${a[0]}/${b[0]}`;
    return `ô ${[a?.[0], b?.[0]].filter(Boolean).join('/')}`;
  }
}

export interface Formula {
  /** The group shown before the location («Cột 300x600»); empty for walls. */
  group: string;
  loc: string;
  /** The product, before quantity, storeys and factor. «1» = a count. */
  expr: string;
  value: number;
  deduct: { label: string; expr: string; value: number }[];
  fromModel: boolean;
}

const CLASS_LABEL: Record<string, string> = {
  IfcWall: 'Tường', IfcWallStandardCase: 'Tường', IfcSlab: 'Sàn', IfcColumn: 'Cột', IfcBeam: 'Dầm', IfcDoor: 'Cửa đi', IfcWindow: 'Cửa sổ', IfcCovering: 'Lớp hoàn thiện',
  IfcRoof: 'Mái', IfcStair: 'Cầu thang', IfcStairFlight: 'Vế thang', IfcRailing: 'Lan can', IfcCurtainWall: 'Vách kính', IfcPlate: 'Tấm', IfcMember: 'Thanh',
  IfcFooting: 'Móng', IfcPile: 'Cọc', IfcRamp: 'Dốc', IfcRampFlight: 'Vế dốc', IfcBuildingElementProxy: 'Cấu kiện', IfcFurnishingElement: 'Đồ nội thất',
};
const isWall = (cls: string) => cls === 'IfcWall' || cls === 'IfcWallStandardCase';
const groupName = (e: Element) => `${CLASS_LABEL[e.cls] ?? e.cls.replace(/^Ifc/, '')}${e.type ? ` ${e.type}` : ''}`;

function location(e: Element, lay: ElementLayout | undefined, grid: Grid): string {
  const box = e.xmin != null && e.xmax != null && e.ymin != null && e.ymax != null;
  if (grid.any) {
    const ax = lay?.axis;
    if (ax && ax.length >= 4) return grid.segment(ax[0]!, ax[1]!, ax[2]!, ax[3]!) ?? 'Vị trí ?';
    if (box) {
      const dx = e.xmax! - e.xmin!;
      const dy = e.ymax! - e.ymin!;
      if (isWall(e.cls) || ['IfcBeam', 'IfcMember', 'IfcRailing', 'IfcDoor', 'IfcWindow', 'IfcCurtainWall'].includes(e.cls)) {
        if (dx >= dy) return grid.segment(e.xmin!, (e.ymin! + e.ymax!) / 2, e.xmax!, (e.ymin! + e.ymax!) / 2) ?? 'Vị trí ?';
        return grid.segment((e.xmin! + e.xmax!) / 2, e.ymin!, (e.xmin! + e.xmax!) / 2, e.ymax!) ?? 'Vị trí ?';
      }
      if (e.cls === 'IfcColumn' || e.cls === 'IfcFooting' || e.cls === 'IfcPile' || (dx < 1.5 && dy < 1.5)) return grid.point((e.xmin! + e.xmax!) / 2, (e.ymin! + e.ymax!) / 2);
      return grid.cell(e.xmin!, e.xmax!, e.ymin!, e.ymax!) ?? 'Vị trí ?';
    }
    return 'Vị trí ?';
  }
  // no grid: walls group by type; the element ids sit in their own column
  return isWall(e.cls) ? groupName(e) : '';
}

/** A short door type: «Family:Type:Id» → «Type»; «Family:Type» → «Type». */
export function shortType(t: string | null | undefined): string {
  const p = (t ?? '').split(':').map((x) => x.trim()).filter(Boolean);
  if (p.length >= 3 && /^\d+$/.test(p[p.length - 1]!)) return p.slice(1, -1).join(':');
  if (p.length >= 2) return p.slice(1).join(':');
  return p[0] ?? '';
}

function openingLabel(o: Opening, part: boolean): string {
  const t = shortType(o.t);
  const base = o.k === 'door' ? `Cửa đi${t ? ` ${t}` : ''}` : o.k === 'win' ? `Cửa sổ${t ? ` ${t}` : ''}` : 'Lỗ mở';
  return part ? `${base} (phần nằm trong đoạn)` : base;
}

/** The part of each opening inside a wall-like element. Revit hangs one opening on several wall pieces and plaster layers, so only the intersection counts. */
export function wallCuts(e: Element, lay: ElementLayout | undefined): { a: number; b: number; label: string }[] {
  const ops = lay?.ops ?? [];
  if (!ops.length || e.xmin == null || e.xmax == null || e.ymin == null || e.ymax == null || e.zmin == null || e.zmax == null) return [];
  const ax = lay?.axis;
  const alongX = ax && ax.length >= 4 ? Math.abs(ax[3]! - ax[1]!) <= Math.abs(ax[2]! - ax[0]!) : e.xmax - e.xmin >= e.ymax - e.ymin;
  const out: { a: number; b: number; label: string }[] = [];
  for (const o of ops) {
    const b = o.b;
    if (!b || b.length < 6) continue;
    const along = alongX ? Math.min(b[3]!, e.xmax) - Math.max(b[0]!, e.xmin) : Math.min(b[4]!, e.ymax) - Math.max(b[1]!, e.ymin);
    const across = alongX ? Math.min(b[4]!, e.ymax) - Math.max(b[1]!, e.ymin) : Math.min(b[3]!, e.xmax) - Math.max(b[0]!, e.xmin);
    const up = Math.min(b[5]!, e.zmax) - Math.max(b[2]!, e.zmin);
    if (along < 0.01 || up < 0.01 || across < -0.005) continue;
    const part = o.k !== 'hole' && o.w != null && o.h != null && (Math.abs(along - o.w) > 0.03 || Math.abs(up - o.h) > 0.03);
    out.push({ a: r2(along), b: r2(up), label: openingLabel(o, part) });
  }
  return out;
}

/** Openings of a slab or plate: the opening box meets the element box in plan. */
function slabCuts(e: Element, lay: ElementLayout | undefined): { a: number; b: number; label: string }[] {
  const ops = lay?.ops ?? [];
  if (!ops.length || e.xmin == null || e.xmax == null || e.ymin == null || e.ymax == null) return [];
  const out: { a: number; b: number; label: string }[] = [];
  for (const o of ops) {
    const b = o.b;
    if (!b || b.length < 6) continue;
    const ox = Math.min(b[3]!, e.xmax) - Math.max(b[0]!, e.xmin);
    const oy = Math.min(b[4]!, e.ymax) - Math.max(b[1]!, e.ymin);
    if (ox < 0.01 || oy < 0.01) continue;
    out.push({ a: r2(ox), b: r2(oy), label: 'Lỗ sàn' });
  }
  return out;
}

/**
 * The formula of one element for one measure. `raw` is the model value the rule engine added; a dimension formula is used
 * only when it matches `raw` within the tolerance, else the line carries the model value. Value before the rule factor.
 */
export function elementFormula(e: ExplainElement, measure: string, raw: number, lay: ElementLayout | undefined, grid: Grid, tolerancePct = DEFAULT_THRESHOLD_PCT): Formula {
  const loc = location(e, lay, grid);
  const group = isWall(e.cls) ? '' : groupName(e);
  const fits = (v: number) => Math.abs(v - raw) <= Math.max((tolerancePct / 100) * Math.abs(raw), 1e-4);
  const fromModel = (): Formula => ({ group, loc: loc ? `${loc} (số theo mô hình)` : 'số theo mô hình', expr: vn(r4(raw), 4), value: r4(raw), deduct: [], fromModel: true });
  const dx = e.dx != null ? r2(e.dx) : null;
  const dy = e.dy != null ? r2(e.dy) : null;
  const dz = e.dz != null ? r2(e.dz) : null;
  const len = dx != null && dy != null ? Math.max(dx, dy) : null;
  const tryF = (expr: string, value: number, deduct: Formula['deduct'] = []): Formula | null => {
    const total = value + deduct.reduce((a, x) => a + x.value, 0);
    return fits(total) ? { group, loc, expr, value: r6(value), deduct: deduct.map((x) => ({ ...x, value: r6(x.value) })), fromModel: false } : null;
  };

  // measures computed from dimensions exactly as the rule engine does: no fit check needed
  switch (measure) {
    case 'count': return { group, loc, expr: '1', value: 1, deduct: [], fromModel: false };
    case 'nominal_area_m2': {
      const m = DIM.exec(e.type);
      if (m) { const w = Number(m[1]) / 1000; const h = Number(m[2]) / 1000; return { group, loc, expr: `${vn(w)}*${vn(h)}`, value: r6(w * h), deduct: [], fromModel: false }; }
      if (e.dx != null && e.dy != null && e.dz != null) return tryF(`${vn(len!, 2)}*${vn(dz!, 2)}`, len! * dz!) ?? fromModel();
      return fromModel();
    }
    case 'door_frame_len_m': {
      const m = DIM.exec(e.type);
      if (!m) return fromModel();
      const w = Number(m[1]) / 1000; const h = Number(m[2]) / 1000;
      return { group, loc, expr: `2*${vn(h)}+${vn(w)}`, value: r6(2 * h + w), deduct: [], fromModel: false };
    }
    case 'bbox_len_x_height_m2': return len != null && dz != null ? tryF(`${vn(len, 2)}*${vn(dz, 2)}`, len * dz) ?? fromModel() : fromModel();
    case 'length_m': return len != null ? tryF(vn(len, 2), len) ?? fromModel() : fromModel();
    case 'perimeter_bbox_m': return dx != null && dy != null ? tryF(`2*(${vn(dx, 2)}+${vn(dy, 2)})`, 2 * (dx + dy)) ?? fromModel() : fromModel();
    case 'steel_weight_t': {
      if (e.volume == null) return fromModel();
      const v = r4(e.volume);
      return tryF(`${vn(v, 4)}*${vn(STEEL_T_PER_M3, 2)}`, v * STEEL_T_PER_M3) ?? fromModel();
    }
    default: break;
  }

  // wall: axis length × thickness × height − openings (the real intersection)
  if (isWall(e.cls) && (measure === 'volume_m3' || measure === 'volume_over_thk_m2') && dz != null) {
    const t = e.thkMm != null && e.thkMm > 0 ? r3(e.thkMm / 1000) : null;
    const ax = lay?.axis;
    let L: number | null = ax && ax.length >= 5 ? r2(ax[4]!) : null;
    if (L == null && dx != null && dy != null && t != null && Math.min(e.dx!, e.dy!) <= t + 0.05) L = len;
    const vol = measure === 'volume_m3';
    if (L != null && (!vol || t != null)) {
      const cuts = wallCuts(e, lay);
      let deduct: Formula['deduct'] = cuts.map((c) => ({ label: c.label, expr: vol ? `${vn(c.a, 2)}*${vn(c.b, 2)}*${vn(t!)}` : `${vn(c.a, 2)}*${vn(c.b, 2)}`, value: -(c.a * c.b * (vol ? t! : 1)) }));
      if (!cuts.length && (e.openingsArea ?? 0) > 0) {
        const A = r2(e.openingsArea!);
        deduct = [{ label: 'Lỗ mở (diện tích theo mô hình)', expr: vol ? `${vn(A, 2)}*${vn(t!)}` : vn(A, 2), value: -(A * (vol ? t! : 1)) }];
      }
      const expr = vol ? `${vn(L, 2)}*${vn(t!)}*${vn(dz, 2)}` : `${vn(L, 2)}*${vn(dz, 2)}`;
      const gross = L * dz * (vol ? t! : 1);
      const c1 = tryF(expr, gross, deduct);
      if (c1) return c1;
      // the opening may already lie outside this piece's geometry (wall junctions)
      if (deduct.length) { const c2 = tryF(expr, gross); if (c2) return c2; }
    }
    return fromModel();
  }

  // column: section from the type name (width x depth, mm) or the box
  if (e.cls === 'IfcColumn' && dz != null) {
    const m = DIM.exec(e.type) ?? DIM.exec(e.family);
    const a = m ? Number(m[1]) / 1000 : dx;
    const b = m ? Number(m[2]) / 1000 : dy;
    if (a != null && b != null) {
      if (measure === 'volume_m3') return tryF(`${vn(a)}*${vn(b)}*${vn(dz, 2)}`, a * b * dz) ?? fromModel();
      if (measure === 'side_area_m2') return tryF(`2*(${vn(a)}+${vn(b)})*${vn(dz, 2)}`, 2 * (a + b) * dz) ?? fromModel();
      if (measure === 'top_area_m2' || measure === 'bottom_area_m2') return tryF(`${vn(a)}*${vn(b)}`, a * b) ?? fromModel();
    }
    return fromModel();
  }

  // beam: b x h in the type name, length = the long side of the box
  if (e.cls === 'IfcBeam' && len != null) {
    const m = DIM.exec(e.type) ?? DIM.exec(e.family);
    const b = m ? Number(m[1]) / 1000 : Math.min(dx!, dy!);
    const h = m ? Number(m[2]) / 1000 : dz;
    if (h != null) {
      const tries: [string, number][] = [];
      if (measure === 'volume_m3') { tries.push([`${vn(b)}*${vn(h)}*${vn(len, 2)}`, b * h * len]); if (dz != null && dz !== h) tries.push([`${vn(b)}*${vn(dz, 2)}*${vn(len, 2)}`, b * dz * len]); }
      if (measure === 'bottom_area_m2') tries.push([`${vn(b)}*${vn(len, 2)}`, b * len]);
      if (measure === 'side_area_m2') { tries.push([`2*${vn(h)}*${vn(len, 2)}`, 2 * h * len]); if (dz != null) tries.push([`2*${vn(dz, 2)}*${vn(len, 2)}`, 2 * dz * len]); }
      if (measure === 'side_bottom_area_m2') { tries.push([`(${vn(b)}+2*${vn(h)})*${vn(len, 2)}`, (b + 2 * h) * len]); if (dz != null) tries.push([`(${vn(b)}+2*${vn(dz, 2)})*${vn(len, 2)}`, (b + 2 * dz) * len]); }
      for (const [x, v] of tries) { const c = tryF(x, v); if (c) return c; }
    }
    return fromModel();
  }

  // slab, roof, footing, plate, covering, others: a box (length × width × thickness) − slab openings; else top area × thickness
  if (dx != null && dy != null) {
    const t = dz;
    const cuts = slabCuts(e, lay).map((c) => ({ label: c.label, expr: `${vn(c.a, 2)}*${vn(c.b, 2)}`, value: -(c.a * c.b) }));
    if (measure === 'volume_m3' && t != null) {
      const thk = e.thkMm != null && e.thkMm > 0 && Math.abs(e.thkMm / 1000 - t) <= 0.01 ? r3(e.thkMm / 1000) : t;
      const c1 = tryF(`${vn(dx, 2)}*${vn(dy, 2)}*${vn(thk)}`, dx * dy * thk, cuts.map((x) => ({ ...x, expr: `${x.expr}*${vn(thk)}`, value: x.value * thk })));
      if (c1) return c1;
      const c0 = tryF(`${vn(dx, 2)}*${vn(dy, 2)}*${vn(thk)}`, dx * dy * thk);
      if (c0) return c0;
      if (e.top != null && e.top > 0) {
        const S = r2(e.top);
        const c2 = tryF(`${vn(S, 2)}*${vn(thk)}`, S * thk);
        if (c2) return { ...c2, loc: loc ? `${loc} (diện tích mặt trên theo mô hình)` : 'diện tích mặt trên theo mô hình' };
      }
      return fromModel();
    }
    if (measure === 'top_area_m2' || measure === 'bottom_area_m2' || measure === 'volume_over_thk_m2') {
      return tryF(`${vn(dx, 2)}*${vn(dy, 2)}`, dx * dy, cuts) ?? tryF(`${vn(dx, 2)}*${vn(dy, 2)}`, dx * dy) ?? fromModel();
    }
    if (measure === 'side_area_m2' && dz != null) return tryF(`2*(${vn(dx, 2)}+${vn(dy, 2)})*${vn(dz, 2)}`, 2 * (dx + dy) * dz) ?? fromModel();
  }
  return fromModel();
}

/** «TẦNG 2» → «Tầng 2», «HẦM» → «Hầm»; abbreviations of up to two letters stay («KT»). */
export function storeyLabel(name: string): string {
  const t = name.trim();
  if (!t) return 'Không gán tầng';
  if (t !== t.toLocaleUpperCase('vi')) return t;
  return t.split(/\s+/).map((w, i) => (w.length <= 2 && /\p{L}/u.test(w) ? w : i === 0 ? w.charAt(0) + w.slice(1).toLocaleLowerCase('vi') : w.toLocaleLowerCase('vi'))).join(' ');
}
/** One storey «Tầng 1»; consecutive numbered storeys «Tầng 2-9: 8 tầng»; otherwise «Tầng 2, Tầng 4: 2 tầng». */
export function storeyGroupLabel(names: string[]): string {
  if (names.length === 1) return storeyLabel(names[0]!);
  const m = names.map((x) => /^(.*?)(\d+)\s*$/.exec(x.trim()));
  if (m.every(Boolean)) {
    const prefix = m[0]![1]!;
    const nums = m.map((x) => Number(x![2]));
    if (m.every((x) => x![1] === prefix) && nums.every((v, i) => i === 0 || v === nums[i - 1]! + 1)) return `${storeyLabel(`${prefix}${nums[0]}`)}-${nums[nums.length - 1]}: ${names.length} tầng`;
  }
  return `${names.map(storeyLabel).join(', ')}: ${names.length} tầng`;
}

interface Item { stepId: number; globalId: string; revitId: string | null; storey: string; f: Formula }
interface Bucket { key: string; group: string; locs: string[]; expr: string; value: number; n: number; nEl: number; ids: string[]; revit: string[]; fromModel: boolean; vals?: number[] }
type Storey = { main: Map<string, Bucket>; deduct: Map<string, Bucket> };

/**
 * Per storey: formula lines grouped by (group, expression), so n equal elements become «n*…»; model lines grouped by
 * (group, location) as «1,234+2,345+…» (past 12 terms, the sum and the element count) so the table does not explode.
 */
function byStorey(items: Item[]): Map<string, Storey> {
  const out = new Map<string, Storey>();
  for (const m of items) {
    let t = out.get(m.storey);
    if (!t) out.set(m.storey, (t = { main: new Map(), deduct: new Map() }));
    const k = m.f.fromModel ? `${m.f.group}\u0001M\u0001${m.f.loc}` : `${m.f.group}\u0001${m.f.expr}`;
    let g = t.main.get(k);
    if (!g) t.main.set(k, (g = { key: k, group: m.f.group, locs: [], expr: m.f.expr, value: m.f.value, n: 0, nEl: 0, ids: [], revit: [], fromModel: m.f.fromModel, vals: m.f.fromModel ? [] : undefined }));
    g.nEl++;
    if (g.vals) g.vals.push(m.f.value); else g.n++;
    if (!g.locs.includes(m.f.loc)) g.locs.push(m.f.loc);
    g.ids.push(m.globalId);
    if (m.revitId) g.revit.push(m.revitId);
    for (const x of m.f.deduct) {
      const kt = `${x.label}\u0001${x.expr}`;
      let d = t.deduct.get(kt);
      if (!d) t.deduct.set(kt, (d = { key: kt, group: '', locs: [x.label], expr: x.expr, value: x.value, n: 0, nEl: 0, ids: [], revit: [], fromModel: false }));
      d.n++;
      d.nEl++;
      d.ids.push(m.globalId);
      if (m.revitId) d.revit.push(m.revitId);
    }
  }
  for (const t of out.values()) {
    for (const g of t.main.values()) {
      if (!g.vals) continue;
      const v = [...g.vals].sort((a, b) => b - a);
      g.value = r6(v.reduce((a, x) => a + x, 0));
      g.n = 1;
      if (v.length <= MAX_TERMS) g.expr = v.map((x) => vn(x, 4)).join('+');
      else { g.expr = vn(g.value, 4); g.locs = g.locs.map((l) => `${l}, Σ ${v.length} cấu kiện`); }
      g.key = `${g.key}\u0001${g.expr}`;
    }
  }
  return out;
}

const signature = (t: Storey) => [...[...t.main.values()].map((g) => `C${g.key}#${g.n}#${g.nEl}`), ...[...t.deduct.values()].map((g) => `T${g.key}#${g.n}`)].sort().join('\u0002');

/** «n*expression*storeys*factor», dropping factors of 1; an expression with + or − is bracketed when other factors remain. */
function product(n: number, expr: string, storeys: number, k: number): string {
  const out: string[] = [];
  if (n !== 1) out.push(String(n));
  const others = n !== 1 || storeys !== 1 || k !== 1;
  if (expr !== '1' || !others) out.push(others ? wrap(expr) : expr);
  if (storeys !== 1) out.push(String(storeys));
  if (k !== 1) out.push(vnFactor(k));
  return out.join('*') || '1';
}

const row = (kind: RowKind, text: string, value: number | null = null, extra: Partial<Row> = {}): Row => ({ kind, text, value, n: 0, globalIds: [], revitIds: [], fromModel: false, ...extra });

function partRows(items: Item[], k: number, order: Map<string, number>) {
  const per = byStorey(items);
  const names = [...per.keys()].sort((a, b) => (order.get(a) ?? 1e9) - (order.get(b) ?? 1e9) || a.localeCompare(b));
  // consecutive storeys with the same signature (same formulas, same counts) merge
  const blocks: string[][] = [];
  for (const t of names) {
    const last = blocks[blocks.length - 1];
    if (last && t !== '' && last[0] !== '' && signature(per.get(last[0]!)!) === signature(per.get(t)!)) last.push(t);
    else blocks.push([t]);
  }
  const rows: Row[] = [];
  let nModel = 0;
  const seen = new Set<string>();
  for (const b of blocks) {
    const nSt = b.length;
    rows.push(row('STOREY', `- ${b[0] === '' ? 'Không gán tầng:' : b.length > 1 ? storeyGroupLabel(b) : `${storeyGroupLabel(b)}:`}`));
    const first = per.get(b[0]!)!;
    const collect = (key: string, part: 'main' | 'deduct') => {
      const ids: string[] = []; const rv: string[] = []; const locs: string[] = [];
      for (const t of b) {
        const g = per.get(t)![part].get(key) ?? [...per.get(t)![part].values()].find((x) => x.key === key);
        if (!g) continue;
        ids.push(...g.ids); rv.push(...g.revit);
        for (const l of g.locs) if (!locs.includes(l)) locs.push(l);
      }
      return { ids, rv, locs };
    };
    const main = [...first.main.values()].map((g) => {
      const x = collect(g.key, 'main');
      const loc = x.locs.slice(0, 3).join('; ') + (x.locs.length > 3 ? `; … (${x.locs.length} vị trí)` : '');
      const label = [g.group, loc].filter(Boolean).join(', ');
      const val = r6(g.n * g.value * nSt * k);
      return { text: `${label}: ${product(g.n, g.expr, nSt, k)} = ${vn(val, 4)}`, val, g, x };
    }).sort((a, b2) => a.text.localeCompare(b2.text, 'vi'));
    for (const c of main) {
      rows.push(row('LINE', c.text, c.val, { n: c.g.nEl * nSt, globalIds: c.x.ids.slice(0, MAX_IDS), revitIds: c.x.rv.slice(0, MAX_IDS), fromModel: c.g.fromModel }));
      if (c.g.fromModel) nModel++;
      for (const id of c.x.ids) seen.add(id);
    }
    if (first.deduct.size) {
      rows.push(row('DEDUCT_HEAD', 'Trừ cửa, lỗ mở:'));
      const ded = [...first.deduct.values()].map((g) => {
        const x = collect(g.key, 'deduct');
        const val = r6(g.n * g.value * nSt * k);
        return { text: `${g.locs[0]}: -${product(g.n, g.expr, nSt, k)} = ${vn(val, 4)}`, val, g, x };
      }).sort((a, b2) => a.text.localeCompare(b2.text, 'vi'));
      for (const c of ded) rows.push(row('DEDUCT', c.text, c.val, { n: c.g.nEl * nSt, globalIds: c.x.ids.slice(0, MAX_IDS), revitIds: c.x.rv.slice(0, MAX_IDS) }));
    }
  }
  return { rows, nModel };
}

/** The explanation of every work line the rule engine produced. */
export function buildExplanation(input: ExplainInput): { works: Work[]; summary: Summary } {
  const threshold = input.thresholdPct ?? DEFAULT_THRESHOLD_PCT;
  const tolerance = input.elementTolerancePct ?? DEFAULT_THRESHOLD_PCT;
  const grid = new Grid(input.grids);
  const ruleOf = new Map(input.rules.map((r) => [r.code, r]));
  const elOf = new Map(input.elements.map((e) => [e.stepId, e]));
  // storey order by elevation; without a storey list, by the lowest element
  const order = new Map<string, number>();
  const st = [...(input.storeys ?? [])].sort((a, b) => (a.elevation ?? 1e9) - (b.elevation ?? 1e9));
  st.forEach((s, i) => { if (!order.has(s.name)) order.set(s.name, i); });
  if (!st.length) {
    const z = new Map<string, number>();
    for (const e of input.elements) if (e.storey != null && e.zmin != null) z.set(e.storey, Math.min(z.get(e.storey) ?? Infinity, e.zmin));
    [...z.entries()].sort((a, b) => a[1] - b[1]).forEach(([t], i) => order.set(t, i));
  }
  const byRule = new Map<string, { e: ExplainElement; raw: number }[]>();
  for (const [stepId, list] of input.applied.hits) {
    const e = elOf.get(stepId);
    if (!e) continue;
    for (const h of list) byRule.set(h.code, [...(byRule.get(h.code) ?? []), { e, raw: h.value }]);
  }
  const cache = new Map<string, Formula>();
  const formula = (e: ExplainElement, r: Rule, raw: number) => {
    const k = `${e.stepId}\u0001${r.measure}`;
    let f = cache.get(k);
    if (!f) cache.set(k, (f = elementFormula(e, r.measure!, raw, input.layout?.get(e.stepId), grid, tolerance)));
    return f;
  };

  const works: Work[] = [];
  let nFormula = 0;
  let nModelAll = 0;
  const all = new Set<number>();
  input.applied.lines.forEach((l, i) => {
    const rows: Row[] = [];
    const several = new Set(l.parts.map((p) => p.ruleCode)).size > 1;
    let nModel = 0;
    const inLine = new Set<number>();
    for (const p of l.parts) {
      const r = ruleOf.get(p.ruleCode)!;
      const t = r.targets.find((x) => x.no === p.targetNo)!;
      const kTarget = t.share * unitFactor(t.unit);
      if (several) rows.push(row('GROUP', `+ ${r.name}:`));
      if (r.kind === 'DO') {
        const k = r.factor * kTarget;
        const items: Item[] = [];
        for (const x of byRule.get(r.code) ?? []) {
          if (l.storey != null && (x.e.storey ?? '') !== l.storey) continue;
          const f = formula(x.e, r, x.raw);
          items.push({ stepId: x.e.stepId, globalId: x.e.globalId, revitId: x.e.revitId, storey: x.e.storey ?? '', f });
          inLine.add(x.e.stepId);
          all.add(x.e.stepId);
          if (f.fromModel) nModelAll++; else nFormula++;
        }
        const pr = partRows(items, k, order);
        rows.push(...pr.rows);
        nModel += pr.nModel;
        if (l.storey == null) {
          for (const d of r.deduct) {
            const v = input.inputs.get(d.input) ?? 0;
            const val = r6(-v * d.per_unit * kTarget);
            rows.push(row('DEDUCT', `Trừ theo đầu vào "${d.input}": -${vn(v, 4)}*${vnFactor(d.per_unit)}${kTarget !== 1 ? `*${vnFactor(kTarget)}` : ''} = ${vn(val, 4)}`, val));
          }
        }
        if (!items.length && !r.deduct.length) rows.push(row('NOTE', `${r.name}: không có cấu kiện khớp quy tắc.`));
      } else if (r.kind === 'SUY') {
        const k = r.factor * kTarget;
        const src = r.fromRules.map((c) => ruleOf.get(c)?.name ?? c);
        const srcQty = r.fromRules.reduce((a, c) => a + (input.applied.rules.get(c)?.qty ?? 0), 0);
        const val = r6(p.qty);
        rows.push(row('LINE', `Suy ra từ ${src.join(' + ')}: ${vn(r4(srcQty), 4)}*${vnFactor(k)} = ${vn(val, 4)}`, val));
      } else {
        const v = input.inputs.get(r.inputKey ?? '') ?? 0;
        const k = r.factor * kTarget;
        const val = r6(p.qty);
        rows.push(row('LINE', `Theo đầu vào "${r.inputKey}": ${vn(v, 4)}${k !== 1 ? `*${vnFactor(k)}` : ''} = ${vn(val, 4)}`, val));
      }
    }
    const qtyExplained = r6(rows.reduce((a, x) => a + (x.value ?? 0), 0));
    const diff = r6(qtyExplained - l.qty);
    const diffPct = Math.abs(l.qty) > 1e-9 ? Math.round((diff / l.qty) * 1e6) / 1e4 : Math.abs(diff) > 1e-6 ? null : 0;
    works.push({
      workNo: i + 1, key: l.key, section: l.section, lineKey: l.lineKey, storey: l.storey, group: l.group, workCode: l.workCode, workName: l.workName, unit: l.unit, ruleCodes: l.ruleCodes,
      qtyModel: r6(l.qty), qtyExplained, diff, diffPct, warn: diffPct == null ? Math.abs(diff) > 1e-6 : Math.abs(diffPct) > threshold, nElements: inLine.size, nModelRows: nModel, rows,
    });
  });
  const pcts = works.map((w) => (w.diffPct == null ? 0 : Math.abs(w.diffPct)));
  return {
    works,
    summary: {
      nWorks: works.length, nRows: works.reduce((a, w) => a + w.rows.length, 0), nWarn: works.filter((w) => w.warn).length, maxAbsDiffPct: pcts.length ? Math.max(...pcts) : 0,
      nElements: all.size, nFormula, nModel: nModelAll, hasLayout: (input.layout?.size ?? 0) > 0, nGridAxes: grid.X.length + grid.Y.length,
      qtyModelAbs: r6(works.reduce((a, w) => a + Math.abs(w.qtyModel), 0)), qtyExplainedAbs: r6(works.reduce((a, w) => a + Math.abs(w.qtyExplained), 0)),
    },
  };
}
