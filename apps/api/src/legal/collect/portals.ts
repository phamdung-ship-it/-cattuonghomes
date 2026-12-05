import { fetchPage, htmlText, decode, isoDay } from './fetch';

/**
 * SCR-P01-08: readers of the three comment portals that publish plain HTML and allow robots.
 *  GOVERNMENT chinhphu.vn/du-thao-vbqppl, where every ministry must post draft norms; page 1 holds the open drafts and the last
 *             ten closed, so a daily scan of page 1 is enough.
 *  MOC        moc.gov.vn, closest to the Khối (construction, housing, real estate, fire codes, standards); dates and files are on
 *             the detail page; the host lacks its intermediate certificate (fetch.ts makes up for it).
 *  MOJ        moj.gov.vn/portal/du-thao.
 * Not read: duthaoonline.quochoi.vn and quochoi.vn (a JavaScript cookie challenge, which we do not get around), mof.gov.vn
 * (no HTML list), vbpl.vn (robots.txt forbids it), thuvienphapluat.vn (Cloudflare). Their drafts still reach the Government portal.
 */
export interface PortalFile { name: string; url: string }
export interface PortalDraft {
  source: 'GOVERNMENT' | 'MOC' | 'MOJ';
  externalId: string; title: string; url: string; postedOn: string | null; commentDue: string | null; agency: string | null; summary: string | null;
  files: PortalFile[];
  /** The portal lists it under «đang lấy ý kiến»; null when the portal does not group. */
  open: boolean | null;
}
export interface Portal {
  code: PortalDraft['source'];
  name: string;
  url: string;
  list(): Promise<PortalDraft[]>;
  /** Called only for drafts not stored yet. */
  detail(d: PortalDraft): Promise<PortalDraft>;
}

const abs = (href: string, base: string) => new URL(decode(href.trim()), base).toString();
const fileName = (url: string) => decodeURIComponent(url.split('/').pop()?.split('?')[0] ?? 'tep');
function filesIn(html: string, base: string, re: RegExp): PortalFile[] {
  const out = new Map<string, PortalFile>();
  for (const m of html.matchAll(re)) {
    const url = abs(m[1], base);
    if (!out.has(url)) out.set(url, { name: fileName(url), url });
  }
  return [...out.values()];
}

const GOV = 'https://chinhphu.vn/';
export function readGovernmentList(html: string): PortalDraft[] {
  const closedAt = html.indexOf('grvDocsList2');
  const out: PortalDraft[] = [];
  let at = html.indexOf('<td class="td-item" align="justify"');
  for (const row of html.split(/<td class="td-item" align="justify"/).slice(1)) {
    // The open table wraps the name in a link, the closed one does not.
    const name = /<div class="link">\s*(?:<a [^>]*>)?\s*<span>([\s\S]*?)<\/span>/.exec(row)?.[1];
    const link = /href="(du-thao-vbqppl\/[^"]*?-(\d+))"/.exec(row);
    if (name && link) {
      const days = [...row.matchAll(/class="value">\s*(\d{1,2}\/\d{1,2}\/\d{4})\s*</g)].map((x) => x[1]);
      out.push({
        source: 'GOVERNMENT', externalId: link[2], title: htmlText(name), url: abs(link[1], GOV), postedOn: isoDay(days[0]), commentDue: isoDay(days[1]),
        agency: null, summary: null, files: filesIn(row, GOV, /<a href="(https:\/\/datafiles\.chinhphu\.vn\/[^"]+)" target="_blank"/g), open: closedAt < 0 || at < closedAt,
      });
    }
    at = html.indexOf('<td class="td-item" align="justify"', at + 10);
  }
  return out;
}
export function readGovernmentDetail(html: string, d: PortalDraft): PortalDraft {
  const lead = /<div class="summary">([\s\S]*?)(?:<span class="xem-chi-tiet"|<div id="xem-toan-van")/.exec(html)?.[1];
  const body = /<div id="xem-toan-van"[\s\S]*?<div class="content">([\s\S]*?)<\/div>/.exec(html)?.[1];
  const summary = [lead, body].map((x) => (x ? htmlText(x) : '')).filter(Boolean).join(' ').slice(0, 4000) || null;
  const files = filesIn(html, GOV, /<a class="view-file" href='([^']+)'/g);
  return { ...d, summary, agency: agencyFrom(summary), files: files.length ? files : d.files };
}

