import { strToU8, zipSync } from 'fflate';

/**
 * The Khối's «In bộ hồ sơ» engine, ported from their app (kinh-doanh/server/ho-so.js): pick the building templates of a
 * unit, fill their `{field}` / `{=expression}` placeholders, lay the pages out as their Excel page setup says, and pack
 * the same pages into a Word file.
 */

export const DOTS = '…………………';
export type Bo = 'hdmb' | 'vay' | 'hoan_thien' | 'thue' | 'so_hong';
export const BO_LABEL: Record<Bo, string> = { hdmb: 'HĐ mua bán', vay: 'HĐ vay', hoan_thien: 'HĐ hoàn thiện căn hộ', thue: 'HĐ thuê', so_hong: 'Sổ hồng' };

export interface Filled { map: Record<string, string>; nums: Record<string, number | null> }
export interface Tpl { code: string; name: string; kind: string; bo: string | null; scope: string; bedrooms: number | null; content: string }

const DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
function read3(n: number, full: boolean) {
  const h = Math.floor(n / 100), t = Math.floor((n % 100) / 10), u = n % 10, out: string[] = [];
  if (h || full) out.push(DIGITS[h]!, 'trăm');
  if (t > 1) out.push(DIGITS[t]!, 'mươi');
  else if (t === 1) out.push('mười');
  else if ((h || full) && u) out.push('linh');
  if (u) out.push(t > 1 && u === 1 ? 'mốt' : t >= 1 && u === 5 ? 'lăm' : t > 1 && u === 4 ? 'tư' : DIGITS[u]!);
  return out.join(' ');
}

/** «Một tỷ hai trăm triệu đồng»; 0 is «Không đồng», which is a value, not a gap. */
export function moneyWords(v: number): string {
  let n = Math.round(Number(v) || 0);
  if (!n) return 'Không đồng';
  if (n < 0) { const w = moneyWords(-n); return `Âm ${w[0]!.toLowerCase()}${w.slice(1)}`; }
  const scales = ['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ', 'triệu tỷ'], groups: number[] = [];
  while (n > 0) { groups.push(n % 1000); n = Math.floor(n / 1000); }
  const parts: string[] = [];
  for (let g = groups.length - 1; g >= 0; g--) if (groups[g]) parts.push(read3(groups[g]!, g < groups.length - 1), scales[g]!);
  const s = parts.filter(Boolean).join(' ');
  return `${s[0]!.toUpperCase()}${s.slice(1)} đồng`;
}

/** Their signed contracts write 787,365,000: commas between thousands. */
export const fmtMoney = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

type Val = number | { chu: number };
/** `{=…}`: numbers, number fields, + - * / ( ), round(x, n), chu(x) for words, or(a, b) = b when a has no data. No eval. */
export function evalExpr(src: string, nums: Record<string, number | null>, miss: Set<string>): Val {
  let gaps = miss;
  const t = src.match(/\d+(?:\.\d+)?|[a-z_][a-z_0-9]*|[-+*/(),]/gi) ?? [];
  let i = 0;
  const peek = () => t[i], take = () => t[i++];
  const num = (v: Val) => (typeof v === 'number' ? v : v.chu);
  const atom = (): Val => {
    const x = take();
    if (x === undefined) throw new Error('end');
    if (x === '(') { const v = add(); take(); return v; }
    if (x === '-') return -num(atom());
    if (x === '+') return atom();
    if (/^\d/.test(x)) return Number(x);
    if (peek() === '(') {
      take();
      if (x === 'or') {
        const outer = gaps;
        gaps = new Set();
        const first = add(), bad = gaps.size > 0;
        gaps = bad ? outer : new Set();
        take();
        const second = add();
        gaps = outer;
        take();
        return bad ? second : first;
      }
      const a = [num(add())];
      while (peek() === ',') { take(); a.push(num(add())); }
      take();
      if (x === 'round') { const f = 10 ** (a[1] ?? 0); return Math.round(a[0]! * f) / f; }
      if (x === 'chu') return { chu: a[0]! };
      throw new Error(`function ${x}`);
    }
    const v = nums[x];
    if (v === null || v === undefined) { gaps.add(x); return 0; }
    return v;
  };
  const mul = (): Val => { const first = atom(); if (peek() !== '*' && peek() !== '/') return first; let v = num(first); while (peek() === '*' || peek() === '/') { const o = take(), b = num(atom()); v = o === '*' ? v * b : v / b; } return v; };
  const add = (): Val => {
    const first = mul();
    if (peek() !== '+' && peek() !== '-') return first;
    let v = num(first);
    while (peek() === '+' || peek() === '-') { const o = take(), b = num(mul()); v = o === '+' ? v + b : v - b; }
    return v;
  };
  return add();
}

