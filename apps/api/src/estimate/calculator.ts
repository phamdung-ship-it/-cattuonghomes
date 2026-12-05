/**
 * The G8 formula chain of a construction estimate, ported from the Khối's app (dutoan/lib/bo-tinh.ts). Pure: no database,
 * no clock; the same input gives the same figures, to the đồng, as the G8 workbook of nhà A (golden tests in calculator.spec.ts).
 *
 *   1. Site price of a resource  p = ROUND(ROUND(price,1) + freight, 1); cost of a consumption  h = ROUND(qty × p × factor, 0)
 *   2. Unit price of one work item: VL = ROUND(Σh(VL) + ROUND(other% × ROUND(Σh(VL),1) / 100, 0), 0), NC = ROUND(Σh(NC), 0),
 *      M likewise with other machine %; each then ROUND(.,1). A work priced from published prices (no norm) takes ROUND(ROUND(x,1),0).
 *   3. Line amounts I/J/K = ROUND(ROUND(qty,4) × unit, 0).
 *   4. Per section: T = VL+NC+M; C, LT, TT = ROUND(base × rate); GT = C+LT+TT; TL = ROUND((T+GT) × rate); G = T+GT+TL; VAT; Gxd.
 *   5. Total: Σ G, Σ VAT, Σ Gxd, rounded to thousands by default.
 * ROUND is Excel's (15 significant digits, half away from zero), and multiplications keep the workbook's order so the bits match.
 */
export const CALCULATOR_VERSION = '1.0.0';

export type ResourceType = 'VL' | 'NC' | 'M';
export type RateBase = 'T' | 'NC' | 'VL' | 'M' | 'T_GT' | 'G';
/** The customer's rate codes, kept as stored in their price books. */
export type RateType = 'CHI_PHI_CHUNG' | 'NHA_TAM' | 'KL_KHONG_XD' | 'TNCTTT' | 'GTGT' | 'VL_KHAC' | 'MAY_KHAC' | 'LAM_TRON_TONG';
export const RATE_TYPES: RateType[] = ['CHI_PHI_CHUNG', 'NHA_TAM', 'KL_KHONG_XD', 'TNCTTT', 'GTGT', 'VL_KHAC', 'MAY_KHAC', 'LAM_TRON_TONG'];

export interface PriceRow { code: string; type: ResourceType; name?: string | null; unit?: string | null; price: number; freight?: number | null; factor?: number | null }
export interface Consumption { resource_code: string; resource_type?: ResourceType | null; quantity: number }
export interface Norm { code: string; name?: string | null; unit?: string | null; other_material_pct?: number | null; other_machine_pct?: number | null; consumption: Consumption[] }
export interface Rate {
  rate_type: RateType; work_type_code?: string | null;
  /** Lower bound of the scale (đồng), excluded; null = none. */
  range_from?: number | null;
  /** Upper bound (đồng), included; null = none. */
  range_to?: number | null;
  base_code?: RateBase | null;
  /** A percent (5.8 = 5.8%) or a rounding exponent (-3). */
  rate_value: number;
  value_unit?: 'PERCENT' | 'EXPONENT';
}
export interface PriceLibrary { norms: Norm[]; prices: PriceRow[]; rates: Rate[] }

export interface LineInput {
  ref?: string | null;
  kind?: 'LINE' | 'HEADING';
  /** Norm code; empty with `direct_prices` = a work priced from published prices («theo thông tin giá»). */
  code?: string | null;
  name?: string | null;
  unit?: string | null;
  quantity: number;
  direct_prices?: { vl?: number | null; nc?: number | null; m?: number | null } | null;
  consumption_override?: { consumption: Consumption[]; other_material_pct?: number | null; other_machine_pct?: number | null } | null;
  price_factor?: { vl?: number | null; nc?: number | null; m?: number | null } | null;
}
export interface SectionInput { ref?: string | null; name: string; lines: LineInput[] }
export interface CalcInput {
  lib: PriceLibrary;
  sections: SectionInput[];
  work_type_code?: string | null;
  /** Value the rate scales are read at (đồng); default Σ T. */
  rate_scale_value?: number | null;
}

