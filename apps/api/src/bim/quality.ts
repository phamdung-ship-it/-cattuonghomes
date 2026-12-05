/**
 * The quantity summary and the model quality report (S84 CL-01…15) of one read, ported from the Khối's SQL
 * (design.fn_bim_read_finish, design.fn_bim_quality_eval). Pure, so the same figures come out in tests.
 * Aggregate elements (n_parts > 0: the numbers sit on their parts) leave the denominators of CL-03, 06 and 10.
 */

export interface QElement {
  stepId: number; globalId: string; typeNo: number; storeyNo: number | null; name: string | null; revitId: string | null; nParts: number; hasRep: boolean;
  materials: unknown[]; mainMaterial: string | null; volume: number | null; surfaceArea: number | null; topArea: number | null; faceArea: number | null;
  bottomArea: number | null; sideArea: number | null; length: number | null; dz: number | null; geomValid: boolean; outsideFrame: boolean | null;
  qtySource: string; closed: boolean; geomError: string | null;
}
export interface QType { no: number; ifcClass: string; family: string; typeName: string }
export interface QStorey { no: number; name: string; elevation: number | null; elementCount: number }
export interface QRule { code: string; sortOrder: number; name: string; operator: string; threshold: number | null; severity: string; info: boolean; recommendation: string }
export interface QRead { ifcSchema: string; mvd: string; lengthUnit: string; nElements: number; nClosed: number }

export interface SummaryRow {
  rowNo: number; typeNo: number; storeyNo: number | null; material: string; elements: number;
  volume: number | null; surfaceArea: number | null; topArea: number | null; faceArea: number | null; bottomArea: number | null; sideArea: number | null; length: number | null;
  nModel: number; nGeom: number; nCount: number; nNone: number;
}

const add = (a: number | null, b: number | null) => (b == null ? a : (a ?? 0) + b);