/** Left blank on purpose for a pen to fill (their NO_MISS): printed as dots, never reported missing. */
const NO_MISS = new Set(['cccd_dai_dien', 'tien_vay_bs', 'gh_thang', 'sh_hoa_don1', 'sh_hoa_don2', 'sh_hoa_don3', 'sh_lptb_so_tb', 'sh_lptb_ngay_tb', 'sh_lptb_han', 'sh_lptb_ngay_nop', 'sh_lptb_chung_tu']);
const SHORT = new Set(['dot', 'tang', 'tang2', 'can_so', 'toa', 'so_can4', 'can_so4', 'toa_ky']);

/** The value of `{key}`, with `_chu` (money in words) and `_hoa` (upper case) read off the base field when not set. */
function lookup(k: string, D: Filled): string | null | undefined {
  if (k in D.map) return D.map[k];
  const m = /^(.*)_(chu|hoa)$/.exec(k);
  if (!m) return undefined;
  const [, base, mod] = m as unknown as [string, string, string];
  if (mod === 'chu' && base in D.nums) { const n = D.nums[base]; return n === null || n === undefined ? '' : moneyWords(n); }
  if (mod === 'hoa' && base in D.map) return D.map[base]!.toUpperCase();
  return undefined;
}

/** Fills a template; every field without data is printed as dots and added to `miss` (their missOf), so nothing is blank silently. */
export function merge(content: string, D: Filled, miss = new Set<string>()): string {
  return content.replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\{=([^{}]+)\}/g, (all, ex: string) => {
      const loc = new Set<string>();
      let v: Val;
      try { v = evalExpr(ex, D.nums, loc); } catch { return all; }
      loc.forEach((k) => miss.add(k));
      if (loc.size) return DOTS;
      return typeof v === 'object' ? esc(moneyWords(Math.round(v.chu))) : esc(fmtMoney(v));
    })
    .replace(/\{(\w+)(?:\|([^{}<]*))?\}/g, (_all, k: string, def: string | undefined) => {
      const v = lookup(k, D);
      if (v === undefined || v === null || v === '') {
        if (def !== undefined) return esc(def);
        if (!NO_MISS.has(k)) miss.add(k.replace(/_(chu|hoa)$/, ''));
        if (k.startsWith('ban_ve_')) return '<p style="text-align:center;font-style:italic">(Chưa có bản vẽ cho căn này)</p>';
        return SHORT.has(k) ? '……' : DOTS;
      }
      return k.startsWith('ban_ve_') ? v : esc(v);
    });
}

/** CTS-K-MB-02 / TNS-MB-14 / CTS-VAY-01 → MB-02 / MB-14 / VAY-01: the kind of document whatever building it is drawn for. */
export const tplKey = (code: string) => code.replace(/^[A-Z0-9]+-(?:[A-Z][A-Z0-9]?-)?(?=(?:MB|VAY|HT|SH|THUE|TLV|BG|TLMB)-\d)/i, '').replace(/-(DEFG|HIJ|DE|FG)$/, '');

