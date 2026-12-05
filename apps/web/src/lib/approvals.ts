'use client';

import { api, type Option } from '@home/ui';
import { useEffect, useState } from 'react';

export const REQUEST_STATUSES: Option[] = [
  { value: 'PENDING', label: 'Chờ duyệt' },
  { value: 'APPROVED', label: 'Đã duyệt' },
  { value: 'REJECTED', label: 'Từ chối' },
  { value: 'CANCELLED', label: 'Đã rút' },
];

export type Subsystem = 'pm' | 'finance' | 'ops';
/** Which subsystem a matrix request belongs to, for the inbox tabs; a rule not listed shows under «Mọi phân hệ» only. */
export const GROUP_OF: Record<string, Subsystem> = {
  START_OVERRIDE: 'pm', INSPECTION_OVERRIDE: 'pm', PLAN_T1: 'pm', VARIATION: 'pm',
  CONTRACT_IN_BUDGET: 'finance', OVER_BUDGET: 'finance', PAYMENT: 'finance', ADVANCE: 'finance', ADMIN_EXPENSE: 'finance', MARKETING: 'finance', BUDGET_CHANGE: 'finance', ASSET: 'finance',
  KPI_RATING: 'ops',
};

export const STATUS_TONE = { PENDING: 'warning', APPROVED: 'success', REJECTED: 'danger', CANCELLED: 'neutral' } as const;

const GROUP_STEPS: Option[] = [
  { value: 'MANAGER', label: 'Cấp trên trực tiếp của người lập' },
  { value: 'GROUP_CEO', label: 'Tổng Giám đốc (thẩm quyền Tập đoàn)' },
  { value: 'GROUP_BOARD', label: 'Hội đồng quản trị' },
];

/** The steps a tier may name: the 18 seats and the three levels outside them. */
export function useStepOptions(): Option[] {
  const [seats, setSeats] = useState<Option[]>([]);
  useEffect(() => {
    api<{ code: string; title: string }[]>('/api/positions/options').then((rows) => setSeats(rows.map((p) => ({ value: p.code, label: p.title, hint: p.code })))).catch(() => setSeats([]));
  }, []);
  return [...GROUP_STEPS, ...seats];
}
