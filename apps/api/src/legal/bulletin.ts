import { vnDay } from '../positions/positions';

export const DRAFT_KINDS: Record<string, string> = {
  LAW: 'Luật', NA_RESOLUTION: 'Nghị quyết Quốc hội', ORDINANCE: 'Pháp lệnh', RESOLUTION: 'Nghị quyết', DECREE: 'Nghị định',
  DECISION: 'Quyết định', CIRCULAR: 'Thông tư', STANDARD: 'Tiêu chuẩn / Quy chuẩn', OTHER: 'Khác',
};
export const DRAFT_STATUS: Record<string, string> = { OPEN: 'Đang lấy ý kiến', CLOSED: 'Hết hạn góp ý', SUBMITTED: 'Đã trình', PASSED: 'Đã thông qua', STOPPED: 'Dừng' };
export const DRAFT_SOURCES: Record<string, string> = {
  GOVERNMENT: 'Cổng TTĐT Chính phủ', MOC: 'Bộ Xây dựng', MOJ: 'Bộ Tư pháp', ASSEMBLY: 'Quốc hội', OTHER: 'Nguồn khác',
};
export const IMPORTANCE: Record<string, string> = { HIGH: 'Cao', MEDIUM: 'Trung bình', LOW: 'Thấp' };
export const BULLETIN_STATUS: Record<string, string> = { DRAFT: 'Bản nháp', PENDING: 'Chờ duyệt', APPROVED: 'Đã duyệt, chờ phát hành', PUBLISHED: 'Đã phát hành', SUPERSEDED: 'Đã đính chính', CANCELLED: 'Đã huỷ' };
export const MAX_BULLETIN_ITEMS = 15;

/** A draft still «open» past its due date reads as closed, so nobody needs to flip it by hand. */
export function draftStatus(status: string, commentDue: string | null, today: string): string {
  return status === 'OPEN' && commentDue && commentDue < today ? 'CLOSED' : status;
}

/** Whole days from today to the due date; negative once passed. */
export function daysLeft(due: string | null, today: string): number | null {
  if (!due) return null;
  return Math.round((Date.parse(due) - Date.parse(today)) / 86_400_000);
}

const letter = /\p{L}/u;

/**
 * Field codes whose keywords occur in the text as whole words. Accents are kept on purpose: without them «thuê» (rent) would
 * read as «thuế» (tax).
 */
export function matchFields(text: string, fields: { code: string; keywords: string[] }[]): string[] {
  const s = ` ${text.normalize('NFC').toLowerCase().replace(/\s+/g, ' ')} `;
  return fields
    .filter((f) =>
      f.keywords.some((k) => {
        const w = k.normalize('NFC').toLowerCase().trim();
        if (!w) return false;
        for (let i = s.indexOf(w); i >= 0; i = s.indexOf(w, i + 1)) if (!letter.test(s[i - 1] ?? '') && !letter.test(s[i + w.length] ?? '')) return true;
        return false;
      }),
    )
    .map((f) => f.code);
}

export interface BulletinItem {
  lawChangeId: string | null; lawId: string | null; number: string; title: string; issuedOn: string | null; effectiveOn: string | null;
  headline: string; summary: string; points: string[]; impact: string; advice: string; departments: string;
  /** The old–new comparison of an amending or replacing text, when one was made. */
  compare?: Comparison | null;
}
export interface CompareRow { newArticle: string; change: string; oldRef: string; oldText: string; newText: string; impact: string; oldLawId: string | null }
export interface Comparison { relation: string; confidence: string; oldLaws: { id: string; number: string; hasText: boolean }[]; rows: CompareRow[]; warnings: string[] }
export const COMPARE_CHANGE: Record<string, string> = { AMENDED: 'Sửa đổi', ADDED: 'Bổ sung', REPEALED: 'Bãi bỏ', REPLACED: 'Thay thế', NEW: 'Quy định mới' };
export const COMPARE_RELATION: Record<string, string> = { REPLACES_ALL: 'Thay thế toàn bộ', AMENDS_PART: 'Sửa đổi một phần', REPEALS: 'Bãi bỏ', GUIDES: 'Hướng dẫn', NEW: 'Ban hành mới', UNKNOWN: 'Chưa xác định' };
export const CONFIDENCE: Record<string, string> = { HIGH: 'Tin cậy cao', MEDIUM: 'Tin cậy trung bình', LOW: 'Tin cậy thấp' };

export function cleanComparison(raw: unknown): Comparison | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Record<string, unknown>;
  const rows = (Array.isArray(c.rows) ? c.rows : []).slice(0, 30).map((r: Record<string, unknown>) => ({
    newArticle: str(r?.newArticle, 200), change: COMPARE_CHANGE[str(r?.change, 20)] ? str(r?.change, 20) : 'AMENDED', oldRef: str(r?.oldRef, 200),
    oldText: str(r?.oldText, 3000), newText: str(r?.newText, 3000), impact: str(r?.impact, 1000), oldLawId: uuid(r?.oldLawId),
  }));
  const oldLaws = (Array.isArray(c.oldLaws) ? c.oldLaws : []).slice(0, 8).map((o: Record<string, unknown>) => ({ id: uuid(o?.id) ?? '', number: str(o?.number, 80), hasText: o?.hasText === true })).filter((o) => o.id);
  return { relation: COMPARE_RELATION[str(c.relation, 20)] ? str(c.relation, 20) : 'UNKNOWN', confidence: CONFIDENCE[str(c.confidence, 10)] ? str(c.confidence, 10) : 'LOW', oldLaws, rows, warnings: (Array.isArray(c.warnings) ? c.warnings : []).map((w) => str(w, 500)).filter(Boolean).slice(0, 10) };
}