const MOC = 'https://moc.gov.vn/vn/Pages/';
export function readMocList(html: string): PortalDraft[] {
  const table = /id="[^"]*_dgList"[\s\S]*?<\/table>/.exec(html)?.[0] ?? html;
  return [...table.matchAll(/<a href='(chitietduthao\.aspx\?iDuThao=(\d+))'>([\s\S]*?)<\/a>/g)].map((x) => ({
    source: 'MOC' as const, externalId: x[2], title: htmlText(x[3]), url: abs(x[1], MOC), postedOn: null, commentDue: null, agency: 'Bộ Xây dựng', summary: null, files: [], open: null,
  }));
}
export function readMocDetail(html: string, d: PortalDraft): PortalDraft {
  const body = /<div class='div_noidung_duthao'>([\s\S]*?)<\/div>\s*<\/div>/.exec(html)?.[1] ?? '';
  const title = /class="News_Detail_Title"><span[^>]*>([\s\S]*?)<\/span>/.exec(html)?.[1];
  return {
    ...d, title: title ? htmlText(title) || d.title : d.title,
    postedOn: isoDay(/Ngày bắt đầu lấy ý kiến:\s*([\d/]+)/.exec(html)?.[1]), commentDue: isoDay(/Ngày hết hạn lấy ý kiến:\s*([\d/]+)/.exec(html)?.[1]),
    summary: htmlText(body).slice(0, 4000) || null, files: filesIn(body, 'https://moc.gov.vn/', /href="(\/Images\/editor\/files\/[^"]+)"/g),
  };
}

const MOJ = 'https://moj.gov.vn/';
export function readMojList(html: string): PortalDraft[] {
  const out: PortalDraft[] = [];
  for (const k of html.split(/<tr>\s*<td><span class="fw-bold/).slice(1)) {
    const link = /href="(\/portal\/du-thao\/chi-tiet\/[^"]*?-([a-z0-9]+)\.html)"/.exec(k);
    const name = /<p class="mb-3[^"]*">([\s\S]*?)<\/p>/.exec(k)?.[1];
    if (!link || !name) continue;
    const when = /class="mb-0 otime[^"]*">([\s\S]*?)<\/p>/.exec(k)?.[1] ?? '';
    out.push({
      source: 'MOJ', externalId: link[2], title: htmlText(name), url: abs(link[1], MOJ), postedOn: isoDay(/Ngày bắt đầu:\s*([\d/]+)/.exec(when)?.[1]),
      commentDue: isoDay(/Kết thúc:\s*([\d/]+)/.exec(when)?.[1]), agency: 'Bộ Tư pháp', summary: null,
      files: filesIn(k, MOJ, /<li><a target="_blank"[^>]*href="(https:\/\/portalmedia\.moj\.gov\.vn\/[^"]+)"/g), open: null,
    });
  }
  return out;
}
export function readMojDetail(html: string, d: PortalDraft): PortalDraft {
  const cell = (label: string) => {
    const r = new RegExp(`<td[^>]*>\\s*${label}\\s*</td>\\s*<td[^>]*>([\\s\\S]*?)</td>`, 'i').exec(html)?.[1];
    return r ? htmlText(r) || null : null;
  };
  const files = filesIn(html, MOJ, /href="(https:\/\/portalmedia\.moj\.gov\.vn\/api\/v1\/files\/[^"]+)"/g);
  const field = cell('Lĩnh Vực');
  const summary = [cell('Trích yếu'), field ? `Lĩnh vực: ${field}` : null].filter(Boolean).join('. ').slice(0, 4000) || null;
  return { ...d, summary, agency: cell('Đơn vị') ?? d.agency, files: files.length ? files : d.files };
}