export interface Place { project: string; block: string; bedrooms: number | null }
const norm = (s: string) => s.toUpperCase().replace(/[.\s]/g, '');
export const scopeKeys = (scope: string) => scope.split(/[,;\s]+/).map(norm).filter(Boolean);
/** Their unit codes start with their project code (CTS-K-0201); our blocks may drop the dot theirs carry (OTM4 / OTM.4). */
export const placeOf = (u: { code: string; block: string; bedrooms: number | null }): Place => ({ project: norm(u.code.split('-')[0] ?? ''), block: norm(u.block), bedrooms: u.bedrooms });

/** 2 the unit's building, 1 its project, 0 every project, -1 another project or building. */
export function fitLevel(t: Pick<Tpl, 'scope' | 'bedrooms'>, p: Place): number {
  if (t.bedrooms && p.bedrooms && t.bedrooms !== p.bedrooms) return -1;
  const ks = scopeKeys(t.scope);
  if (!ks.length) return 0;
  if (p.project && p.block && (ks.includes(`${p.project}-${p.block}`) || ks.includes(p.block))) return 2;
  if (p.project && ks.includes(p.project)) return 1;
  return -1;
}

/** The pink-book papers come in variants: one owner, a couple on one household book or on two, and three loan cases. */
const ownerVariant = (name: string) => {
  const n = name.normalize('NFC').toLowerCase();
  if (/khác\s*khẩu/.test(n)) return '2k';
  if (/cùng\s*khẩu/.test(n)) return '2c';
  if (/0?2\s*người|vợ\s*chồng/.test(n)) return '2';
  if (/0?1\s*người/.test(n)) return '1';
  return null;
};
const loanVariant = (name: string) => {
  const n = name.normalize('NFC').toLowerCase();
  if (!/bàn giao sổ/.test(n)) return null;
  if (/2\s*bên/.test(n)) return 'none';
  if (/chính sách|nhcs/.test(n)) return 'nhcs';
  if (/3\s*bên/.test(n)) return 'bank';
  return null;
};
export interface Owners { count: 1 | 2; apartBooks: boolean; loan: 'none' | 'bank' | 'nhcs' | null }

const ORDER = [/đồng ý xử lý dữ liệu/i, /^(?!.*(phụ lục|thanh l[ýy])).*hợp đồng.*mua bán/i, /phụ lục.*(hợp đồng|hđmb)|bản vẽ|mặt bằng/i, /thông báo.*(thu|nộp) tiền/i, /thông báo.*bàn giao/i,
  /^(?!.*(phụ lục|thanh l[ýy])).*biên bản.*bàn giao/i, /phụ lục.*biên bản/i, /giao nhận/i, /cháy nổ/i, /^(?!.*thanh l[ýy]).*(hoàn thiện|nội thất)/i, /trả lại/i, /thanh l[ýyuú]/i];
const rank = (name: string) => { const i = ORDER.findIndex((r) => r.test(name.normalize('NFC'))); return i < 0 ? ORDER.length : i; };
/** In the order a sale runs: consent, contract, its appendices, notices, handover, finishing, liquidation. */
export const byDealOrder = (a: { name: string; code: string }, b: { name: string; code: string }) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name, 'vi') || a.code.localeCompare(b.code);

/** The templates that apply to a unit: the closest scope wins per kind of document, pink-book variants by owners and loan. */
export function unitTemplates<T extends Tpl>(all: T[], p: Place, owners: Owners): T[] {
  const fit = all.filter((t) => t.bo && fitLevel(t, p) >= 0);
  const best = new Map<string, number>();
  for (const t of fit) { const k = tplKey(t.code).toUpperCase(); best.set(k, Math.max(best.get(k) ?? -1, fitLevel(t, p))); }
  return fit.filter((t) => fitLevel(t, p) >= best.get(tplKey(t.code).toUpperCase())!)
    .filter((t) => {
      if (t.bo !== 'so_hong') return true;
      const v = ownerVariant(t.name), l = loanVariant(t.name);
      const ownersOk = !v || (v === '1' ? owners.count === 1 : v === '2' ? owners.count === 2 : owners.count === 2 && (v === '2k') === owners.apartBooks);
      return ownersOk && (!l || !owners.loan || l === owners.loan);
    })
    .sort(byDealOrder);
}

