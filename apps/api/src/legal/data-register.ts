/** Spec v3 SCR-P05-08 pick lists (One's LOAI_HD, LOAI_DG, TT_SC). */
export const DATA_KINDS: Record<string, string> = { PERSONAL_DATA: 'Xử lý dữ liệu cá nhân', SOFTWARE: 'Phần mềm', AI: 'Hệ thống AI', TRANSFER_ABROAD: 'Chuyển dữ liệu cá nhân ra nước ngoài' };
export const ASSESSMENT_KINDS: Record<string, string> = {
  PROCESSING: 'Đánh giá tác động xử lý dữ liệu cá nhân', TRANSFER: 'Đánh giá tác động chuyển ra nước ngoài', AI_RISK: 'Đánh giá rủi ro AI', OTHER: 'Khác',
};
export const INCIDENT_STATUS: Record<string, string> = { NEW: 'Mới', HANDLING: 'Đang xử lý', NOTIFIED: 'Đã thông báo', CLOSED: 'Đóng' };

/**
 * The Luật 91/2025/QH15 (Bảo vệ dữ liệu cá nhân, in force 01/01/2026) checklist, requirement by system. The wording names
 * the duty only; Pháp chế ties each line to its article in the law library.
 */
export const DATA_REQUIREMENTS: Record<string, { label: string; kinds: string[] }> = {
  BASIS: { label: 'Có cơ sở xử lý hợp pháp (sự đồng ý hoặc trường hợp luật cho phép)', kinds: ['PERSONAL_DATA', 'TRANSFER_ABROAD', 'AI'] },
  NOTICE: { label: 'Thông báo cho chủ thể dữ liệu về việc xử lý', kinds: ['PERSONAL_DATA', 'TRANSFER_ABROAD', 'AI'] },
  PURPOSE: { label: 'Mục đích xử lý rõ ràng, chỉ thu thập dữ liệu cần thiết', kinds: ['PERSONAL_DATA', 'TRANSFER_ABROAD', 'AI', 'SOFTWARE'] },
  IMPACT: { label: 'Lập hồ sơ đánh giá tác động xử lý dữ liệu cá nhân', kinds: ['PERSONAL_DATA', 'AI'] },
  TRANSFER: { label: 'Lập hồ sơ đánh giá tác động chuyển dữ liệu ra nước ngoài', kinds: ['TRANSFER_ABROAD'] },
  PROCESSOR: { label: 'Có hợp đồng, thỏa thuận xử lý dữ liệu với bên xử lý', kinds: ['PERSONAL_DATA', 'TRANSFER_ABROAD', 'SOFTWARE', 'AI'] },
  SECURITY: { label: 'Biện pháp bảo vệ kỹ thuật, phân quyền truy cập', kinds: ['PERSONAL_DATA', 'TRANSFER_ABROAD', 'SOFTWARE', 'AI'] },
  SENSITIVE: { label: 'Biện pháp riêng cho dữ liệu cá nhân nhạy cảm', kinds: ['PERSONAL_DATA', 'TRANSFER_ABROAD', 'AI'] },
  RETENTION: { label: 'Thời hạn lưu trữ và xóa, hủy dữ liệu', kinds: ['PERSONAL_DATA', 'TRANSFER_ABROAD', 'SOFTWARE', 'AI'] },
  BREACH: { label: 'Quy trình thông báo vi phạm trong 72 giờ', kinds: ['PERSONAL_DATA', 'TRANSFER_ABROAD', 'SOFTWARE', 'AI'] },
  RIGHTS: { label: 'Tiếp nhận, xử lý yêu cầu của chủ thể dữ liệu (xem, sửa, xóa, rút đồng ý)', kinds: ['PERSONAL_DATA', 'AI'] },
  LICENCE: { label: 'Bản quyền, giấy phép sử dụng phần mềm còn hiệu lực', kinds: ['SOFTWARE', 'AI'] },
};
export const CHECK_RESULT: Record<string, string> = { YES: 'Đáp ứng', NO: 'Chưa đáp ứng', UNKNOWN: 'Chưa rõ', NA: 'Không áp dụng' };
export const AI_LEVEL: Record<string, string> = { LOW: 'Thấp', MEDIUM: 'Trung bình', HIGH: 'Cao' };
