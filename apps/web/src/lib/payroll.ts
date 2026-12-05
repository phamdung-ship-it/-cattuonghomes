import type { Tone } from '@home/ui';

export type RequestKind = 'ANNUAL_LEAVE' | 'SICK_LEAVE' | 'PAID_LEAVE' | 'UNPAID_LEAVE' | 'TRIP' | 'OVERTIME' | 'CORRECTION' | 'REMOTE';

export const REQUEST_KINDS: { value: RequestKind; label: string }[] = [
  { value: 'ANNUAL_LEAVE', label: 'Nghỉ phép năm' },
  { value: 'SICK_LEAVE', label: 'Nghỉ ốm' },
  { value: 'PAID_LEAVE', label: 'Nghỉ việc riêng có lương' },
  { value: 'UNPAID_LEAVE', label: 'Nghỉ không lương' },
  { value: 'TRIP', label: 'Công tác' },
  { value: 'OVERTIME', label: 'Làm thêm giờ' },
  { value: 'CORRECTION', label: 'Quên chấm công' },
  { value: 'REMOTE', label: 'Làm việc từ xa' },
];

export const REQUEST_STATUS: Record<string, { label: string; tone: Tone }> = {
  PENDING: { label: 'Chờ duyệt', tone: 'warning' },
  APPROVED: { label: 'Đã duyệt', tone: 'success' },
  REJECTED: { label: 'Bị từ chối', tone: 'danger' },
  CANCELLED: { label: 'Đã rút', tone: 'neutral' },
};

export const PERIOD_STATUS: Record<string, { label: string; tone: Tone }> = {
  OPEN: { label: 'Chưa chốt công', tone: 'neutral' },
  CONFIRMING: { label: 'Chờ xác nhận công', tone: 'warning' },
  CALCULATED: { label: 'Đã tính lương', tone: 'info' },
  PENDING: { label: 'Chờ duyệt', tone: 'warning' },
  APPROVED: { label: 'Đã duyệt', tone: 'success' },
  PAID: { label: 'Đã chi', tone: 'success' },
};

export interface PayLine { key: string; label: string; amount: number; note?: string }

export const vnMonth = (m: string) => `Tháng ${Number(m.slice(5))}/${m.slice(0, 4)}`;
export const thisMonth = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 7);
export const shiftMonth = (m: string, n: number) => {
  const d = new Date(`${m}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};
export const days = (n: number) => (Number.isInteger(n) ? String(n) : n.toLocaleString('vi-VN'));

/** «Pháp nhân ký HĐ» filter of the payroll and insurance sheets: '' is every company, '-' the people with no contract company. */
export const NO_ENTITY = '-';
export function entityOptions(entities: { code: string; name: string }[], rows: { entity: string | null }[]) {
  return [
    { value: '', label: 'Tất cả pháp nhân' },
    ...entities.map((e) => ({ value: e.code, label: `${e.code} – ${e.name}` })),
    ...(rows.some((r) => !r.entity) ? [{ value: NO_ENTITY, label: 'Chưa ghi pháp nhân trên HĐLĐ' }] : []),
  ];
}
export const byEntity = <T extends { entity: string | null }>(rows: T[], entity: string) => (entity ? rows.filter((r) => (entity === NO_ENTITY ? !r.entity : r.entity === entity)) : rows);