const ANNEX = (k: string) => /^MB-02-/.test(k) || k === 'MB-03';
/** A document printed right after its main one, in the same file: HĐMB appendices, the handover warranty appendix, the lease drawing. */
export const parentOf = (k: string) => (ANNEX(k) ? 'MB-02' : k === 'MB-08' ? 'MB-07' : /^THUE-01-/.test(k) ? 'THUE-01' : null);
/** Hidden from the pick list: it comes along with its main document. */
export const rides = (t: Tpl, list: Tpl[]) => { const p = parentOf(tplKey(t.code)); return !!p && list.some((x) => tplKey(x.code) === p); };

export function withAnnex<T extends Tpl>(pick: T[], all: T[]): T[] {
  let picked = pick;
  if (picked.some((t) => tplKey(t.code) === 'MB-02')) {
    const add = all.filter((t) => ANNEX(tplKey(t.code)) && !picked.includes(t));
    if (add.length) picked = [...picked, ...add].map((t, i) => [t, i] as const).sort((a, b) => tplKey(a[0].code).localeCompare(tplKey(b[0].code)) || a[1] - b[1]).map((x) => x[0]);
  }
  const out: T[] = [];
  for (const t of picked) {
    const k = tplKey(t.code), p = parentOf(k);
    if (p && p !== 'MB-02' && picked.some((x) => tplKey(x.code) === p)) continue;
    if (!out.includes(t)) out.push(t);
    if (k !== 'MB-02') for (const a of [...picked, ...all]) if (parentOf(tplKey(a.code)) === k && !out.includes(a)) out.push(a);
  }
  return out;
}

export interface Stage { spa: boolean; handedOver: boolean; titled: boolean; finish: boolean; lease: boolean }
/** The set to suggest from what the unit has reached; any other set can still be printed. */
export function stageOf(s: Stage): Bo {
  if (s.spa && s.handedOver && s.titled) return 'so_hong';
  if (s.spa) return 'hdmb';
  if (s.finish) return 'hoan_thien';
  if (s.lease) return 'thue';
  return 'hdmb';
}

const isHdSet = (codes: string[]) => codes.some((c) => tplKey(c) === 'MB-02') && codes.every((c) => tplKey(c) === 'MB-02' || ANNEX(tplKey(c)));

