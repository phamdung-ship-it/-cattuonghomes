import type { Tone } from '@home/ui';

export type Group = 'CORE' | 'LEAD' | 'PRO';
export interface Shared { id: string; code: string; name: string; group: Group; groupLabel: string; definition: string; levels: Record<string, string> }
export interface Jd { purpose?: string; duties?: string; kpis?: string; requirements?: string; aiTools?: string }
export interface Seat { code: string; title: string; department: string; jd: Jd; levels: Record<string, number>; specialist: { id: string; name: string; evidence: string; level: number }[] }
export interface Framework { canEdit: boolean; shared: Shared[]; positions: Seat[] }

export type ReviewState = 'SELF' | 'MANAGER' | 'DONE';
export const REVIEW_STATE: Record<ReviewState, { label: string; tone: Tone }> = {
  SELF: { label: 'Chờ tự đánh giá', tone: 'warning' }, MANAGER: { label: 'Chờ trưởng bộ phận', tone: 'info' }, DONE: { label: 'Đã đánh giá', tone: 'success' },
};
export const ROUND_STATE: Record<'OPEN' | 'PENDING' | 'APPROVED', { label: string; tone: Tone }> = {
  OPEN: { label: 'Đang đánh giá', tone: 'info' }, PENDING: { label: 'Chờ Giám đốc duyệt', tone: 'warning' }, APPROVED: { label: 'Đã duyệt', tone: 'success' },
};
export const LEVELS = ['1 – Nhận biết', '2 – Cơ bản', '3 – Thành thạo', '4 – Nâng cao', '5 – Chuyên gia'];
export const LEVEL_OPTIONS = LEVELS.map((label, i) => ({ value: String(i + 1), label }));
export const JD_PARTS: [keyof Jd, string][] = [['purpose', 'Mục tiêu vị trí'], ['duties', 'Nhiệm vụ chính'], ['kpis', 'KPI đề xuất'], ['requirements', 'Yêu cầu năng lực'], ['aiTools', 'Công cụ AI bắt buộc']];
export const METHOD: Record<'ON_JOB' | 'COACHING' | 'COURSE', string> = { ON_JOB: 'Học trên việc', COACHING: 'Kèm cặp', COURSE: 'Khoá học' };
