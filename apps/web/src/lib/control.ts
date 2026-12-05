'use client';

import { api, type Option } from '@home/ui';
import { useEffect, useState } from 'react';
import { loadSeats, seatOptions } from './people';

const options = (labels: Record<string, string>): Option[] => Object.entries(labels).map(([value, label]) => ({ value, label }));

export const RISK_CATEGORY: Record<string, string> = {
  STRATEGY: 'Chiến lược', LEGAL: 'Pháp lý', FINANCE: 'Tài chính', PROJECT: 'Dự án', OPERATIONS: 'Vận hành', TECHNOLOGY: 'Công nghệ', PEOPLE: 'Con người', FRAUD: 'Gian lận',
};
export const RISK_CATEGORY_OPTIONS = options(RISK_CATEGORY);
export const RISK_LEVEL: Record<string, string> = { HIGH: 'Cao', MEDIUM: 'Trung bình', LOW: 'Thấp' };
const SCALE_WORDS = ['Rất thấp', 'Thấp', 'Trung bình', 'Cao', 'Rất cao'];
export const SCALE_OPTIONS: Option[] = SCALE_WORDS.map((w, i) => ({ value: String(i + 1), label: `${i + 1} – ${w}` }));

export const CHECK_STATUS: Record<string, string> = {
  PLANNED: 'Lên kế hoạch', NOTIFIED: 'Đã thông báo', FIELDWORK: 'Đang kiểm tra', DRAFT_REPORT: 'Dự thảo kết luận', CONCLUDED: 'Đã kết luận', CANCELLED: 'Đã huỷ',
};
export const CHECK_STATUS_OPTIONS = options(CHECK_STATUS);
export const SEVERITY: Record<string, string> = { HIGH: 'Cao', MEDIUM: 'Trung bình', LOW: 'Thấp' };
export const SEVERITY_OPTIONS = options(SEVERITY);
export const ACTION_STATUS: Record<string, string> = { OPEN: 'Đang khắc phục', DONE: 'Chờ xác minh', VERIFIED: 'Đã đóng' };
export const ACTION_STATUS_OPTIONS = options(ACTION_STATUS);
export const ANOMALY_STATUS: Record<string, string> = { NEW: 'Mới', CHECKING: 'Đang kiểm tra', CLEARED: 'Không vi phạm', VIOLATION: 'Vi phạm' };
export const ANOMALY_STATUS_OPTIONS = options(ANOMALY_STATUS);
export const PLAN_STATUS: Record<string, string> = { DRAFT: 'Đang soạn', SUBMITTED: 'Đã trình Ban Kiểm soát', APPROVED: 'Đã phê duyệt' };
export const METHOD: Record<string, string> = { ONSITE: 'Tại chỗ', REMOTE: 'Từ xa', BOTH: 'Tại chỗ kết hợp từ xa' };
export const METHOD_OPTIONS = options(METHOD);
export const QUARTER_OPTIONS: Option[] = [1, 2, 3, 4].map((q) => ({ value: String(q), label: `Quý ${q}` }));
export const ROLE_LABEL: Record<string, string> = { APPROVE: 'Được duyệt', CHECK_ONLY: 'Chỉ kiểm soát', NEVER: 'Chỉ xem' };

/** Seats as pick-list options, by title. */
export function useSeatOptions(): Option[] {
  const [seats, setSeats] = useState<Option[]>([]);
  useEffect(() => { loadSeats().then((s) => setSeats(seatOptions(s)), () => setSeats([])); }, []);
  return seats;
}

/** Departments as pick-list options. A handful. */
export function useDepartmentOptions(): Option[] {
  const [rows, setRows] = useState<Option[]>([]);
  useEffect(() => {
    api<{ code: string; name: string }[]>('/api/departments/options').then((d) => setRows(d.map((x) => ({ value: x.code, label: x.name }))), () => setRows([]));
  }, []);
  return rows;
}
