'use client';

import { api, Badge, confirm, RowAction, toast, type Option, type Tone } from '@home/ui';
import { ExternalLink, Send, Undo2 } from 'lucide-react';
import { useRouter } from 'next/navigation';

export type RecordStatus = 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'ISSUED';
export const RECORD_STATUS: Record<RecordStatus, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Nháp', tone: 'neutral' }, PENDING: { label: 'Chờ duyệt', tone: 'warning' }, APPROVED: { label: 'Đã duyệt', tone: 'success' }, REJECTED: { label: 'Trả lại', tone: 'danger' }, ISSUED: { label: 'Đã phát hành', tone: 'info' },
};
export const StatusBadge = ({ s }: { s: RecordStatus }) => <Badge tone={RECORD_STATUS[s].tone}>{RECORD_STATUS[s].label}</Badge>;
export const editable = (s: RecordStatus) => s === 'DRAFT' || s === 'REJECTED';

export const PACKAGE_TYPES: Record<string, { name: string; group: 'TU_VAN' | 'XAY_DUNG' }> = {
  'LGT-TV': { name: 'Tư vấn', group: 'TU_VAN' }, 'LGT-DV': { name: 'Dịch vụ phi tư vấn', group: 'TU_VAN' }, 'LGT-XL': { name: 'Xây lắp', group: 'XAY_DUNG' },
  'LGT-TB': { name: 'Thiết bị, mua sắm hàng hóa', group: 'XAY_DUNG' }, 'LGT-HH': { name: 'Hỗn hợp', group: 'XAY_DUNG' }, 'LGT-EPC': { name: 'EPC', group: 'XAY_DUNG' },
};
/** L25 02/12: consultancy headings, in the project's order of work (the API sorts by it). */
export const CONSULT_KINDS: Record<string, string> = {
  QUY_HOACH: 'Tư vấn quy hoạch', KS_DIA_HINH: 'Tư vấn khảo sát địa hình', KS_DIA_CHAT: 'Tư vấn khảo sát địa chất', NCKT_TKCS: 'Tư vấn lập báo cáo NCKT, TKCS',
  DTM: 'Tư vấn ĐTM', THAM_TRA_TKCS: 'Tư vấn thẩm tra TKCS', THAM_DINH_TKCS: 'Tư vấn thẩm định TKCS', TK_BVTC: 'Tư vấn thiết kế bản vẽ thi công',
  THAM_TRA_BVTC: 'Tư vấn thẩm tra TK BVTC', THAM_DINH_BVTC: 'Tư vấn thẩm định TK BVTC', THAM_TRA_DU_TOAN: 'Tư vấn thẩm tra dự toán, TMĐT',
  GIAM_SAT: 'Tư vấn giám sát', QLDA: 'Tư vấn quản lý dự án', KHAC: 'Tư vấn khác',
};
export const SELECTION_METHODS: Record<string, string> = {
  'HTLC-CDT': 'Chỉ định thầu', 'HTLC-CGCT': 'Chào giá cạnh tranh', 'HTLC-DTRR': 'Đấu thầu rộng rãi', 'HTLC-TTH': 'Tự thực hiện',
};
export const PACKAGE_STATUS: Record<string, { label: string; tone: Tone }> = {
  PLANNED: { label: 'Chưa lựa chọn', tone: 'neutral' }, SELECTING: { label: 'Đang lựa chọn nhà thầu', tone: 'warning' }, AWARDED: { label: 'Đã có kết quả', tone: 'info' },
  SIGNED: { label: 'Đã ký hợp đồng', tone: 'success' }, CANCELLED: { label: 'Đã hủy', tone: 'danger' }, MERGED: { label: 'Đã gộp, tách', tone: 'neutral' },
};
export const PARTS: Record<string, string> = { NOXH: 'Phần NOXH', KDTM: 'Phần KDTM', COMMON: 'Phần chung' };
export const LEVEL: Record<'RED' | 'YELLOW', { label: string; tone: Tone }> = { RED: { label: 'Đỏ', tone: 'danger' }, YELLOW: { label: 'Vàng', tone: 'warning' } };
export const opts = (m: Record<string, string | { name: string } | { label: string }>): Option[] =>
  Object.entries(m).map(([value, x]) => ({ value, label: typeof x === 'string' ? x : 'name' in x ? x.name : x.label }));
export const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v.toLocaleString('vi-VN')}%`);
export const whole = (v: number | null | undefined) => (v === null || v === undefined ? null : String(Math.round(v)));

/** «Gửi duyệt», «Rút về», «Hồ sơ duyệt» for any record on the matrix, from its API path. */
export function FlowActions({ path, status, requestId, label, onChange }: { path: string; status: RecordStatus; requestId: string | null; label: string; onChange: () => void }) {
  const router = useRouter();
  const post = (to: string, ok: string) => api(`${path}/${to}`, { method: 'POST', body: {} }).then(() => { toast.success(ok); onChange(); }, (e: Error) => toast.error(e.message));
  return (
    <>
      {editable(status) && <RowAction label="Gửi duyệt" icon={<Send />} onClick={async () => { if (await confirm(`Gửi duyệt ${label}?`)) await post('submit', 'Đã gửi duyệt'); }} />}
      {status === 'PENDING' && <RowAction label="Rút về" icon={<Undo2 />} onClick={async () => { if (await confirm(`Rút ${label} về nháp?`)) await post('withdraw', 'Đã rút về'); }} />}
      {requestId && <RowAction label="Hồ sơ duyệt" icon={<ExternalLink />} onClick={() => router.push(`/phe-duyet/${requestId}`)} />}
    </>
  );
}
