import type { Tone } from '@home/ui';

export type MeetingKind = 'EXECUTIVE' | 'PROJECT' | 'BSC' | 'OTHER';

export const KIND: Record<MeetingKind, { label: string; tone: Tone }> = {
  EXECUTIVE: { label: 'Điều hành tuần', tone: 'info' },
  PROJECT: { label: 'Dự án tháng', tone: 'success' },
  BSC: { label: 'BSC quý', tone: 'warning' },
  OTHER: { label: 'Khác', tone: 'neutral' },
};

export const KIND_OPTIONS = (Object.keys(KIND) as MeetingKind[]).map((k) => ({ value: k, label: KIND[k].label }));

export const CADENCE_OPTIONS = [
  { value: 'WEEKLY', label: 'Hằng tuần' },
  { value: 'MONTHLY', label: 'Tuần đầu tháng' },
  { value: 'QUARTERLY', label: 'Tháng đầu quý' },
];

export const WEEKDAY_OPTIONS = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật'].map((label, i) => ({ value: String(i + 1), label }));
