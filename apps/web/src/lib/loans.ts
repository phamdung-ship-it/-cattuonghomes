import { api, type Option, type Tone } from '@home/ui';
import { useEffect, useState } from 'react';

export type DueState = 'settled' | 'overdue' | 'd7' | 'd30' | 'later';
export const DUE_STATE: Record<DueState, { label: string; tone: Tone }> = {
  overdue: { label: 'Quá hạn', tone: 'danger' }, d7: { label: 'Đến hạn ≤ 7 ngày', tone: 'warning' }, d30: { label: 'Đến hạn ≤ 30 ngày', tone: 'violet' },
  later: { label: 'Chưa đến hạn', tone: 'info' }, settled: { label: 'Đã tất toán', tone: 'success' },
};
export const LIMIT_STATUS: Record<'ACTIVE' | 'RENEWED' | 'CLOSED', { label: string; tone: Tone }> = {
  ACTIVE: { label: 'Đang hiệu lực', tone: 'info' }, RENEWED: { label: 'Đã tái tục', tone: 'success' }, CLOSED: { label: 'Đã đóng', tone: 'neutral' },
};
export const GUARANTEE_KIND: Record<'ADVANCE' | 'PERFORMANCE' | 'WARRANTY' | 'BUYER' | 'OTHER', string> = {
  ADVANCE: 'Bảo lãnh tạm ứng', PERFORMANCE: 'Bảo lãnh thực hiện hợp đồng', WARRANTY: 'Bảo lãnh bảo hành', BUYER: 'Bảo lãnh cho người mua nhà', OTHER: 'Bảo lãnh khác',
};
export const rateLabel = (r: string | null) => (r ? `${Number(r).toLocaleString('vi-VN')}%` : null);

/** The legal entities a loan can be in the name of. */
export function useEntities(): Option[] {
  const [list, setList] = useState<Option[]>([]);
  useEffect(() => { void api<{ items: { code: string; name: string }[] }>('/api/legal-entities?size=100').then((r) => setList(r.items.map((e) => ({ value: e.code, label: e.name, hint: e.code }))), () => undefined); }, []);
  return list;
}
