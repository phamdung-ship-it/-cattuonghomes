import { api, type Option } from '@home/ui';

const options = (labels: Record<string, string>): Option[] => Object.entries(labels).map(([value, label]) => ({ value, label }));

export const LEAD_SOURCE: Record<string, string> = { ADS: 'Quảng cáo', FACEBOOK: 'Facebook', ZALO: 'Zalo', WEBSITE: 'Website', AGENT: 'Sàn, đại lý', REFERRAL: 'Giới thiệu', EVENT: 'Sự kiện', WALK_IN: 'Khách đến trực tiếp', OTHER: 'Khác' };
export const LEAD_STATUS: Record<string, string> = { NEW: 'Mới', ASSIGNED: 'Đã phân bổ', CONTACTED: 'Đã liên hệ', QUALIFIED: 'Tiềm năng', CONVERTED: 'Đã chốt', LOST: 'Thất bại' };
export const INTERACTION_KIND: Record<string, string> = { CALL: 'Gọi điện', MEETING: 'Gặp trực tiếp', MESSAGE: 'Nhắn tin', EMAIL: 'Email', NOTE: 'Ghi chú', VISIT: 'Đi xem dự án' };
export const CUSTOMER_KIND: Record<string, string> = { PERSON: 'Cá nhân', ORGANIZATION: 'Tổ chức' };
export const CHANNEL: Record<string, string> = { FACEBOOK: 'Facebook', GOOGLE: 'Google', ZALO: 'Zalo', TIKTOK: 'TikTok', WEBSITE: 'Website', EVENT: 'Sự kiện', PRESS: 'Báo chí', OTHER: 'Khác' };
export const CAMPAIGN_STATUS: Record<string, string> = { DRAFT: 'Nháp', IN_APPROVAL: 'Chờ duyệt', APPROVED: 'Đã duyệt' };
export const COMMISSION_STATUS: Record<string, string> = { DRAFT: 'Nháp', IN_APPROVAL: 'Chờ duyệt', APPROVED: 'Đã duyệt', PAID: 'Đã chi' };
export const TICKET_KIND: Record<string, string> = { REQUEST: 'Yêu cầu', COMPLAINT: 'Khiếu nại', WARRANTY: 'Bảo hành' };
export const TICKET_CATEGORY: Record<string, string> = { MONEY: 'Giao dịch, tiền', QUALITY: 'Chất lượng, kỹ thuật', LEGAL: 'Pháp lý, sổ đỏ', STAFF: 'Thái độ phục vụ', OTHER: 'Khác' };
export const TICKET_CHANNEL: Record<string, string> = { HOTLINE: 'Hotline', EMAIL: 'Email', ZALO: 'Zalo', APP: 'Ứng dụng', AGENT: 'Qua đại lý', WALK_IN: 'Tại văn phòng', HANDOVER: 'Khi bàn giao' };
export const TICKET_DEPARTMENT: Record<string, string> = { CSKH: 'CSKH', TECH: 'Kỹ thuật', SALES: 'Kinh doanh', ACCOUNTING: 'Kế toán', BQL: 'Ban quản lý tòa nhà' };
export const TICKET_PLAN: Record<string, string> = { PENDING: 'Chờ duyệt phương án', APPROVED: 'Phương án đã duyệt', RETURNED: 'Phương án bị trả lại' };
export const TICKET_STATUS: Record<string, string> = { OPEN: 'Mới tiếp nhận', IN_PROGRESS: 'Đang xử lý', ANSWERED: 'Đã trả lời', ESCALATED: 'Báo Giám đốc Khối', CLOSED: 'Đã đóng' };
export const TITLE_STEP: Record<string, string> = { SUBMITTED: 'Nộp hồ sơ', TAX: 'Nộp thuế', ISSUED: 'Cấp sổ', DELIVERED: 'Giao sổ' };
export const BOOKING_STATUS: Record<string, string> = { PENDING_APPROVAL: 'Chờ duyệt', HELD: 'Giữ chỗ', DEPOSITED: 'Đã cọc', CONVERTED: 'Đã lên hợp đồng', EXPIRED: 'Hết hạn', CANCELLED: 'Đã huỷ' };
export const CONTRACT_STATUS: Record<string, string> = { DRAFT: 'Nháp', LEGAL_REVIEW: 'Pháp chế rà soát', READY: 'Chờ ký', SIGNED: 'Đã ký', LIQUIDATING: 'Đang thanh lý', LIQUIDATED: 'Đã thanh lý', CANCELLED: 'Đã huỷ' };