/** Type × storey × main material; SQL sum semantics: a column with no number stays empty. */
export function summarise(els: QElement[]): SummaryRow[] {
  const groups = new Map<string, Omit<SummaryRow, 'rowNo'>>();
  for (const e of els) {
    const key = `${e.typeNo}\u0000${e.storeyNo ?? -1}\u0000${e.mainMaterial ?? ''}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { typeNo: e.typeNo, storeyNo: e.storeyNo, material: e.mainMaterial ?? '', elements: 0, volume: null, surfaceArea: null, topArea: null, faceArea: null, bottomArea: null, sideArea: null, length: null, nModel: 0, nGeom: 0, nCount: 0, nNone: 0 }));
    g.elements++;
    g.volume = add(g.volume, e.volume); g.surfaceArea = add(g.surfaceArea, e.surfaceArea); g.topArea = add(g.topArea, e.topArea); g.faceArea = add(g.faceArea, e.faceArea);
    g.bottomArea = add(g.bottomArea, e.bottomArea); g.sideArea = add(g.sideArea, e.sideArea); g.length = add(g.length, e.length);
    if (e.qtySource === 'MODEL') g.nModel++; else if (e.qtySource === 'GEOM') g.nGeom++; else if (e.qtySource === 'COUNT') g.nCount++; else g.nNone++;
  }
  return [...groups.values()]
    .sort((a, b) => a.typeNo - b.typeNo || (a.storeyNo ?? -1) - (b.storeyNo ?? -1) || (a.material < b.material ? -1 : a.material > b.material ? 1 : 0))
    .map((g, i) => ({ rowNo: i + 1, ...g }));
}

export interface QualityItem {
  code: string; result: 'PASS' | 'FAIL' | 'NO_DATA'; info: boolean; severity: string; numerator: number | null; denominator: number | null; pct: number | null;
  description: string; recommendation: string; examples: { stepId: number; globalId: string; revitId: string | null; name: string | null; ifcClass: string; storey: string | null }[]; exampleTotal: number;
}

const DISCIPLINE_CLASSES: Record<string, string[]> = {
  KIEN_TRUC: ['IfcWall%', 'IfcDoor', 'IfcWindow', 'IfcCovering', 'IfcCurtainWall', 'IfcRailing', 'IfcStair%', 'IfcRoof', 'IfcPlate', 'IfcMember'],
  KET_CAU: ['IfcColumn', 'IfcBeam', 'IfcSlab', 'IfcFooting', 'IfcPile'],
};
const MEP = ['IfcFlow%', 'IfcDistribution%', 'IfcEnergyConversionDevice', 'IfcCableCarrier%', 'IfcPipe%', 'IfcDuct%', 'IfcAirTerminal%'];
const MEP_DISCIPLINES = ['DIEN', 'CAP_THOAT_NUOC', 'PCCC', 'THONG_GIO_DHKK', 'HTKT'];
const like = (cls: string, p: string) => (p.endsWith('%') ? cls.startsWith(p.slice(0, -1)) : cls === p);
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
const fmt = (x: number, d = 1) => x.toFixed(d).replace('.', ',');

export function evaluate(input: { read: QRead; disciplines: string[]; rules: QRule[]; elements: QElement[]; types: QType[]; storeys: QStorey[] }): QualityItem[] {
  const { read, elements: els, rules } = input;
  const type = new Map(input.types.map((t) => [t.no, t]));
  const storeyName = new Map(input.storeys.map((s) => [s.no, s.name]));
  const cls = (e: QElement) => type.get(e.typeNo)?.ifcClass ?? '';
  const classes = input.disciplines.flatMap((d) => DISCIPLINE_CLASSES[d] ?? []).concat(input.disciplines.some((d) => MEP_DISCIPLINES.includes(d)) ? MEP : []);
  const dupGuids = (() => { const c = new Map<string, number>(); for (const e of els) c.set(e.globalId, (c.get(e.globalId) ?? 0) + 1); return new Set([...c].filter(([, n]) => n > 1).map(([g]) => g)); })();
  const scope: Record<string, [(e: QElement) => boolean, (e: QElement) => boolean]> = {
    'CL-03': [(e) => e.nParts === 0, (e) => e.qtySource !== 'MODEL'],
    'CL-04': [() => true, (e) => e.storeyNo == null],
    'CL-06': [(e) => e.nParts === 0 && ['IfcWall', 'IfcWallStandardCase', 'IfcSlab', 'IfcColumn', 'IfcBeam', 'IfcRoof'].includes(cls(e)), (e) => e.materials.length === 0],
    'CL-07': [() => true, (e) => cls(e) === 'IfcBuildingElementProxy'],
    'CL-08': [() => true, (e) => e.revitId == null],
    'CL-09': [() => true, (e) => dupGuids.has(e.globalId)],
    'CL-10': [(e) => !e.closed && e.nParts === 0 && e.hasRep, (e) => e.geomError != null || e.volume == null || e.volume <= 0],
    'CL-12': [() => true, (e) => !classes.some((p) => like(cls(e), p))],
  };
  const out: QualityItem[] = [];
  for (const ru of [...rules].sort((a, b) => a.sortOrder - b.sortOrder)) {
    let den = 0;
    let badN = 0;
    let desc: string | null = null;
    let missing: string | null = null;
    let examples: QualityItem['examples'] = [];
    let exampleTotal = 0;
    const pick = (where: (e: QElement) => boolean) => {
      const hit = els.filter(where).sort((a, b) => a.stepId - b.stepId);
      exampleTotal = hit.length;
      examples = hit.slice(0, 20).map((e) => ({ stepId: e.stepId, globalId: e.globalId, revitId: e.revitId, name: e.name, ifcClass: cls(e), storey: e.storeyNo == null ? null : storeyName.get(e.storeyNo) ?? null }));
    };
    const s = ru.code === 'CL-12' && !classes.length ? null : scope[ru.code];
    if (ru.code === 'CL-12' && !classes.length) missing = 'bộ môn khai báo chưa có danh sách lớp IFC đặc trưng';
    switch (ru.code) {
      case 'CL-01':
        den = 1; badN = ['IFC2X3', 'IFC4', 'IFC4X3'].includes(read.ifcSchema) ? 0 : 1;
        desc = `Lược đồ IFC ${read.ifcSchema || '[chưa có]'}${read.mvd ? `; khung nhìn ${read.mvd}` : ''}.`;
        break;
      case 'CL-02': {
        const u = read.lengthUnit || '[chưa có]';
        den = 1; badN = u.toLowerCase() === 'mm' ? 0 : 1;
        desc = `Đơn vị dài của mô hình: ${u}${badN ? ' (yêu cầu mm)' : ''}.`;
        break;
      }
      case 'CL-05': {
        const st = [...input.storeys].sort((a, b) => a.no - b.no);
        den = st.length;
        const empty = st.filter((x) => x.elementCount === 0);
        const notRising = st.filter((x, i) => x.elevation == null || (i > 0 && st[i - 1]!.elevation != null && x.elevation <= st[i - 1]!.elevation!)).length;
        badN = st.length - new Set(st.map((x) => x.name)).size + empty.length + notRising;
        desc = `${den} tầng; ${badN} lỗi (tên trùng, tầng không cấu kiện, cao độ không tăng dần)${empty.length ? `; tầng không cấu kiện: ${empty.slice(0, 10).map((x) => x.name).join(', ')}` : ''}.`;
        break;
      }
      case 'CL-11':
        den = read.nElements; badN = read.nClosed;
        desc = `${read.nClosed} khối kín (cửa, thiết bị…) — chỉ dùng số lượng, không dùng thể tích, diện tích.`;
        break;
      case 'CL-13':
        den = read.nElements; badN = els.filter((e) => cls(e) === 'IfcReinforcingBar').length;
        desc = badN === 0 ? 'Mô hình không có cốt thép — khối lượng thép lấy theo hàm lượng (kg/m³) từ thuyết minh kết cấu, nhập ở dòng bổ sung có ghi nguồn.' : `${badN} thanh cốt thép dựng trong mô hình.`;
        break;
      case 'CL-14': {
        const piles = els.filter((e) => { const t = type.get(e.typeNo); const f = (t?.family ?? '').toLowerCase(); return t?.ifcClass === 'IfcPile' || /pile|cọc|coc/.test(f) || /pile/.test((t?.typeName ?? '').toLowerCase()); });
        den = read.nElements; badN = piles.length;
        const h = Math.max(0, ...piles.map((e) => e.dz ?? 0));
        desc = badN === 0 ? 'Không nhận ra cấu kiện cọc trong mô hình.' : `${badN} cấu kiện nhận ra là cọc (theo tên); chiều cao lớn nhất trong mô hình ${fmt(h, 2)} m — chiều dài cọc thật nhập tay (dòng bổ sung có ghi nguồn).`;
        break;
      }
      case 'CL-15':
        badN = els.filter((e) => e.outsideFrame === true).length; den = els.filter((e) => e.outsideFrame != null).length;
        desc = den === 0 ? 'Không đủ cột để dựng khung nhà — chưa xác định cấu kiện ngoài khung.' : `${badN} cấu kiện nằm ngoài khung nhà (hộp bao các cột, nới 0,5 m), ví dụ bể ngầm, bể phốt — tên tầng IFC không đủ để ghép; quy tắc ghép nên dùng thêm vị trí.`;
        break;
      default:
        if (!s && !missing) missing = 'mục kiểm chưa có cách tính';
    }
    if (s) {
      const [inScope, isBad] = s;
      for (const e of els) if (inScope(e)) { den++; if (isBad(e)) badN++; }
      pick((e) => inScope(e) && isBad(e));
    }
    let result: QualityItem['result'];
    let numerator: number | null;
    let pct: number | null;
    if (missing) { result = 'NO_DATA'; desc = `Chưa tính được: ${missing}.`; numerator = null; pct = null; }
    else if (ru.operator === 'ALWAYS') { result = 'PASS'; numerator = badN; pct = den > 0 ? r4((badN * 100) / den) : null; }
    else if (ru.operator === 'SCHEMA' || ru.operator === 'MM') { result = badN === 0 ? 'PASS' : 'FAIL'; numerator = 1 - badN; pct = null; }
    else if (ru.operator === 'EQ0') { result = badN === 0 ? 'PASS' : 'FAIL'; numerator = badN; pct = den > 0 ? r4((badN * 100) / den) : null; }
    else if (den === 0) { result = 'NO_DATA'; numerator = null; pct = null; desc ??= 'Không có cấu kiện thuộc phạm vi kiểm của mục này.'; }
    else if (ru.operator === 'GE') { numerator = den - badN; pct = r4(((den - badN) * 100) / den); result = pct >= (ru.threshold ?? 0) ? 'PASS' : 'FAIL'; }
    else { numerator = badN; pct = r4((badN * 100) / den); result = pct <= (ru.threshold ?? 0) ? 'PASS' : 'FAIL'; }
    if (desc == null) {
      const p = fmt(pct ?? 0);
      desc = {
        'CL-03': numerator === 0 ? 'Mô hình không có bộ khối lượng; khối lượng tính từ hình học (đã trừ lỗ mở) — đề nghị tư vấn xuất lại có Base Quantities.' : `${numerator}/${den} cấu kiện (${p}%) có khối lượng sẵn trong mô hình; phần còn lại tính từ hình học.`,
        'CL-04': `${numerator}/${den} cấu kiện (${p}%) gắn tầng.`,
        'CL-06': `${numerator}/${den} cấu kiện chính (tường, sàn, cột, dầm, mái) có vật liệu (${p}%).`,
        'CL-07': `${badN} cấu kiện chung chung (Proxy) trên ${den} cấu kiện (${p}%).`,
        'CL-08': `${numerator}/${den} cấu kiện có mã phần tử Revit để truy vết (${p}%).`,
        'CL-09': badN === 0 ? 'Không có GlobalId trùng.' : `${badN} cấu kiện có GlobalId trùng với cấu kiện khác.`,
        'CL-10': `${badN}/${den} cấu kiện (không tính khối kín, cấu kiện gộp) không tính được hình học, thể tích ≤ 0 hoặc hình học không hợp lệ (thể tích lớn hơn hộp bao) — chỉ dùng số lượng và kích thước (${fmt(pct ?? 0, 3)}%).`,
        'CL-12': `${numerator}/${den} cấu kiện thuộc lớp đặc trưng của bộ môn khai báo (${p}%).`,
      }[ru.code] ?? ru.name;
    }
    out.push({ code: ru.code, result, info: ru.info, severity: result === 'FAIL' ? ru.severity : '', numerator, denominator: den, pct, description: desc.slice(0, 1000), recommendation: result === 'FAIL' ? ru.recommendation.slice(0, 500) : '', examples, exampleTotal });
  }
  return out;
}