export const PORTALS: readonly Portal[] = [
  { code: 'GOVERNMENT', name: 'Cổng TTĐT Chính phủ', url: 'https://chinhphu.vn/du-thao-vbqppl', list: async () => readGovernmentList(await fetchPage('https://chinhphu.vn/du-thao-vbqppl')), detail: async (d) => readGovernmentDetail(await fetchPage(d.url), d) },
  { code: 'MOC', name: 'Cổng TTĐT Bộ Xây dựng', url: 'https://moc.gov.vn/vn/Pages/DanhSachDuThaoVanBan.aspx', list: async () => readMocList(await fetchPage('https://moc.gov.vn/vn/Pages/DanhSachDuThaoVanBan.aspx')), detail: async (d) => readMocDetail(await fetchPage(d.url), d) },
  { code: 'MOJ', name: 'Cổng TTĐT Bộ Tư pháp', url: 'https://moj.gov.vn/portal/du-thao/danh-sach.html', list: async () => readMojList(await fetchPage('https://moj.gov.vn/portal/du-thao/danh-sach.html')), detail: async (d) => readMojDetail(await fetchPage(d.url), d) },
];

const lower = (s: string) => s.normalize('NFC').toLowerCase();

/** Drops the portal's invitation («Mời bạn đọc góp ý đối với …», «Lấy ý kiến …») and keeps the draft's name. */
export function cleanTitle(title: string): string {
  let t = title.replace(/\s+/g, ' ').trim();
  t = t.replace(/^(?:mời (?:bạn đọc|các cơ quan[^,]*|cơ quan[^,]*)?\s*(?:tham gia,?\s*)?góp ý|lấy ý kiến(?: góp ý)?|xin ý kiến|góp ý)\s*(?:đối với|về|cho|vào)?\s*/iu, '').replace(/^[\s:–-]+/, '');
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : title.trim();
}

export function docKind(title: string): 'DRAFT' | 'COMMENTS' | 'DOSSIER' {
  const t = lower(title);
  if (/^(bản|bảng) tổng hợp|tiếp thu,? giải trình|kết quả tham vấn/u.test(t)) return 'COMMENTS';
  return /^hồ sơ/u.test(t) ? 'DOSSIER' : 'DRAFT';
}

/** DRAFT_KINDS from the first kind of text named after «dự thảo» / «dự án», else anywhere in the title. */
export function draftKind(title: string): string {
  const t = lower(title);
  const rest = /(?:dự thảo|dự án|hồ sơ)\s+(.*)$/u.exec(t)?.[1] ?? t;
  const lead: [RegExp, string][] = [
    [/^(?:tiêu chuẩn|quy chuẩn|tcvn|qcvn|hồ sơ (?:sửa đổi )?quy chuẩn)/u, 'STANDARD'], [/^(?:bộ )?luật/u, 'LAW'],
    [/^nghị quyết (?:của )?quốc hội/u, 'NA_RESOLUTION'], [/^nghị quyết (?:của )?(?:ủy|uỷ) ban thường vụ quốc hội/u, 'NA_RESOLUTION'],
    [/^pháp lệnh/u, 'ORDINANCE'], [/^nghị quyết/u, 'RESOLUTION'], [/^nghị định/u, 'DECREE'], [/^(?:tờ trình )?quyết định/u, 'DECISION'], [/^thông tư/u, 'CIRCULAR'],
  ];
  for (const [r, k] of lead) if (r.test(rest)) return k;
  const inside: [RegExp, string][] = [
    [/(?:dự thảo|dự án)\s+(?:bộ )?luật/u, 'LAW'], [/nghị quyết (?:của )?quốc hội/u, 'NA_RESOLUTION'], [/(?:dự thảo|dự án)\s+nghị định/u, 'DECREE'],
    [/(?:dự thảo|dự án)\s+thông tư/u, 'CIRCULAR'], [/(?:dự thảo|dự án)\s+nghị quyết/u, 'RESOLUTION'], [/(?:dự thảo|dự án)\s+quyết định/u, 'DECISION'],
    [/(?:tiêu chuẩn|quy chuẩn) (?:kỹ thuật )?quốc gia|tcvn|qcvn/u, 'STANDARD'],
  ];
  for (const [r, k] of inside) if (r.test(t)) return k;
  return 'OTHER';
}