const BASE_CSS = `@page{size:A4;margin:20mm 15mm 20mm 30mm} body{font:13pt/1.2 "Times New Roman",serif;color:#000;max-width:165mm;margin:auto;text-align:justify}
table.xl{width:100%;border-collapse:collapse;table-layout:fixed} table.xl td{padding:3pt 2pt;vertical-align:top;overflow-wrap:break-word}
.wd p{margin:0 0 4pt} table.bd{width:100%;border-collapse:collapse;margin:4pt 0} table.bd td{border:1px solid #000;padding:2pt 4pt;vertical-align:top} table.bd p{margin:0}
section.hs + section.hs{page-break-before:always;break-before:page} .hs-t{font:600 12px system-ui;color:#5b6b7f;margin:18px 0 6px}
@page bv{size:A4 portrait;margin:8mm 8mm} .bv-page{page:bv} .bv-img{display:block;margin:0 auto;max-width:100%;max-height:280mm}
@media print{.hs-t{display:none} body{max-width:none;margin:0 !important;width:165mm} .bv-page{width:194mm}}`;
/** HĐMB with its appendices: the margins of the contract the sales office signs (top 17, right 12, bottom 15, left 19.5 mm). */
const HD_CSS = '@page{margin:17mm 12mm 15mm 19.5mm} body{font-size:12pt;line-height:1.15;max-width:178.5mm} table.xl td{padding:4pt 2pt} @media print{body{max-width:none;width:178.5mm}}';
/** Page setup per document kind, measured from their building I Excel files: margins t r b l (mm), print width (mm), font (pt), centred, zoom, row height (pt). */
const LAYOUT: Record<string, [number, number, number, number, number, number, number, number, number]> = {
  'MB-02': [11, 7, 7, 10, 177.8, 11.25, 1, 0.75, 21], 'MB-04': [19, 17.8, 19, 17.8, 166.6, 11.2, 0, 0.8, 19.8], 'MB-07': [19, 12.7, 19, 20.3, 160.8, 11.96, 0, 0.92, 16.8],
  'MB-08': [10, 10, 10, 15, 185, 13, 0, 1.0, 22.2], 'MB-09': [15, 15, 15, 18, 166.7, 10.88, 0, 0.87, 22.8], 'MB-10': [15, 15, 15, 18, 166.7, 10.88, 0, 0.87, 22.8],
  'MB-11': [10, 10, 10, 18, 173.5, 11.76, 0, 0.84, 18], 'MB-12': [19, 17.8, 19, 17.8, 165.2, 11.4, 0, 0.76, 19.2], 'MB-13': [19, 17.8, 19, 17.8, 165.2, 11.4, 0, 0.76, 19.2],
  'MB-14': [19, 17.8, 19, 17.8, 164.9, 11.4, 0, 0.76, 19.2], 'MB-15': [19, 17.8, 19, 17.8, 165.8, 11.2, 0, 0.7, 25.2], 'MB-16': [19, 17.8, 19, 17.8, 165.3, 12, 0, 0.75, 25.2],
  'HT-01': [20, 10, 0, 23, 156.8, 11.4, 0, 0.95, 15.6], 'HT-02': [19, 17.8, 19, 17.8, 164.1, 12, 0, 0.8, 19.2], 'HT-03': [19, 17.8, 19, 17.8, 165.3, 11.55, 0, 0.77, 19.2],
};
function layoutCss(codes: string[], hd: boolean) {
  const ks = [...new Set(codes.map(tplKey))].filter((k) => LAYOUT[k]);
  if (!ks.length) return '';
  const only = ks.length === 1 && new Set(codes.map(tplKey)).size === 1;
  return ks.map((k) => {
    const [t, r, b, l, w, f, c, zx, h] = LAYOUT[k]!, B = hd ? 12 : 13, z = +(f / B).toFixed(4), n = k.replace('-', ''), sel = `section.hs[data-code$="-${k}"]`;
    const ml = c ? Math.max(0, (210 - l - r - w) / 2) : 0;
    return `@page i${n}{size:A4;margin:${t}mm ${r}mm ${b}mm ${l}mm} ${only ? `@page{size:A4;margin:${t}mm ${r}mm ${b}mm ${l}mm}` : ''}
${sel}{page:i${n};zoom:${z};font-size:${B}pt;width:${(w / z).toFixed(2)}mm !important;max-width:none !important;margin-left:${(ml / z).toFixed(2)}mm}
${sel} table.xl td{padding:1pt 2pt;vertical-align:bottom} ${sel} table.xl tr{height:${((h * zx) / z).toFixed(1)}pt}`;
  }).join(' ') + ` body{max-width:${Math.max(...ks.map((k) => LAYOUT[k]![4]))}mm} @media print{body{width:auto !important;max-width:none !important}}`;
}

