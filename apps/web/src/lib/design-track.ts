import type { Option, Tone } from '@home/ui';

/** The Khối's disciplines and design steps (design/design.ts on the API). */
export const DISCIPLINE: Record<string, string> = {
  TONG_HOP: 'Tổng hợp', KIEN_TRUC: 'Kiến trúc', KET_CAU: 'Kết cấu', DIEN: 'Điện', CAP_THOAT_NUOC: 'Cấp thoát nước', PCCC: 'Phòng cháy', HTKT: 'Hạ tầng kỹ thuật',
  CO_DIEN: 'Cơ điện', NOI_THAT: 'Nội thất', CANH_QUAN: 'Cảnh quan', DIA_HINH: 'Khảo sát địa hình', DIA_CHAT: 'Khảo sát địa chất', KHAC: 'Khác',
};
export const STEP: Record<string, string> = {
  KHAO_SAT: 'Khảo sát', NHIEM_VU_TK: 'Nhiệm vụ thiết kế', QUY_HOACH_TMB: 'Quy hoạch, tổng mặt bằng', BCNCKT_TKCS: 'Báo cáo NCKT, thiết kế cơ sở',
  TK_TRIEN_KHAI: 'Thiết kế triển khai', DAU_NOI_HTKT: 'Thỏa thuận đấu nối', HOAN_CONG: 'Hoàn công',
};
export const options = (m: Record<string, string>): Option[] => Object.entries(m).map(([value, label]) => ({ value, label }));

export const REV_STATUS: Record<string, { label: string; tone: Tone }> = {
  DRAFTING: { label: 'Đang lập', tone: 'warning' }, SUBMITTED: { label: 'Đã nộp', tone: 'info' }, APPROVED: { label: 'Đã phê duyệt', tone: 'success' }, STOPPED: { label: 'Dừng', tone: 'neutral' },
};
export const REV_EVENT: Record<string, string> = { REVIEW: 'Thẩm tra', APPRAISAL: 'Thẩm định', APPROVAL: 'Phê duyệt', STOP: 'Dừng' };
export const REVISION_KIND: Record<string, string> = { ISSUE: 'Phát hành', ADJUST: 'Điều chỉnh', ASBUILT: 'Hoàn công' };
export const ORIGIN: Record<string, string> = { MANUAL: 'Nhập tay', PASTE: 'Dán từ Excel', FILE: 'Nạp từ thư mục' };

export const CHANGE_STAGE: Record<string, { label: string; tone: Tone }> = {
  OPEN: { label: 'Đang mở', tone: 'info' }, HALTED: { label: 'Đang dừng thi công', tone: 'danger' }, APPROVING: { label: 'Đang trình duyệt', tone: 'warning' },
  DRAWINGS: { label: 'Chờ bản vẽ điều chỉnh', tone: 'violet' }, CLOSED: { label: 'Đã đóng', tone: 'neutral' },
};
export const ASBUILT: Record<string, { label: string; tone: Tone }> = {
  MISSING: { label: 'Còn thay đổi chưa thể hiện', tone: 'danger' }, WAITING: { label: 'Chờ hoàn công', tone: 'warning' }, DONE: { label: 'Đã hoàn công', tone: 'success' }, NONE: { label: 'Không có thay đổi', tone: 'neutral' },
};
export const BRIEF_STATUS: Record<string, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Nháp', tone: 'neutral' }, PENDING: { label: 'Chờ duyệt', tone: 'warning' }, APPROVED: { label: 'Đã duyệt', tone: 'success' }, RETURNED: { label: 'Bị trả lại', tone: 'danger' },
};

export const BOOK_KIND: Record<string, string> = { VL: 'Vật liệu', NC: 'Nhân công', M: 'Ca máy', DM: 'Định mức', HS: 'Hệ số', GOP: 'Bộ gộp' };
export const BOOK_STATUS: Record<string, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Nháp', tone: 'neutral' }, PENDING: { label: 'Chờ duyệt', tone: 'warning' }, EFFECTIVE: { label: 'Hiệu lực', tone: 'success' }, EXPIRED: { label: 'Hết hiệu lực', tone: 'neutral' },
};
export const APPROVAL: Record<string, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Nháp', tone: 'neutral' }, PENDING: { label: 'Chờ duyệt', tone: 'warning' }, APPROVED: { label: 'Đã duyệt', tone: 'success' }, RETURNED: { label: 'Bị trả lại', tone: 'danger' }, REPLACED: { label: 'Đã thay thế', tone: 'neutral' },
};
export const CALC: Record<string, { label: string; tone: Tone }> = {
  OK: { label: 'Đã tính', tone: 'success' }, BLOCKED: { label: 'Chặn: thiếu giá', tone: 'danger' }, NOT_RUN: { label: 'Chưa tính', tone: 'neutral' },
};
export const RATE_TYPE: Record<string, string> = {
  CHI_PHI_CHUNG: 'Chi phí chung', NHA_TAM: 'Nhà tạm', KL_KHONG_XD: 'Công việc không xác định được khối lượng', TNCTTT: 'Thu nhập chịu thuế tính trước', GTGT: 'Thuế GTGT', VL_KHAC: 'Vật liệu khác', MAY_KHAC: 'Máy khác', LAM_TRON_TONG: 'Làm tròn tổng',
};
export const RULE_KIND: Record<string, string> = { DO: 'Đo từ mô hình', SUY: 'Suy ra từ quy tắc khác', NHAP: 'Nhập tay' };
export const RESOURCE_TYPE: Record<string, string> = { VL: 'Vật liệu', NC: 'Nhân công', M: 'Máy' };

const vnd = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });
const qty = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 4 });
export const money = (n: number | null | undefined) => (n === null || n === undefined ? '—' : vnd.format(n));
export const quantity = (n: number | null | undefined) => (n === null || n === undefined ? '—' : qty.format(n));
/** «2026-09» → «Giá tháng 09/2026»; a year alone stays a year. */
export const periodLabel = (p: string) => (/^\d{4}-\d{2}$/.test(p) ? `Giá tháng ${p.slice(5)}/${p.slice(0, 4)}` : p ? `Năm ${p}` : '—');