export type IssueLevel = 'BLOCK' | 'WARN';
export interface Issue {
  level: IssueLevel;
  code: 'MISSING_NORM' | 'MISSING_PRICE' | 'MISSING_RATE' | 'BAD_QUANTITY' | 'BAD_RATE';
  message: string;
  section_index?: number | null; section_ref?: string | null; line_index?: number | null; line_ref?: string | null; resource_code?: string | null;
}
export interface DetailRow { resource_code: string; resource_type: ResourceType | 'OTHER_VL' | 'OTHER_M'; name: string | null; unit: string | null; quantity: number; price: number | null; factor: number; amount: number }
export interface LineResult {
  index: number; ref: string | null; kind: 'LINE' | 'HEADING'; code: string | null; name: string | null; unit: string | null;
  quantity: number; source: 'NORM' | 'MANUAL' | 'HEADING' | 'ERROR';
  unit_price: { vl: number; nc: number; m: number; total: number };
  amount: { vl: number; nc: number; m: number; total: number };
  detail: DetailRow[]; has_norm: boolean; overridden: boolean;
}
export interface SummaryRow { code: string; label: string; formula: string; rate_pct: number | null; base_value: number | null; value: number }
export interface SectionResult {
  index: number; ref: string | null; name: string; lines: LineResult[];
  vl: number; nc: number; m: number; t: number; overhead: number; temp_site: number; unmeasured: number; indirect: number;
  taxable_income: number; before_tax: number; vat: number; after_tax: number; rounded_after_tax: number;
  thkp: SummaryRow[];
  resource_summary: { resource_code: string; resource_type: ResourceType; name: string | null; unit: string | null; quantity: number; unit_price: number | null }[];
}
export interface Totals { vl: number; nc: number; m: number; t: number; before_tax: number; vat: number; after_tax: number; rounded_after_tax: number; round_exponent: number; rate_scale_value: number }
export interface CalcResult {
  status: 'OK' | 'BLOCKED';
  version: string;
  issues: Issue[];
  missing_prices: { resource_code: string; line_count: number }[];
  sections: SectionResult[];
  /** Null while anything blocks. */
  total: Totals | null;
  rates_used: { rate_type: RateType; rate_pct: number | null; base_code: RateBase | null; range_from: number | null; range_to: number | null }[];
}

const POW10 = (n: number): bigint => 10n ** BigInt(n);

/** Excel ROUND(x, n): the binary value read to 15 significant digits, then rounded half away from zero; n may be negative. */
export function excelRound(x: number, digits = 0): number {
  if (!Number.isFinite(x)) return x;
  if (x === 0) return 0;
  const negative = x < 0;
  const [mant, exp] = Math.abs(x).toExponential(14).split('e');
  const big = BigInt(mant!.replace('.', ''));
  const shift = Number(exp) - 14 + digits;
  let q: bigint;
  if (shift >= 0) q = big * POW10(shift);
  else {
    const div = POW10(-shift);
    q = big / div;
    if ((big % div) * 2n >= div) q += 1n;
  }
  const out = digits >= 0 ? Number(q) / 10 ** digits : Number(q) * 10 ** -digits;
  return negative ? -out : out;
}

/** 5.8 → 0.058 as the cell holds it, not 0.05799999…. */
export const percent = (pct: number) => Number(`${pct}e-2`);
const pctText = (pct: number) => `${String(Number(pct.toFixed(6))).replace('.', ',')}%`;
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const RATE_LABEL: Record<RateType, string> = {
  CHI_PHI_CHUNG: 'Chi phí chung', NHA_TAM: 'Chi phí nhà tạm để ở và điều hành thi công', KL_KHONG_XD: 'Chi phí một số công việc không xác định được khối lượng từ thiết kế',
  TNCTTT: 'Thu nhập chịu thuế tính trước', GTGT: 'Thuế giá trị gia tăng', VL_KHAC: 'Vật liệu khác', MAY_KHAC: 'Máy khác', LAM_TRON_TONG: 'Làm tròn tổng',
};

