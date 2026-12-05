/**
 * The Bắc Ninh price publications as the Khối types them (docs/02_DB/nguon-gia-bac-ninh): materials (vlxd_*), labour (nhan-cong_*) and
 * machines (ca-may_*). Each row becomes a resource price with the code G8 uses, so norms find it; rows that cannot are reported by line.
 */
export interface PriceImportRow { code: string; type: 'VL' | 'NC' | 'M'; name: string; unit: string; basePrice: number; sourceRef: string; reviewNote: string }
export interface ImportResult { rows: PriceImportRow[]; errors: { line: number; message: string }[]; skipped: number }

/** RFC 4180 lines with quoted commas, as the files are written. */
export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x !== '')) out.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x !== '')) out.push(row);
  return out;
}

const GROUP: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4 };

/** «3,5/7 nhóm II» → N2.35, the code G8 gives labour of grade 3,5 in group II. */
export const labourCode = (group: string, grade: string) => {
  const g = GROUP[group.trim()];
  const a = Number(grade.split('/')[0]!.replace(',', '.'));
  return g && Number.isFinite(a) ? `N${g}.${Math.round(a * 10)}` : null;
};

/**
 * `kind` picks the format; `region` (II, III, IV) keeps the rows of one zone for labour and machines; `period` names material
 * codes that have no G8 match («BN<yymm>-<n>»).
 */
export function importPrices(text: string, kind: 'VL' | 'NC' | 'M', opts: { region?: string; period?: string } = {}): ImportResult {
  const rows = parseCsv(text.replace(/^﻿/, ''));
  const head = (rows.shift() ?? []).map((h) => h.trim());
  const col = (name: string) => head.indexOf(name);
  const need = kind === 'VL' ? ['ten_vat_tu', 'don_vi', 'gia_chua_vat'] : kind === 'NC' ? ['nhom', 'bac', 'vung', 'don_vi', 'don_gia'] : ['ma_hieu', 'ten_may', 'vung', 'don_vi', 'gia_ca_may'];
  const missingCols = need.filter((n) => col(n) < 0);
  if (missingCols.length) return { rows: [], errors: [{ line: 1, message: `Thiếu cột: ${missingCols.join(', ')}` }], skipped: 0 };
  const out: PriceImportRow[] = [];
  const errors: ImportResult['errors'] = [];
  let skipped = 0;
  let own = 0;
  const yymm = (opts.period ?? '').replace(/^(\d{2})(\d{2})-(\d{2}).*/, '$2$3');
  rows.forEach((r, i) => {
    const line = i + 2;
    const get = (n: string) => (col(n) >= 0 ? (r[col(n)] ?? '').trim() : '');
    if (kind !== 'VL' && opts.region && get('vung') !== opts.region) { skipped++; return; }
    const price = Number((kind === 'VL' ? get('gia_chua_vat') : kind === 'NC' ? get('don_gia') : get('gia_ca_may')).replace(/\s/g, ''));
    if (!Number.isFinite(price) || price <= 0) return void errors.push({ line, message: 'Giá không phải số dương' });
    if (kind === 'VL') {
      const name = [get('ten_vat_tu'), get('quy_cach')].filter(Boolean).join(' ');
      const codes = get('ma_g8_de_xuat').split('|').map((x) => x.trim()).filter(Boolean);
      const base = { type: 'VL' as const, name, unit: get('don_vi'), basePrice: price, sourceRef: `${get('stt_pdf')}${get('ben_bai_hoac_nsx') ? ` · ${get('ben_bai_hoac_nsx')}` : ''}`, reviewNote: get('do_chac_chan') && get('do_chac_chan') !== 'cao' ? `Độ chắc chắn ${get('do_chac_chan')}` : '' };
      if (!codes.length) codes.push(`BN${yymm || '0000'}-${++own}`);
      for (const code of codes) out.push({ ...base, code });
    } else if (kind === 'NC') {
      const code = labourCode(get('nhom'), get('bac'));
      if (!code) return void errors.push({ line, message: `Không đổi được nhóm «${get('nhom')}», bậc «${get('bac')}» sang mã G8` });
      out.push({ code, type: 'NC', name: get('ten_goc') || `Nhân công ${get('bac')} nhóm ${get('nhom')}`, unit: get('don_vi'), basePrice: price, sourceRef: `trang ${get('trang_pdf')}`, reviewNote: '' });
    } else {
      const code = get('ma_hieu');
      if (!/^M\d{3}\.\d{4}$/.test(code)) return void errors.push({ line, message: `Mã máy «${code}» không đúng dạng M101.0104` });
      out.push({ code, type: 'M', name: get('ten_may'), unit: get('don_vi'), basePrice: price, sourceRef: `trang ${get('trang_pdf')}`, reviewNote: get('kiem_dang_thuc') && get('kiem_dang_thuc') !== 'OK' ? 'Tổng thành phần lệch giá in 1 đồng' : '' });
    }
  });
  const seen = new Map<string, number>();
  for (const [i, r] of out.entries()) {
    if (seen.has(r.code)) errors.push({ line: 0, message: `Mã ${r.code} trùng ở dòng ${seen.get(r.code)! + 1} và ${i + 1} của kết quả` });
    else seen.set(r.code, i);
  }
  return { rows: out.filter((r, i) => seen.get(r.code) === i), errors, skipped };
}