/** Templates converted from Excel carry their page setup: `<div class="xlx" data-pg="top,right,bottom,left,centred,width[,pageW,pageH]">` in pt. */
const XL_PG = /<div class="xlx" data-pg="([\d.,]+)"/, A4W = 595.28, A4H = 841.89;
function xlPg(html: string) {
  const m = XL_PG.exec(html);
  if (!m) return null;
  const v = m[1]!.split(',').map(Number);
  let [t = 0, r = 0, b = 0, l = 0] = v;
  const c = v[4] ?? 0, w = v[5] ?? 0;
  let PW = v[6] ?? A4W, PH = v[7] ?? A4H;
  // A Letter page prints on A4 keeping the text height (the extra length goes to the bottom margin), as their Word files do.
  if (Math.abs(PW - 612) < 2 && Math.abs(PH - 792) < 2) { const k = (l + r - (PW - A4W)) / (l + r); l *= k; r *= k; b += A4H - PH; PW = A4W; PH = A4H; }
  return { t, r, b, l, c, w, PW, PH, pw: PW - l - r, ph: PH - t - b, key: m[1]! };
}
function xlCss(docs: { code: string; html: string }[]) {
  const pages = new Map<string, [number, NonNullable<ReturnType<typeof xlPg>>]>(), sel = new Map<number, Set<string>>();
  for (const d of docs) {
    const p = xlPg(d.html);
    if (!p) continue;
    if (!pages.has(p.key)) pages.set(p.key, [pages.size, p]);
    const n = pages.get(p.key)![0];
    (sel.get(n) ?? sel.set(n, new Set()).get(n)!).add(d.code);
  }
  if (!pages.size) return '';
  const only = pages.size === 1 && docs.every((d) => xlPg(d.html));
  return [...pages.values()].map(([n, p]) => {
    const s = [...sel.get(n)!].map((c) => `section.hs[data-code="${esc(c)}"]`);
    return `@page xl${n}{size:${p.PW}pt ${p.PH}pt;margin:${p.t}pt ${p.r}pt ${p.b}pt ${p.l}pt} ${only ? `@page{size:${p.PW}pt ${p.PH}pt;margin:${p.t}pt ${p.r}pt ${p.b}pt ${p.l}pt}` : ''}
${s.join(',')}{page:xl${n};width:${p.pw.toFixed(2)}pt !important;max-width:none !important;text-align:left;line-height:normal}
${s.map((x) => `${x} div.xlx`).join(',')}{margin-left:${p.c ? Math.max(0, (p.pw - p.w) / 2).toFixed(2) : 0}pt}`;
  }).join(' ') + ` div.xlx[data-w] .wd{text-align:justify} div.xlx[data-w="01"] .wd p{margin:0 0 3pt} div.xlx[data-w="03"] .wd p{margin:0} div.xlx[data-w] table.bd{margin:0}
table.xlx td{overflow-wrap:normal;word-break:normal} table.xlx tr{break-inside:avoid;page-break-inside:avoid}
body{max-width:${Math.max(...[...pages.values()].map(([, p]) => p.pw)).toFixed(2)}pt} @media print{body{width:auto !important;max-width:none !important}}`;
}

export interface Doc { code: string; name: string; html: string; heading?: string }