/** «Kỳ họp thứ 10» from the title or summary; empty when none is named. */
export function sessionOf(...texts: (string | null | undefined)[]): string {
  const WORDS: Record<string, string> = { nhất: '1', hai: '2', ba: '3', tư: '4', năm: '5', sáu: '6', bảy: '7', tám: '8', chín: '9', mười: '10', 'mười một': '11' };
  for (const c of texts) {
    const m = /kỳ họp thứ\s+(\d{1,2}|mười một|nhất|hai|ba|tư|năm|sáu|bảy|tám|chín|mười)/iu.exec(c ?? '');
    if (!m) continue;
    const term = /quốc hội khoá\s+([xvi]+|\d+)/iu.exec(c ?? '')?.[1];
    return `Kỳ họp thứ ${/\d/.test(m[1]) ? m[1] : WORDS[lower(m[1])]}${term ? ` Quốc hội khoá ${term.toUpperCase()}` : ''}`;
  }
  return '';
}

/** The drafting agency from the summary's opening («Bộ Tài chính đang dự thảo …»). */
export function agencyFrom(summary: string | null | undefined): string | null {
  const m = /^\s*((?:Bộ|Ngân hàng Nhà nước|Thanh tra Chính phủ|Văn phòng Chính phủ|Ủy ban|Uỷ ban|Tòa án|Toà án|Viện kiểm sát|Kiểm toán Nhà nước)[^.;:]{2,80}?)\s+(?:đang|đã|chủ trì|được giao|tổ chức|xây dựng|dự thảo|soạn thảo|lấy ý kiến|trân trọng)/u.exec(summary ?? '');
  if (m) return m[1].trim();
  const m2 = /(?:của|do)\s+(Bộ trưởng Bộ|Bộ|Thống đốc Ngân hàng Nhà nước)\s+([^.,;:]{2,60}?)(?=\s+(?:quy định|hướng dẫn|ban hành|về|sửa đổi)|[.,;:]|$)/u.exec(summary ?? '');
  if (m2) return m2[1].startsWith('Thống đốc') ? 'Ngân hàng Nhà nước Việt Nam' : `Bộ ${m2[2].trim()}`;
  return null;
}

/** Draft kind → the library types the passed text may have. */
export const PASSED_TYPES: Record<string, string[]> = {
  LAW: ['LAW', 'CODE'], NA_RESOLUTION: ['RESOLUTION'], ORDINANCE: ['ORDINANCE'], RESOLUTION: ['RESOLUTION'], DECREE: ['DECREE'], DECISION: ['DECISION'],
  CIRCULAR: ['CIRCULAR', 'JOINT_CIRCULAR'], STANDARD: ['STANDARD'],
};
const LINK_FROM = 0.6;

/** The draft's name without «Dự thảo Nghị định của Chính phủ …», as the passed text would be titled. */
export function passedTitle(title: string): string {
  return title.replace(/^(hồ sơ\s+)?(dự thảo|dự án)\s+(bộ luật|luật|pháp lệnh|nghị định|thông tư liên tịch|thông tư|nghị quyết|quyết định)(\s+của\s+(quốc hội|chính phủ|thủ tướng chính phủ|bộ trưởng\s+\S+(\s+\S+)?))?\s*/iu, '').trim();
}

/**
 * The library text a draft became: same kind, issued on or after the draft was posted, title at least 60 % alike. Only the best
 * match counts and nothing below the bar: a wrong link would mark a draft «passed» that never was.
 */
export function passedLaw(draft: { kind: string; title: string; postedOn: string | null }, laws: { id: string; docType: string; title: string; issuedOn: string | null }[], similarity: (a: string, b: string) => number): string | null {
  const types = PASSED_TYPES[draft.kind];
  if (!types) return null;
  const name = passedTitle(draft.title);
  let best: { id: string; s: number } | null = null;
  for (const l of laws) {
    if (!types.includes(l.docType) || (draft.postedOn && l.issuedOn && l.issuedOn < draft.postedOn)) continue;
    const s = similarity(name, l.title);
    if (s >= LINK_FROM && (!best || s > best.s)) best = { id: l.id, s };
  }
  return best?.id ?? null;
}