const sitePrice = (g: PriceRow) => excelRound(excelRound(g.price, 1) + (g.freight ?? 0), 1);

function pickRate(rates: Rate[], type: RateType, workType: string | null | undefined, scale: number) {
  const L = rates.filter((r) => r.rate_type === type && (!workType || !r.work_type_code || r.work_type_code === workType)
    && (r.range_from == null || scale > r.range_from) && (r.range_to == null || scale <= r.range_to));
  return { rate: L[0] ?? null, overlap: L.length > 1 };
}

function unitPrice(d: LineInput, norms: Map<string, Norm>, prices: Map<string, PriceRow>, report: (i: Omit<Issue, 'level' | 'section_index' | 'section_ref'>) => void, missing: Map<string, Set<number>>, index: number, key: number) {
  const pf = d.price_factor ?? {};
  const lineFactor = (t: ResourceType) => (t === 'VL' ? pf.vl : t === 'NC' ? pf.nc : pf.m) ?? 1;
  if (d.direct_prices && !d.code) {
    const dp = d.direct_prices;
    const r = (x: number | null | undefined) => excelRound(excelRound(x ?? 0, 1), 0);
    return { vl: r(dp.vl), nc: r(dp.nc), m: r(dp.m), detail: [] as DetailRow[], source: 'MANUAL' as const, overridden: false };
  }
  const norm = d.code ? norms.get(d.code) : undefined;
  const over = d.consumption_override ?? null;
  if (!norm && !over) {
    report({ code: 'MISSING_NORM', line_index: index, line_ref: d.ref ?? null, message: d.code ? `Dòng "${d.name ?? d.code}": mã hiệu ${d.code} không có trong bộ định mức đã chọn` : `Dòng "${d.name ?? ''}": chưa có mã hiệu định mức và chưa có đơn giá nhập tay` });
    return null;
  }
  const rows = over ? over.consumption : norm!.consumption;
  const otherVl = over ? over.other_material_pct : norm!.other_material_pct;
  const otherM = over ? over.other_machine_pct : norm!.other_machine_pct;
  const detail: DetailRow[] = [];
  const by: Record<ResourceType, number[]> = { VL: [], NC: [], M: [] };
  let gap = false;
  for (const h of rows) {
    const g = prices.get(h.resource_code);
    const type = (h.resource_type ?? g?.type) as ResourceType | undefined;
    if (!g || !type) {
      gap = true;
      missing.set(h.resource_code, (missing.get(h.resource_code) ?? new Set<number>()).add(key));
      continue;
    }
    const p = sitePrice(g);
    const factor = g.factor ?? 1;
    const lf = lineFactor(type);
    const cost = excelRound(lf === 1 ? h.quantity * p * factor : h.quantity * p * factor * lf, 0);
    by[type].push(cost);
    detail.push({ resource_code: h.resource_code, resource_type: type, name: g.name ?? null, unit: g.unit ?? null, quantity: h.quantity, price: p, factor: factor * lf, amount: cost });
  }
  if (gap) return null;
  const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
  const sVl = sum(by.VL);
  const sM = sum(by.M);
  let xVl = 0;
  let xM = 0;
  if (otherVl != null && otherVl > 0) {
    xVl = excelRound((otherVl * excelRound(sVl, 1)) / 100, 0);
    detail.push({ resource_code: 'VL_KHAC', resource_type: 'OTHER_VL', name: 'Vật liệu khác', unit: '%', quantity: otherVl, price: excelRound(sVl, 1), factor: 1, amount: xVl });
  }
  if (otherM != null && otherM > 0) {
    xM = excelRound((otherM * excelRound(sM, 1)) / 100, 0);
    detail.push({ resource_code: 'MAY_KHAC', resource_type: 'OTHER_M', name: 'Máy khác', unit: '%', quantity: otherM, price: excelRound(sM, 1), factor: 1, amount: xM });
  }
  return {
    vl: excelRound(excelRound(sVl + xVl, 0), 1), nc: excelRound(excelRound(sum(by.NC), 0), 1), m: excelRound(excelRound(sM + xM, 0), 1),
    detail, source: 'NORM' as const, overridden: over != null,
  };
}