/** Old article «Điều 5» of a numbered old text, read from the library: the evidence column, never the AI's rewording. */
export function oldArticle(laws: { id: string; number: string; provisions: { label: string; heading: string; content: string }[] }[], ref: string): { lawId: string; text: string } | null {
  const no = /Điều\s+(\d+[a-zđ]?)/iu.exec(ref)?.[1];
  if (!no) return null;
  const norm = (s: string) => s.normalize('NFC').toUpperCase().replace(/Đ/g, 'D').replace(/\s+/g, '');
  const law = laws.find((l) => ref.includes(l.number) || norm(ref).includes(norm(l.number))) ?? (laws.length === 1 ? laws[0] : undefined);
  const art = law?.provisions.find((p) => p.label.toLowerCase() === `điều ${no}`.toLowerCase());
  return law && art ? { lawId: law.id, text: `${art.heading ? `${art.heading}: ` : ''}${art.content}`.slice(0, 1500) } : null;
}

export interface BulletinDraft {
  draftId: string; title: string; kind: string; agency: string; field: string; commentDue: string | null; sourceUrl: string; headline: string; summary: string;
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const ymd = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const uuid = (v: unknown) => (typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v) ? v : null);

/** The edited issue as sent by the screen, kept to the known keys and lengths; an item without a headline is dropped. */
export function cleanItems(raw: unknown): BulletinItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, MAX_BULLETIN_ITEMS)
    .map((r: Record<string, unknown>) => ({
      lawChangeId: uuid(r?.lawChangeId), lawId: uuid(r?.lawId), number: str(r?.number, 80), title: str(r?.title, 500), issuedOn: ymd(r?.issuedOn), effectiveOn: ymd(r?.effectiveOn),
      headline: str(r?.headline, 300), summary: str(r?.summary, 4000), points: (Array.isArray(r?.points) ? r.points : []).map((p) => str(p, 500)).filter(Boolean).slice(0, 20),
      impact: str(r?.impact, 2000), advice: str(r?.advice, 2000), departments: str(r?.departments, 500), compare: cleanComparison(r?.compare),
    }))
    .filter((i) => i.headline);
}

export function cleanDrafts(raw: unknown): BulletinDraft[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, MAX_BULLETIN_ITEMS)
    .map((r: Record<string, unknown>) => ({
      draftId: uuid(r?.draftId) ?? '', title: str(r?.title, 500), kind: str(r?.kind, 80), agency: str(r?.agency, 200), field: str(r?.field, 300),
      commentDue: ymd(r?.commentDue), sourceUrl: str(r?.sourceUrl, 500), headline: str(r?.headline, 300), summary: str(r?.summary, 4000),
    }))
    .filter((d) => d.draftId && (d.headline || d.title));
}

/** «Pháp chế ký nháy» on a letter: where the HOME-ADM-02 check step of its approval stands. */
export type ReviewState = 'UPCOMING' | 'WAITING' | 'CHECKED' | 'RETURNED' | 'WITHDRAWN';
export const REVIEW_LABEL: Record<ReviewState, string> = {
  UPCOMING: 'Chờ trưởng bộ phận kiểm tra', WAITING: 'Chờ Pháp chế duyệt', CHECKED: 'Pháp chế đã duyệt', RETURNED: 'Pháp chế trả lại', WITHDRAWN: 'Đã rút, sửa lại',
};
export const REVIEW_DAYS = 2;
export const LEGAL_SEAT = 'HOME-ADM-02';

interface Step { order: number; positionCode: string; status: string; decidedAt: Date | null }

/** The legal step's state and due day (two days from when it came up: the step before it decided, or the request sent). */
export function reviewState(request: { status: string; createdAt: Date }, steps: Step[]): { state: ReviewState; due: string | null; startedAt: Date | null } | null {
  const legal = steps.find((s) => s.positionCode === LEGAL_SEAT);
  if (!legal) return null;
  const before = steps.filter((s) => s.order < legal.order).sort((a, b) => b.order - a.order)[0];
  const startedAt = before ? before.decidedAt : request.createdAt;
  const due = startedAt ? vnDay(new Date(startedAt.getTime() + REVIEW_DAYS * 86_400_000)) : null;
  const state: ReviewState =
    legal.status === 'APPROVED' ? 'CHECKED' : legal.status === 'REJECTED' ? 'RETURNED' : request.status !== 'PENDING' ? 'WITHDRAWN' : legal.status === 'PENDING' ? 'WAITING' : 'UPCOMING';
  return { state, due: state === 'WAITING' ? due : null, startedAt: state === 'UPCOMING' ? null : startedAt };
}
