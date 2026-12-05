import type { Tone } from '@home/ui';

export type RecordState = 'OPEN' | 'CLOSED' | 'EXPIRED' | 'DESTROYING' | 'DESTROYED';
export const RECORD_STATE: Record<RecordState, { label: string; tone: Tone }> = {
  OPEN: { label: 'Đang lập', tone: 'info' }, CLOSED: { label: 'Đã đóng, đang lưu', tone: 'neutral' }, EXPIRED: { label: 'Hết hạn lưu', tone: 'warning' },
  DESTROYING: { label: 'Chờ duyệt huỷ', tone: 'warning' }, DESTROYED: { label: 'Đã huỷ', tone: 'danger' },
};

export interface RecordRow {
  id: string; code: string; year: number; title: string; department: string; projectCode: string | null; retentionYears: number | null; place: string;
  closedOn: string | null; destroyedOn: string | null; destroyCouncil: string; destroyRequestId: string | null; keepUntil: number | null; state: RecordState;
}

export const keepLabel = (r: Pick<RecordRow, 'retentionYears' | 'keepUntil'>) => (r.retentionYears === null ? 'Vĩnh viễn' : `${r.retentionYears} năm (đến hết ${r.keepUntil})`);
