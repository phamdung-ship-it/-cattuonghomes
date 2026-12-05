export const LAW_TYPES: Record<string, string> = {
  CONSTITUTION: 'Hiến pháp', CODE: 'Bộ luật', LAW: 'Luật', RESOLUTION: 'Nghị quyết', ORDINANCE: 'Pháp lệnh', DECREE: 'Nghị định',
  DECISION: 'Quyết định', CIRCULAR: 'Thông tư', JOINT_CIRCULAR: 'Thông tư liên tịch', CONSOLIDATED: 'Văn bản hợp nhất',
  OFFICIAL_LETTER: 'Công văn', STANDARD: 'Tiêu chuẩn, quy chuẩn',
  // The Khối's own rules (quy chế tài chính, nội quy, quy trình): kept with the laws so the assistant quotes them by article.
  INTERNAL: 'Quy chế, quy định nội bộ', OTHER: 'Khác',
};

/** Read as «the acting document … the target». */
export const RELATION_KINDS: Record<string, string> = {
  AMENDS: 'Sửa đổi, bổ sung', REPLACES: 'Thay thế', PARTLY_REPLACES: 'Thay thế một phần', REPEALS: 'Bãi bỏ', PARTLY_REPEALS: 'Bãi bỏ một phần',
  GUIDES: 'Hướng dẫn', CONSOLIDATES: 'Hợp nhất', CORRECTS: 'Đính chính', SUSPENDS: 'Ngưng hiệu lực',
};

/** A relation of these kinds ends the target on its date, whatever the target's own end date says. */
export const ENDING_KINDS = new Set(['REPLACES', 'REPEALS', 'SUSPENDS']);

export const RELIABILITY: Record<string, string> = {
  ORIGINAL: 'Văn bản gốc', CHECKED: 'Đã đối chiếu', SECONDARY: 'Nguồn thứ cấp', MACHINE: 'Máy đọc — chưa duyệt', AI: 'Jessica suy luận', DIRECT: 'Nhập trực tiếp',
};

/** Issuers offered as a pick list; another name may still be typed. */
export const ISSUERS = [
  'Quốc hội', 'Ủy ban Thường vụ Quốc hội', 'Chủ tịch nước', 'Chính phủ', 'Thủ tướng Chính phủ', 'Bộ Xây dựng', 'Bộ Tài chính', 'Bộ Tư pháp',
  'Bộ Nông nghiệp và Môi trường', 'Bộ Công an', 'Bộ Công Thương', 'Bộ Nội vụ', 'Bộ Khoa học và Công nghệ', 'Ngân hàng Nhà nước Việt Nam',
  'Tòa án nhân dân tối cao', 'Hội đồng Thẩm phán Tòa án nhân dân tối cao', 'Viện kiểm sát nhân dân tối cao', 'Hội đồng nhân dân tỉnh', 'Ủy ban nhân dân tỉnh',
];

export type Validity = 'IN_FORCE' | 'NOT_YET' | 'ENDED' | 'UNKNOWN';
export const VALIDITY_LABEL: Record<Validity, string> = { IN_FORCE: 'Còn hiệu lực', NOT_YET: 'Chưa có hiệu lực', ENDED: 'Hết hiệu lực', UNKNOWN: 'Chưa rõ hiệu lực' };

/** State of a document on `on` (YYYY-MM-DD). `endedOn` is the earliest date a replacing or repealing document applies from. */
export function validityOn(doc: { validFrom: string | null; validTo: string | null }, on: string, endedOn: string | null = null): Validity {
  const end = [doc.validTo, endedOn].filter((d): d is string => !!d).sort()[0] ?? null;
  if (end && on >= end) return 'ENDED';
  if (!doc.validFrom) return 'UNKNOWN';
  return on < doc.validFrom ? 'NOT_YET' : 'IN_FORCE';
}

export const PREAMBLE = 'Phần mở đầu';

const ARTICLE = /^Điều\s+(\d+[a-zđ]?)\s*[.:]?\s*(.*)$/iu;

/**
 * Splits a pasted full text into articles: each line starting «Điều N.» opens one; its rest of line is the heading. Text before
 * the first article (preamble, «Căn cứ…») becomes «Phần mở đầu». Chương and Mục lines stay inside the article they precede,
 * so nothing is lost; the reader searches articles, not chapters.
 */
export function splitArticles(text: string): { label: string; heading: string; content: string }[] {
  const out: { label: string; heading: string; lines: string[] }[] = [];
  let head: { label: string; heading: string; lines: string[] } = { label: PREAMBLE, heading: '', lines: [] };
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.replace(/\s+/g, ' ').trim();
    const m = ARTICLE.exec(line);
    if (m) {
      out.push(head);
      head = { label: `Điều ${m[1]}`, heading: m[2].trim(), lines: [] };
    } else {
      head.lines.push(line);
    }
  }
  out.push(head);
  return out
    .map((p) => ({ label: p.label, heading: p.heading, content: p.lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() }))
    .filter((p) => p.label !== PREAMBLE || p.content);
}

/** Lower case without Vietnamese marks, for search that forgives missing diacritics. */
export function plain(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd').toLowerCase();
}
