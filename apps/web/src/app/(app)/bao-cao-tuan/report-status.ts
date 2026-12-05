import type { Option, Tone } from '@home/ui';

export type ReportStatus = 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'RETURNED';

export const REPORT_STATUS: Record<ReportStatus, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Nháp', tone: 'neutral' },
  SUBMITTED: { label: 'Chờ xác nhận', tone: 'warning' },
  APPROVED: { label: 'Đã phát hành', tone: 'success' },
  RETURNED: { label: 'Bị trả lại', tone: 'danger' },
};
export const REPORT_STATUS_OPTIONS: Option[] = Object.entries(REPORT_STATUS).map(([value, s]) => ({ value, label: s.label }));