/** One print-ready page: each document starts a new sheet with its own page setup; headings show on screen only. */
export function printPage(title: string, docs: Doc[]): string {
  const codes = docs.map((d) => d.code), hd = isHdSet(codes);
  const body = docs.map((d) => `<section class="hs" data-code="${esc(d.code)}"><div class="hs-t">${esc(d.heading ?? d.name)}</div>${d.html}</section>`).join('');
  const css = `${BASE_CSS} ${hd ? HD_CSS : ''} ${layoutCss(docs.filter((d) => !xlPg(d.html)).map((d) => d.code), hd)} ${xlCss(docs)}`;
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${css}</style></head><body>${body}</body></html>`;
}

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const field = (code: string) => ['begin', null, 'separate', 'end'].map((f) => (f === null ? `<w:r><w:rPr><w:sz w:val="18"/></w:rPr><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r>` : `<w:r><w:rPr><w:sz w:val="18"/></w:rPr><w:fldChar w:fldCharType="${f}"/></w:r>`)).join('');

/**
 * A .docx whose body is the same HTML, one altChunk per document with a page break between. `groups` = documents per
 * unit in a batch: each unit is its own Word section, so page numbers restart at 1 for every unit.
 */
export function docx(docs: Doc[], title: string, groups?: number[]): Buffer {
  const hd = isHdSet(docs.map((d) => d.code));
  const css = BASE_CSS.replace(/section\.hs \+ section\.hs\{[^}]*\}/, '') + (hd ? HD_CSS : '') + ` body,td,p{font-family:"Times New Roman",serif;font-size:${hd ? 12 : 13}pt}`;
  // Word draws no border on a span and ignores max-width on images.
  const wordFix = (h: string) => h.split('border-bottom:1px solid #000;padding-bottom:1px').join('text-decoration:underline')
    .replace(/class="bv-img"(?: data-ar="([\d.]+)")?/g, (_m, ar: string | undefined) => { const r = Number(ar) || 1.41; let w = 620, h = Math.round(w / r); if (h > 880) { h = 880; w = Math.round(h * r); } return `class="bv-img" width="${w}" height="${h}"`; });
  const page = (h: string) => `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${css}</style></head><body>${wordFix(h)}</body></html>`;
  const ends = new Set<number>();
  if (groups && groups.length > 1) { let n = 0; for (const g of groups.slice(0, -1)) { n += g; ends.add(n - 1); } }
  const sect = `<w:sectPr><w:footerReference w:type="default" r:id="rFt"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar ${hd ? 'w:top="964" w:right="680" w:bottom="850" w:left="1106"' : 'w:top="1134" w:right="851" w:bottom="1134" w:left="1701"'} w:header="567" w:footer="567" w:gutter="0"/><w:pgNumType w:start="1"/></w:sectPr>`;
  const DOC = `${XML}<w:document ${W} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>`
    + docs.map((_d, i) => `<w:altChunk r:id="hc${i + 1}"/>${i === docs.length - 1 ? '' : ends.has(i) ? `<w:p><w:pPr>${sect}</w:pPr></w:p>` : '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'}`).join('')
    + `${sect}</w:body></w:document>`;
  // Only the HĐMB carries «Trang HĐ: x/y», as on the contract they sign; other papers have no page number.
  const FTR = hd ? `${XML}<w:ftr ${W}><w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:sz w:val="18"/></w:rPr><w:t xml:space="preserve">Trang HĐ: </w:t></w:r>${field('PAGE')}<w:r><w:rPr><w:sz w:val="18"/></w:rPr><w:t>/</w:t></w:r>${field('SECTIONPAGES')}</w:p></w:ftr>` : `${XML}<w:ftr ${W}><w:p/></w:ftr>`;
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(`${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="htm" ContentType="text/html"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>`),
    '_rels/.rels': strToU8(`${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/document.xml': strToU8(DOC),
    'word/_rels/document.xml.rels': strToU8(`${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${docs.map((_d, i) => `<Relationship Id="hc${i + 1}" Type="${REL}/aFChunk" Target="hs${i + 1}.htm"/>`).join('')}<Relationship Id="rSty" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rFt" Type="${REL}/footer" Target="footer1.xml"/></Relationships>`),
    'word/styles.xml': strToU8(`${XML}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="26"/><w:szCs w:val="26"/><w:lang w:val="vi-VN"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`),
    'word/footer1.xml': strToU8(FTR),
  };
  docs.forEach((d, i) => { files[`word/hs${i + 1}.htm`] = strToU8(page(d.html)); });
  return Buffer.from(zipSync(files, { level: 6 }));
}

/** An ASCII file name: browsers and Windows Explorer mangle accents in some setups. */
export const fileName = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^\w.-]+/g, '_').replace(/_+/g, '_');