export const SOURCE_OPTIONS = options(LEAD_SOURCE);
export const LEAD_STATUS_OPTIONS = options(LEAD_STATUS);
export const INTERACTION_OPTIONS = options(INTERACTION_KIND);
export const CUSTOMER_KIND_OPTIONS = options(CUSTOMER_KIND);
export const CHANNEL_OPTIONS = options(CHANNEL);
export const TICKET_KIND_OPTIONS = options(TICKET_KIND);
export const TICKET_CATEGORY_OPTIONS = options(TICKET_CATEGORY);
export const TICKET_CHANNEL_OPTIONS = options(TICKET_CHANNEL);
export const TICKET_DEPARTMENT_OPTIONS = options(TICKET_DEPARTMENT);
export const TICKET_STATUS_OPTIONS = options(TICKET_STATUS);
export const TITLE_STEP_OPTIONS = options(TITLE_STEP);

export interface LeadMeta { projects: Option[]; campaigns: Option[]; agents: Option[]; staff: Option[]; agentId: string | null; ban: string[] }

/** A unit picker across projects: «căn liên quan» of a contact. */
export const loadUnitOptions = (q: string) => api<{ items: { id: string; code: string; projectCode: string }[] }>(`/api/sale/units?size=20&q=${encodeURIComponent(q)}`).then((r) => r.items.map((u) => ({ value: u.id, label: `${u.code} · dự án ${u.projectCode}` })));
export const loadCustomers = (q: string) => api<Option[]>(`/api/sale/customers/options?q=${encodeURIComponent(q)}`);

/** The last twelve months, newest first, as `YYYY-MM`. */
export function recentMonths(now = new Date()): Option[] {
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    return { value, label: `Tháng ${value.slice(5)}/${value.slice(0, 4)}` };
  });
}

/** Their «Tình trạng» of a customer, prospect steps first. Keys match CUSTOMER_STAGES in the API. */
export const CUSTOMER_STAGE: Record<string, string> = {
  NEW: 'Mới', CARING: 'Đang chăm sóc', VISIT: 'Hẹn tham quan', HOT: 'Quan tâm cao', NO_NEED: 'Không có nhu cầu', FILED: 'Đã nộp HSMN', APPROVED: 'SXD duyệt HS',
  TO_SIGN: 'Chờ ký HĐMB', SIGNED: 'Đã ký HĐMB', PAY_2: 'Thanh toán đợt 2', PAY_3: 'Thanh toán đợt 3', TO_HAND_OVER: 'Chờ bàn giao', HANDED_OVER: 'Đã bàn giao',
  TO_LIQUIDATE: 'Làm đơn thanh lý', LIQUIDATED: 'Đã thanh lý', TITLE_FILED: 'Đã nộp hồ sơ làm sổ', TITLE_ISSUED: 'Đã ra sổ',
};
export const CUSTOMER_STAGE_OPTIONS = Object.entries(CUSTOMER_STAGE).map(([value, label]) => ({ value, label }));
export const NOXH_GROUP: Record<string, string> = {
  LOW_INCOME: 'Người thu nhập thấp tại đô thị', WORKER: 'Công nhân, người lao động KCN', CIVIL_SERVANT: 'Cán bộ, công chức, viên chức', ARMED_FORCES: 'Lực lượng vũ trang',
  POOR: 'Hộ nghèo, cận nghèo', OTHER: 'Đối tượng khác theo quy định',
};
