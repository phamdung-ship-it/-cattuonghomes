import type { Tone } from '@home/ui';

export type MsStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'FILED' | 'DONE' | 'PAUSED' | 'NOT_APPLICABLE';
export type Color = 'RED' | 'YELLOW' | 'GREEN' | 'DONE' | 'NO_DATA' | 'NOT_DUE' | 'NOT_APPLICABLE';

export interface Milestone {
  id: string; code: string; defCode: string; name: string; phase: string; critical: boolean; criticalOrder: number | null; batch: number; allowBatches: boolean; gates: string[];
  wbsCode: string | null; applicable: boolean; notApplicableReason: string; ownerPosition: string | null; owner: string | null; status: MsStatus; statusLabel: string;
  plannedOn: string | null; plannedStartOn: string | null; forecastOn: string | null; actualStartOn: string | null; actualOn: string | null; noForecastReason: string;
  commitmentOn: string | null; commitmentDoc: string; deadlineParam: string | null; legalDeadline: string | null; legalDeadlineRule: string | null;
  proof: { id: string; label: string; pending: boolean; issuedOn: string | null } | null; reliability: string; lastUpdateAt: string | null; staleDays: number | null; taskId: string | null; note: string;
  prerequisites: string[]; prerequisitesOpen: boolean;
  expected: string | null; slip: number | null; due: boolean; color: Color; text: string; rule: string | null; complete: boolean; missing: string; overdueLegal: boolean; overdueCommit: boolean;
}

export const COLOR: Record<Color, { label: string; tone: Tone; bar: string }> = {
  RED: { label: 'Đỏ', tone: 'danger', bar: 'bg-danger' },
  YELLOW: { label: 'Vàng', tone: 'warning', bar: 'bg-warning' },
  GREEN: { label: 'Đúng kế hoạch', tone: 'info', bar: 'bg-info' },
  DONE: { label: 'Hoàn thành', tone: 'success', bar: 'bg-success' },
  NO_DATA: { label: 'Xám', tone: 'neutral', bar: 'bg-border-strong' },
  NOT_DUE: { label: 'Chưa thuộc kỳ đánh giá', tone: 'neutral', bar: 'bg-surface-2' },
  NOT_APPLICABLE: { label: 'Không áp dụng', tone: 'neutral', bar: 'bg-surface-2' },
};
export const MS_STATUS: Record<MsStatus, string> = {
  NOT_STARTED: 'Chưa bắt đầu', IN_PROGRESS: 'Đang thực hiện', FILED: 'Đã nộp hồ sơ, chờ cơ quan', DONE: 'Hoàn thành (có văn bản chứng minh)', PAUSED: 'Tạm dừng', NOT_APPLICABLE: 'Không áp dụng',
};
export const CAUSES = [
  { value: 'CO_QUAN', label: 'Do cơ quan nhà nước' }, { value: 'NOI_BO', label: 'Do CĐT, nội bộ' }, { value: 'NHA_THAU', label: 'Do tư vấn, nhà thầu' }, { value: 'GPMB', label: 'Do GPMB, người dân' },
  { value: 'PHAP_LUAT', label: 'Do thay đổi pháp luật' }, { value: 'TAI_CHINH', label: 'Do vốn, tài chính' }, { value: 'KE_HOACH', label: 'Kế hoạch ban đầu chưa sát' }, { value: 'KHAC', label: 'Khác' },
];
export const UPDATE_KIND: Record<string, string> = { WEEKLY: 'Định kỳ tuần', ADHOC: 'Đột xuất', INITIAL: 'Khởi tạo' };
export const UPDATE_STATUS: Record<string, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Nháp', tone: 'neutral' }, PENDING: { label: 'Chờ kiểm tra', tone: 'warning' }, APPROVED: { label: 'Đã duyệt', tone: 'success' }, RETURNED: { label: 'Trả lại', tone: 'danger' }, CANCELLED: { label: 'Hủy', tone: 'neutral' },
};
export const ALERT_LEVEL: Record<string, { label: string; tone: Tone }> = { RED: { label: 'Đỏ', tone: 'danger' }, YELLOW: { label: 'Vàng', tone: 'warning' }, INFO: { label: 'Thông tin', tone: 'info' } };
export const ALERT_STATUS: Record<string, { label: string; tone: Tone }> = {
  NEW: { label: 'Mới', tone: 'info' }, ACKNOWLEDGED: { label: 'Đã nhận', tone: 'violet' }, WORKING: { label: 'Đang xử lý', tone: 'warning' }, RESOLVED: { label: 'Đã xử lý', tone: 'success' },
  IGNORED: { label: 'Bỏ qua', tone: 'neutral' }, AUTO_CLOSED: { label: 'Tự đóng', tone: 'neutral' },
};
export const MODULES: Record<string, string> = { CM: 'Phần chung', T1: 'Kế hoạch và Tiến độ', T2: 'Quản lý thiết kế', T3: 'Dự toán, hợp đồng, thanh toán', T4: 'Giao thầu', T5: 'Pháp lý dự án', AI: 'Trợ lý AI' };
export const isoWeekLabel = (w: string | null) => (w ? `Tuần ${w.slice(6)}/${w.slice(0, 4)}` : '—');
