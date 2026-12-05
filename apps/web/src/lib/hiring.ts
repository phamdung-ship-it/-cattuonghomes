import type { Tone } from '@home/ui';

export type HiringState = 'PENDING' | 'APPROVED' | 'CLOSED' | 'CANCELLED';
export const HIRING_STATE: Record<HiringState, { label: string; tone: Tone }> = {
  PENDING: { label: 'Chờ duyệt', tone: 'warning' }, APPROVED: { label: 'Đang tuyển', tone: 'info' }, CLOSED: { label: 'Đã đủ người', tone: 'success' }, CANCELLED: { label: 'Đã huỷ', tone: 'neutral' },
};
export type Stage = 'NEW' | 'SHORTLIST' | 'INTERVIEW' | 'OFFER' | 'HIRED' | 'REJECTED';
export const STAGE: Record<Stage, { label: string; tone: Tone }> = {
  NEW: { label: 'Mới nhận hồ sơ', tone: 'neutral' }, SHORTLIST: { label: 'Danh sách ngắn', tone: 'info' }, INTERVIEW: { label: 'Đã phỏng vấn', tone: 'info' },
  OFFER: { label: 'Thư mời', tone: 'warning' }, HIRED: { label: 'Đã nhận việc', tone: 'success' }, REJECTED: { label: 'Không chọn', tone: 'neutral' },
};
export const RESULT: Record<'PASS' | 'EXTEND' | 'FAIL', string> = { PASS: 'Đạt, ký hợp đồng chính thức', EXTEND: 'Kéo dài thử việc', FAIL: 'Không đạt' };
export const ONBOARDING: [string, string][] = [
  ['rules', 'Nội quy, quy chế Khối'], ['erp', 'Hướng dẫn dùng ERP'], ['ai', 'Trợ lý AI của vị trí'], ['safety', 'An toàn lao động'], ['account', 'Nhận tài khoản'], ['device', 'Nhận thiết bị'],
];
export interface Scale { grade: string; step: number; amount: number }
export const GRADE_OPTIONS = ['N1', 'N2', 'N3', 'N4', 'N5'].map((g) => ({ value: g, label: g }));
export const STEP_OPTIONS = [1, 2, 3, 4, 5].map((s) => ({ value: String(s), label: `Bậc ${s}` }));
