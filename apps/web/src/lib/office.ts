import { api, type Option, type Tone } from '@home/ui';

export type LetterKind = 'LETTER' | 'SUBMISSION' | 'DECISION' | 'NOTICE' | 'MINUTES' | 'INVITATION' | 'PLAN' | 'REPORT' | 'CONTRACT' | 'OTHER' | 'REGULATION' | 'PROCEDURE' | 'POLICY' | 'AUTHORIZATION';
export const KIND: Record<LetterKind, string> = {
  LETTER: 'Công văn', SUBMISSION: 'Tờ trình', DECISION: 'Quyết định', NOTICE: 'Thông báo', MINUTES: 'Biên bản',
  INVITATION: 'Giấy mời', PLAN: 'Kế hoạch', REPORT: 'Báo cáo', CONTRACT: 'Hợp đồng', OTHER: 'Văn bản khác',
  REGULATION: 'Quy chế', PROCEDURE: 'Quy trình', POLICY: 'Quy định', AUTHORIZATION: 'Giấy ủy quyền',
};
/** Internal rules: they may replace, amend or repeal an earlier issued one (legal spec v3 §2.2). */
export const RULE_KINDS: LetterKind[] = ['REGULATION', 'PROCEDURE', 'POLICY', 'DECISION'];
export type ReplaceMode = 'REPLACE' | 'AMEND' | 'REPEAL';
export const REPLACE_MODE: Record<ReplaceMode, string> = { REPLACE: 'Thay thế', AMEND: 'Sửa đổi, bổ sung', REPEAL: 'Bãi bỏ' };
/** «đã bị thay thế», said of the older rule. */
export const SUPERSEDED: Record<ReplaceMode, string> = { REPLACE: 'Đã bị thay thế', AMEND: 'Đã được sửa đổi', REPEAL: 'Đã bị bãi bỏ' };
export const KIND_OPTIONS: Option[] = Object.entries(KIND).map(([value, label]) => ({ value, label }));

export type LetterStatus = 'NEW' | 'OPEN' | 'ANSWERED' | 'CLOSED' | 'DRAFT' | 'PENDING' | 'SIGNED';
export const STATUS_IN: Partial<Record<LetterStatus, { label: string; tone: Tone }>> = {
  NEW: { label: 'Chờ phân công', tone: 'info' }, OPEN: { label: 'Đang xử lý', tone: 'warning' }, ANSWERED: { label: 'Đã trả lời', tone: 'success' }, CLOSED: { label: 'Đã xử lý', tone: 'neutral' },
};
export const STATUS_OUT: Partial<Record<LetterStatus, { label: string; tone: Tone }>> = {
  DRAFT: { label: 'Dự thảo', tone: 'neutral' }, PENDING: { label: 'Chờ ký', tone: 'warning' }, SIGNED: { label: 'Chờ phát hành', tone: 'info' }, CLOSED: { label: 'Đã phát hành', tone: 'success' },
};
/** A letter out waiting for its signature but already numbered by Hành chính says so (spec v3: Đã kiểm tra – Đã cấp số – Đã ký – Đã phát hành). */
export const statusOf = (l: { direction: 'IN' | 'OUT'; status: LetterStatus; number?: string }) =>
  l.direction === 'OUT' && l.status === 'PENDING' && l.number ? { label: 'Đã cấp số, chờ ký', tone: 'info' as Tone } : (l.direction === 'IN' ? STATUS_IN : STATUS_OUT)[l.status] ?? { label: l.status, tone: 'neutral' as Tone };

export interface LetterRow {
  id: string; direction: 'IN' | 'OUT'; kind: LetterKind; seq: number | null; year: number | null; number: string; issuedOn: string; receivedOn: string | null;
  counterpart: string; subject: string; summary: string; body: string; projectCode: string | null; entityCode: string | null; fromState: boolean; urgent: boolean; confidential: boolean; legalReview: boolean;
  replyDue: string | null; status: LetterStatus; note: string; requestId: string | null; signedAt: string | null; stamped: boolean; routedAt: string | null;
  replyToId: string | null; recordId: string | null; read: boolean; createdAt: string;
  numberedAt: string | null; replacesId: string | null; replaceMode: ReplaceMode | null; effectiveOn: string | null;
  supersededById: string | null; supersededOn: string | null; supersededMode: ReplaceMode | null;
}

/** «12/2027» for a letter in: the office's own running number. */
export const regNo = (l: Pick<LetterRow, 'seq' | 'year'>) => (l.seq ? `${l.seq}/${l.year}` : '');

export const loadPeople = (q: string) => api<Option[]>(`/api/meetings/people?q=${encodeURIComponent(q)}`);
