import { fetchBytes, fetchPage, sleep } from './fetch';
import { plain } from '../laws';

/**
 * SCR-P01-01: new texts from the official Công báo feed (congbao.chinhphu.vn, robots.txt allows it; quote the source when
 * republishing). The feed holds the last ~50 texts, so two runs a day are enough. Only items not yet stored get their detail page
 * opened, one second apart. Nothing collected is a legal basis until Pháp chế accepts it.
 * Not collected: thuvienphapluat.vn (licence terms unclear, blocks automated access) and vbpl.vn (robots.txt forbids it).
 */
export const FEED = 'https://congbao.chinhphu.vn/cac-van-ban-moi-ban-hanh.rss';
const SEARCH = 'https://api-searchcongbao.chinhphu.vn/search/van-ban';
const FILE_HOST = /^https:\/\/([a-z0-9-]+\.)*(congbao\.chinhphu\.vn|congbaocdn\.chinhphu\.vn|cdnchinhphu\.vn)\//i;

/** Công báo URL prefix → LAW_TYPES. Official letters and «other» texts are left out: they are not legal norms. */
export const FEED_TYPES: Record<string, string> = {
  'nghi-dinh': 'DECREE', luat: 'LAW', 'bo-luat': 'CODE', 'nghi-quyet': 'RESOLUTION', 'phap-lenh': 'ORDINANCE', 'thong-tu': 'CIRCULAR',
  'thong-tu-lien-tich': 'JOINT_CIRCULAR', 'quyet-dinh': 'DECISION', 'van-ban-hop-nhat': 'CONSOLIDATED',
};
export const DETECTED: Record<string, string> = {
  NEW: 'Mới', AMENDS: 'Sửa đổi, bổ sung', REPLACES: 'Thay thế', REPEALS: 'Bãi bỏ', CONSOLIDATES: 'Hợp nhất', UNKNOWN: 'Chưa xác định',
};
const SHORT: Record<string, string> = { ND: 'NĐ', QD: 'QĐ', TTG: 'TTg' };

/**
 * nghi-dinh-so-401-2026-nd-cp-470923 → 401/2026/NĐ-CP, a guess Pháp chế checks. Individual decisions carry no year
 * (quyet-dinh-so-2220-qd-ttg-470965 → 2220/QĐ-TTg).
 */
export function numberFromSlug(slug: string): string | null {
  const m = /-so-(\d+)-(?:(\d{4})-)?(.+)-\d+$/.exec(slug);
  if (!m) return null;
  return [m[1], m[2], m[3].split('-').map((t) => SHORT[t.toUpperCase()] ?? t.toUpperCase()).join('-')].filter(Boolean).join('/');
}

export interface FeedItem { link: string; guid: string; summary: string; issuedOn: string | null }

/** The feed's layout is fixed, so a regular expression reads it without an XML library. */
export function readFeed(xml: string): FeedItem[] {
  const out: FeedItem[] = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const tag = (t: string) => {
      const r = new RegExp(`<${t}>([\\s\\S]*?)</${t}>`).exec(m[1]);
      return r ? r[1].replace(/^<!\[CDATA\[|\]\]>$/g, '').trim() : '';
    };
    const link = tag('link');
    if (!link) continue;
    const pub = tag('pubDate');
    const d = pub ? new Date(pub) : null;
    out.push({
      link,
      guid: tag('guid') || link,
      summary: tag('description').replace(/^<!\[CDATA\[/, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
      issuedOn: d && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : null,
    });
  }
  return out;
}

export function readDetail(html: string): { effectiveOn?: string; pdfUrl?: string; docxUrl?: string } {
  const out: { effectiveOn?: string; pdfUrl?: string; docxUrl?: string } = {};
  const e = /Hiệu lực:\s*(\d{2})\/(\d{2})\/(\d{4})/.exec(html);
  if (e) out.effectiveOn = `${e[3]}-${e[2]}-${e[1]}`;
  const pdf = /href="(https:\/\/congbaocdn[^"]+?\.pdf)"/.exec(html);
  if (pdf) out.pdfUrl = pdf[1];
  const docx = /href="([^"]+?file_name=[^"]+?\.docx)"/.exec(html);
  if (docx) out.docxUrl = new URL(docx[1].replace(/&amp;/g, '&'), 'https://congbao.chinhphu.vn/').toString();
  return out;
}

/** What the summary says the text does, and the first document number it names (the text it touches). */
export function detect(summary: string, docType: string | null): { detected: string; affects: string } {
  const p = plain(summary);
  const detected = docType === 'CONSOLIDATED' ? 'CONSOLIDATES' : /^(sua doi|bo sung)/.test(p) ? 'AMENDS' : /thay the/.test(p) ? 'REPLACES' : /bai bo/.test(p) ? 'REPEALS' : 'NEW';
  return { detected, affects: /(\d+\/\d{4}\/[A-ZĐa-zđ0-9-]+)/u.exec(summary)?.[1] ?? '' };
}

export interface Collected {
  externalId: string; number: string | null; summary: string; docType: string; issuedOn: string | null; detailUrl: string;
  effectiveOn?: string; pdfUrl?: string; docxUrl?: string; detected: string; affects: string; detailError?: string;
}