const REQUIRED: RateType[] = ['CHI_PHI_CHUNG', 'NHA_TAM', 'KL_KHONG_XD', 'TNCTTT', 'GTGT'];

function baseOf(base: RateBase | null | undefined, v: { t: number; nc: number; vl: number; m: number; gt?: number; g?: number }) {
  switch (base ?? 'T') {
    case 'NC': return v.nc;
    case 'VL': return v.vl;
    case 'M': return v.m;
    case 'T_GT': return v.t + (v.gt ?? 0);
    case 'G': return v.g ?? v.t + (v.gt ?? 0);
    default: return v.t;
  }
}

const zero = () => ({ vl: 0, nc: 0, m: 0, total: 0 });

export function calculate(input: CalcInput): CalcResult {
  const issues: Issue[] = [];
  const norms = new Map(input.lib.norms.map((n) => [n.code, n]));
  const prices = new Map(input.lib.prices.map((p) => [p.code, p]));
  const missing = new Map<string, Set<number>>();
  const sections: SectionResult[] = input.sections.map((sec, si) => {
    const report = (i: Omit<Issue, 'level' | 'section_index' | 'section_ref'>) => issues.push({ level: 'BLOCK', section_index: si, section_ref: sec.ref ?? null, ...i });
    const lines: LineResult[] = [];
    const used = new Map<string, number>();
    sec.lines.forEach((d, li) => {
      const base = { index: li, ref: d.ref ?? null, code: d.code ?? null, unit_price: zero(), amount: zero(), detail: [] as DetailRow[], has_norm: false, overridden: false };
      if ((d.kind ?? 'LINE') === 'HEADING') return void lines.push({ ...base, kind: 'HEADING', code: null, name: d.name ?? null, unit: null, quantity: 0, source: 'HEADING' });
      if (!finite(d.quantity) || d.quantity < 0) {
        report({ code: 'BAD_QUANTITY', line_index: li, line_ref: d.ref ?? null, message: `Dòng "${d.name ?? d.code ?? li + 1}": khối lượng phải là số không âm` });
        return void lines.push({ ...base, kind: 'LINE', name: d.name ?? null, unit: d.unit ?? null, quantity: 0, source: 'ERROR' });
      }
      const q = excelRound(d.quantity, 4);
      const norm = d.code ? norms.get(d.code) : undefined;
      const up = unitPrice(d, norms, prices, report, missing, li, si * 1_000_000 + li);
      const name = d.name ?? norm?.name ?? null;
      const unit = d.unit ?? norm?.unit ?? null;
      if (!up) return void lines.push({ ...base, kind: 'LINE', name, unit, quantity: q, source: 'ERROR', has_norm: norm != null });
      const i = excelRound(q * up.vl, 0);
      const j = excelRound(q * up.nc, 0);
      const k = excelRound(q * up.m, 0);
      lines.push({ ...base, kind: 'LINE', name, unit, quantity: q, source: up.source, unit_price: { vl: up.vl, nc: up.nc, m: up.m, total: up.vl + up.nc + up.m }, amount: { vl: i, nc: j, m: k, total: i + j + k }, detail: up.detail, has_norm: norm != null || d.consumption_override != null, overridden: up.overridden });
      for (const x of up.detail) if (x.resource_type !== 'OTHER_VL' && x.resource_type !== 'OTHER_M') used.set(x.resource_code, (used.get(x.resource_code) ?? 0) + excelRound(q * x.quantity * x.factor, 4));
    });
    const resource_summary = [...used.entries()].map(([code, qty]) => {
      const g = prices.get(code);
      return { resource_code: code, resource_type: (g?.type ?? 'VL') as ResourceType, name: g?.name ?? null, unit: g?.unit ?? null, quantity: excelRound(qty, 4), unit_price: g ? sitePrice(g) : null };
    }).sort((a, b) => (a.resource_type === b.resource_type ? a.resource_code.localeCompare(b.resource_code) : a.resource_type.localeCompare(b.resource_type)));
    return { index: si, ref: sec.ref ?? null, name: sec.name, lines, vl: 0, nc: 0, m: 0, t: 0, overhead: 0, temp_site: 0, unmeasured: 0, indirect: 0, taxable_income: 0, before_tax: 0, vat: 0, after_tax: 0, rounded_after_tax: 0, thkp: [], resource_summary };
  });
  for (const [code, set] of missing) issues.push({ level: 'BLOCK', code: 'MISSING_PRICE', resource_code: code, message: `Thiếu giá tài nguyên ${code} (${set.size} dòng dùng) trong bộ đơn giá đã chọn` });
  const missing_prices = [...missing.entries()].map(([resource_code, s]) => ({ resource_code, line_count: s.size }));

  const workType = input.work_type_code ?? null;
  const sumOf = (s: SectionResult, k: 'vl' | 'nc' | 'm') => s.lines.reduce((x, l) => x + l.amount[k], 0);
  for (const s of sections) {
    s.vl = excelRound(sumOf(s, 'vl'), 0);
    s.nc = excelRound(sumOf(s, 'nc'), 0);
    s.m = excelRound(sumOf(s, 'm'), 0);
    s.t = excelRound(s.vl + s.nc + s.m, 0);
  }
  const totalT = sections.reduce((x, s) => x + s.t, 0);
  const scale = finite(input.rate_scale_value) ? input.rate_scale_value : totalT;
  const chosen: Partial<Record<RateType, Rate | null>> = {};
  for (const type of [...REQUIRED, 'LAM_TRON_TONG'] as RateType[]) {
    const { rate, overlap } = pickRate(input.lib.rates, type, workType, scale);
    chosen[type] = rate;
    if (overlap) issues.push({ level: 'BLOCK', code: 'BAD_RATE', message: `Bộ hệ số có nhiều dòng "${RATE_LABEL[type]}" cùng chứa giá trị xét thang ${scale.toLocaleString('vi-VN')} đ (thang chồng)` });
    if (!rate && type !== 'LAM_TRON_TONG') issues.push({ level: 'BLOCK', code: 'MISSING_RATE', message: `Bộ hệ số không có dòng "${RATE_LABEL[type]}" cho thang ${scale.toLocaleString('vi-VN')} đ${workType ? ` (loại công trình ${workType})` : ''}` });
  }
  const rates_used = Object.entries(chosen).filter(([, r]) => r).map(([t, r]) => ({ rate_type: t as RateType, rate_pct: r!.value_unit === 'EXPONENT' ? null : r!.rate_value, base_code: r!.base_code ?? null, range_from: r!.range_from ?? null, range_to: r!.range_to ?? null }));
  if (issues.some((i) => i.level === 'BLOCK')) return { status: 'BLOCKED', version: CALCULATOR_VERSION, issues, missing_prices, sections, total: null, rates_used };

  const pc = (t: RateType) => percent(chosen[t]!.rate_value);
  const bs = (t: RateType) => chosen[t]!.base_code ?? 'T';
  const value = (t: RateType) => chosen[t]!.rate_value;
  const exponent = chosen.LAM_TRON_TONG?.rate_value ?? -3;
  let sumG = 0;
  let sumVat = 0;
  let sumGxd = 0;
  for (const s of sections) {
    const v = { t: s.t, nc: s.nc, vl: s.vl, m: s.m };
    s.overhead = excelRound(baseOf(bs('CHI_PHI_CHUNG'), v) * pc('CHI_PHI_CHUNG'), 0);
    s.temp_site = excelRound(baseOf(bs('NHA_TAM'), v) * pc('NHA_TAM'), 0);
    s.unmeasured = excelRound(baseOf(bs('KL_KHONG_XD'), v) * pc('KL_KHONG_XD'), 0);
    s.indirect = excelRound(s.overhead + s.temp_site + s.unmeasured, 0);
    s.taxable_income = excelRound(baseOf(bs('TNCTTT'), { ...v, gt: s.indirect }) * pc('TNCTTT'), 0);
    s.before_tax = excelRound(s.t + s.indirect + s.taxable_income, 0);
    s.vat = excelRound(baseOf(bs('GTGT'), { ...v, gt: s.indirect, g: s.before_tax }) * pc('GTGT'), 0);
    s.after_tax = excelRound(s.before_tax + s.vat, 0);
    s.rounded_after_tax = excelRound(s.after_tax, exponent);
    const f = (t: RateType, base: string) => `${base} x ${pctText(value(t))}`;
    s.thkp = [
      { code: 'VL', label: 'Chi phí vật liệu', formula: 'Theo giá xây dựng tổng hợp', rate_pct: null, base_value: null, value: s.vl },
      { code: 'NC', label: 'Chi phí nhân công', formula: 'Theo giá xây dựng tổng hợp', rate_pct: null, base_value: null, value: s.nc },
      { code: 'M', label: 'Chi phí máy thi công', formula: 'Theo giá xây dựng tổng hợp', rate_pct: null, base_value: null, value: s.m },
      { code: 'T', label: 'Cộng chi phí trực tiếp', formula: 'VL + NC + M', rate_pct: null, base_value: null, value: s.t },
      { code: 'C', label: RATE_LABEL.CHI_PHI_CHUNG, formula: f('CHI_PHI_CHUNG', bs('CHI_PHI_CHUNG')), rate_pct: value('CHI_PHI_CHUNG'), base_value: baseOf(bs('CHI_PHI_CHUNG'), v), value: s.overhead },
      { code: 'LT', label: RATE_LABEL.NHA_TAM, formula: f('NHA_TAM', bs('NHA_TAM')), rate_pct: value('NHA_TAM'), base_value: baseOf(bs('NHA_TAM'), v), value: s.temp_site },
      { code: 'TT', label: RATE_LABEL.KL_KHONG_XD, formula: f('KL_KHONG_XD', bs('KL_KHONG_XD')), rate_pct: value('KL_KHONG_XD'), base_value: baseOf(bs('KL_KHONG_XD'), v), value: s.unmeasured },
      { code: 'GT', label: 'Cộng chi phí gián tiếp', formula: '(C + LT + TT)', rate_pct: null, base_value: null, value: s.indirect },
      { code: 'TL', label: RATE_LABEL.TNCTTT, formula: bs('TNCTTT') === 'T_GT' ? `(T+GT) x ${pctText(value('TNCTTT'))}` : f('TNCTTT', bs('TNCTTT')), rate_pct: value('TNCTTT'), base_value: baseOf(bs('TNCTTT'), { ...v, gt: s.indirect }), value: s.taxable_income },
      { code: 'G', label: 'Chi phí xây dựng trước thuế', formula: '(T+GT+TL)', rate_pct: null, base_value: null, value: s.before_tax },
      { code: 'GTGT', label: RATE_LABEL.GTGT, formula: `G x ${pctText(value('GTGT'))}`, rate_pct: value('GTGT'), base_value: s.before_tax, value: s.vat },
      { code: 'Gxd', label: 'Chi phí xây dựng sau thuế', formula: 'G+GTGT', rate_pct: null, base_value: null, value: s.after_tax },
      { code: 'LAM_TRON', label: 'Làm tròn', formula: `ROUND(Gxd, ${exponent})`, rate_pct: null, base_value: null, value: s.rounded_after_tax },
    ];
    sumG += s.before_tax;
    sumVat += s.vat;
    sumGxd += excelRound(s.before_tax + s.vat, 0);
  }
  const after = excelRound(sumGxd, 0);
  const total: Totals = {
    vl: excelRound(sections.reduce((x, s) => x + s.vl, 0), 0), nc: excelRound(sections.reduce((x, s) => x + s.nc, 0), 0), m: excelRound(sections.reduce((x, s) => x + s.m, 0), 0),
    t: excelRound(totalT, 0), before_tax: excelRound(sumG, 0), vat: excelRound(sumVat, 0), after_tax: after, rounded_after_tax: excelRound(after, exponent), round_exponent: exponent, rate_scale_value: scale,
  };
  return { status: 'OK', version: CALCULATOR_VERSION, issues, missing_prices: [], sections, total, rates_used };
}
