/** The Khối's disciplines (bộ môn) with the names our drawing register already used for the same ones. */
export const DISCIPLINES: Record<string, string> = {
  TONG_HOP: 'Tổng hợp', KIEN_TRUC: 'Kiến trúc', KET_CAU: 'Kết cấu', DIEN: 'Điện', CAP_THOAT_NUOC: 'Nước', PCCC: 'Phòng cháy', HTKT: 'Hạ tầng',
  CO_DIEN: 'Cơ điện', NOI_THAT: 'Nội thất', CANH_QUAN: 'Cảnh quan', DIA_HINH: 'Khảo sát địa hình', DIA_CHAT: 'Khảo sát địa chất', KHAC: 'Khác',
};
/** Our drawing register stores the discipline by name; this finds the code a name stands for. */
export const disciplineOf = (name: string) => Object.entries(DISCIPLINES).find(([, v]) => v === name)?.[0] ?? null;

export const DESIGN_STEPS: Record<string, string> = {
  KHAO_SAT: 'Khảo sát', NHIEM_VU_TK: 'Nhiệm vụ thiết kế', QUY_HOACH_TMB: 'Quy hoạch, tổng mặt bằng', BCNCKT_TKCS: 'Báo cáo NCKT, thiết kế cơ sở',
  TK_TRIEN_KHAI: 'Thiết kế triển khai', DAU_NOI_HTKT: 'Thỏa thuận đấu nối', HOAN_CONG: 'Hoàn công',
};
export const REV_STATUS: Record<string, string> = { DRAFTING: 'Đang lập', SUBMITTED: 'Đã nộp', APPROVED: 'Đã phê duyệt', STOPPED: 'Dừng' };
export const REVISION_KINDS = ['ISSUE', 'ADJUST', 'ASBUILT'] as const;

/** The four questions of catalogue CHTDTK that decide whether a change is minor or major (Luật Xây dựng, NĐ 175/2024). */
export const LEGAL_QUESTIONS = [
  'Thay đổi có làm thay đổi chỉ tiêu quy hoạch, kiến trúc đã được duyệt (mật độ, tầng cao, chức năng)?',
  'Thay đổi có làm thay đổi giải pháp kết cấu chịu lực, an toàn công trình hoặc PCCC?',
  'Thay đổi có làm vượt tổng mức đầu tư hoặc dự toán đã được duyệt?',
  'Thay đổi có phải thẩm định lại theo quy định (thiết kế sau thiết kế cơ sở)?',
];

/** Steps of a change on the five tabs: open, halted, in approval, waiting for adjusted drawings, closed. */
export function changeStage(c: { status: string; kind: string | null; halted: boolean; closedAt: Date | null }, drawingsDone: boolean) {
  if (c.closedAt) return 'CLOSED';
  if (c.halted) return 'HALTED';
  if (c.status === 'PENDING') return 'APPROVING';
  if (c.status === 'APPROVED' && !drawingsDone) return 'DRAWINGS';
  return 'OPEN';
}