/** Reads the feed and the detail page of each item not in `known`; a detail page that fails still yields the item. */
export async function collectFeed(known: Set<string>, load: (url: string) => Promise<string> = fetchPage, pause = 1000): Promise<{ items: Collected[]; skipped: number; detailErrors: number }> {
  const items: Collected[] = [];
  let skipped = 0, detailErrors = 0;
  for (const m of readFeed(await load(FEED))) {
    const slug = m.link.split('/').pop()!.replace(/\.htm$/, '');
    const docType = FEED_TYPES[slug.replace(/-so-.*$/, '')];
    if (!docType) { skipped++; continue; }
    if (known.has(m.guid) || known.has(m.link)) continue;
    let detail: ReturnType<typeof readDetail> = {};
    let detailError: string | undefined;
    try {
      if (pause) await sleep(pause);
      detail = readDetail(await load(m.link));
    } catch (e) {
      detailErrors++;
      detailError = (e as Error).message.slice(0, 200);
    }
    items.push({ externalId: m.guid, number: numberFromSlug(slug), summary: m.summary, docType, issuedOn: m.issuedOn, detailUrl: m.link, ...detail, ...detect(m.summary, docType), detailError });
  }
  return { items, skipped, detailErrors };
}

export const sameNumber = (s: string) => s.normalize('NFC').toUpperCase().replace(/Đ/g, 'D').replace(/\s+/g, '').replace(/[–—]/g, '-');

export interface GazetteFile { url: string; ext: 'pdf' | 'doc' | 'docx'; ord: number }
export interface GazetteDoc {
  id: number; number: string; issuedOn: string | null; summary: string | null; title: string | null; type: string | null; issuer: string | null;
  signer: string | null; validFrom: string | null; validTo: string | null; url: string; files: GazetteFile[];
}
interface SearchHit {
  id_van_ban: number; so_ky_hieu: string; ngay_ban_hanh: string | null; trich_yeu: string | null; tieu_de?: string | null; loai_van_ban?: string | null;
  ten_co_quan?: string[] | null; nguoi_ky?: string | null; ngay_co_hieu_luc?: string | null; ngay_het_hieu_luc?: string | null;
  danh_sach_tep_van_ban?: { duong_dan: string; thu_tu: number; file_extension: string }[];
}

const slugify = (s: string) => plain(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
/** Công báo resolves a page by the id at its end and redirects when the words before it differ, so this pattern is enough. */
const pageUrl = (x: SearchHit) => `https://congbao.chinhphu.vn/van-ban/${x.loai_van_ban ? slugify(x.loai_van_ban) : 'van-ban'}-so-${slugify(x.so_ky_hieu)}-${x.id_van_ban}.htm`;

export function toDoc(x: SearchHit): GazetteDoc {
  const d = (v?: string | null) => (v ? String(v).slice(0, 10) : null);
  const files = (x.danh_sach_tep_van_ban ?? [])
    .map((t) => {
      const e = String(t.file_extension).toLowerCase();
      // Older entries store the URL's tail as the extension («…nd-cppdf»); the URL itself still downloads.
      const ext = (['pdf', 'doc', 'docx'].includes(e) ? e : (/(docx|doc|pdf)$/i.exec(t.duong_dan)?.[1] ?? '').toLowerCase()) as GazetteFile['ext'];
      return { url: t.duong_dan, ext, ord: Number(t.thu_tu) || 0 };
    })
    .filter((t) => ['pdf', 'doc', 'docx'].includes(t.ext) && FILE_HOST.test(t.url))
    .sort((a, b) => a.ord - b.ord);
  return {
    id: x.id_van_ban, number: x.so_ky_hieu, issuedOn: d(x.ngay_ban_hanh), summary: x.trich_yeu, title: x.tieu_de ?? null, type: x.loai_van_ban ?? null,
    issuer: x.ten_co_quan?.filter(Boolean).join(', ') || null, signer: x.nguoi_ky ?? null, validFrom: d(x.ngay_co_hieu_luc), validTo: d(x.ngay_het_hieu_luc), url: pageUrl(x), files,
  };
}

/** The public search the Công báo site itself calls; results only, for Pháp chế to pick from. */
export async function searchGazette(query: string, size = 10): Promise<GazetteDoc[]> {
  if (query.trim().length < 3) return [];
  const r = await fetch(SEARCH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ filters: {}, page: 1, page_size: size, query: query.trim() }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!r.ok) throw new Error(`Tìm Công báo HTTP ${r.status}`);
  const j = (await r.json()) as { data?: SearchHit[] };
  return (j.data ?? []).filter((x) => x && x.so_ky_hieu && x.id_van_ban).map(toDoc);
}

/**
 * The one Công báo document with exactly this number; the issue date, then the type, settle a number used twice
 * («43/2013/QH13» is both a law and a resolution). When still unsure it returns nothing: a wrong original is worse than none.
 */
export function pickExact(hits: GazetteDoc[], number: string, issuedOn?: string | null, type?: string | null): GazetteDoc | null {
  const same = hits.filter((x) => sameNumber(x.number) === sameNumber(number));
  if (!same.length) return null;
  const byDay = issuedOn ? same.filter((x) => x.issuedOn === issuedOn) : [];
  const t = type?.trim().toLowerCase();
  const byType = t ? same.filter((x) => (x.type ?? '').trim().toLowerCase() === t) : [];
  return byDay[0] ?? (byType.length === 1 ? byType[0] : null) ?? (same.length === 1 ? same[0] : null);
}

/** The Word original of a Công báo document, when it has one. */
export async function wordOriginal(doc: Pick<GazetteDoc, 'files'>): Promise<Buffer | null> {
  const f = doc.files.find((x) => x.ext === 'docx');
  return f ? fetchBytes(f.url) : null;
}
