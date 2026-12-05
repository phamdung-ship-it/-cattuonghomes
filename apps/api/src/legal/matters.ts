/** CTG One SCR-P05-06/07 lists (LOAI_VV, TT_VV, LOAI_DB, VAI_BEN, LIEN_QUAN). */
export const MATTER_KINDS: Record<string, string> = {
  INSPECTION: 'Thanh tra', CHECK: 'Kiểm tra', STATE_AUDIT: 'Kiểm toán nhà nước', COMPLAINT: 'Khiếu nại', DENUNCIATION: 'Tố cáo', DISPUTE: 'Tranh chấp',
  LITIGATION: 'Tố tụng', ARBITRATION: 'Trọng tài', INCIDENT: 'Sự cố pháp lý',
};
export const MATTER_STATUS: Record<string, string> = { OPEN: 'Mới mở', IN_PROGRESS: 'Đang xử lý', PAUSED: 'Tạm dừng', CLOSED: 'Đã kết thúc' };
export const EVENT_KINDS: Record<string, string> = {
  DOC_IN: 'Nhận văn bản', DOC_OUT: 'Gửi văn bản', MEETING: 'Làm việc', MEDIATION: 'Hoà giải', HEARING: 'Phiên toà', CONCLUSION: 'Kết luận', DECISION: 'Quyết định', ENFORCEMENT: 'Thi hành', OTHER: 'Khác',
};
export const PARTY_ROLES: Record<string, string> = { CLAIMANT: 'Nguyên đơn', RESPONDENT: 'Bị đơn', COMPLAINANT: 'Người khiếu nại', RELATED: 'Bên liên quan', AGENCY: 'Cơ quan', LAWYER: 'Luật sư', OTHER: 'Khác' };
export const RELEVANCE: Record<string, string> = { DIRECT: 'Trực tiếp', INDIRECT: 'Gián tiếp', ADVERSE: 'Bất lợi' };
export const ASSESSMENT_STATUS: Record<string, string> = { DRAFT: 'Nháp', PENDING: 'Chờ duyệt', APPROVED: 'Đã duyệt', RETURNED: 'Trả lại' };

/** The next open deadline of a case and how many days remain (negative: late), for «Mốc sắp tới». */
export function nextMilestone(events: { deadlineOn: string | null; doneAt: Date | string | null; legalDeadline: boolean }[], today: string) {
  const open = events.filter((e) => e.deadlineOn && !e.doneAt).sort((a, b) => a.deadlineOn!.localeCompare(b.deadlineOn!));
  const e = open[0];
  if (!e) return null;
  return { on: e.deadlineOn!, legal: e.legalDeadline, daysLeft: Math.round((Date.parse(e.deadlineOn!) - Date.parse(today)) / 864e5) };
}

/** Pháp chế (legal.cases) reads every case; anyone else only the cases granted to them, while the grant runs. */
export const grantLive = (a: { validTo: string | null }, today: string) => !a.validTo || a.validTo >= today;
