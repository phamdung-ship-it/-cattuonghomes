/** CTG One SCR-P04-04 lists and the rule that a file alone never makes a condition «Đáp ứng» (KT10). */

export const LICENCE_TYPES: Record<string, string> = {
  ERC: 'Giấy chứng nhận đăng ký doanh nghiệp', REAL_ESTATE: 'Đủ điều kiện kinh doanh bất động sản', CONSTRUCTION: 'Giấy phép xây dựng', FIRE: 'Nghiệm thu, chứng nhận phòng cháy chữa cháy',
  ENVIRONMENT: 'Giấy phép môi trường', CAPABILITY: 'Chứng chỉ năng lực tổ chức', OTHER: 'Khác',
};
export const CONDITION_STATUS: Record<string, string> = { UNASSESSED: 'Chưa đánh giá', MET: 'Đáp ứng', NOT_MET: 'Không đáp ứng', EVIDENCE_EXPIRED: 'Hết hạn chứng cứ', NA: 'Không áp dụng' };
export const EVIDENCE_RESULT: Record<string, string> = { UNCHECKED: 'Chưa kiểm', VALID: 'Hợp lệ', INVALID: 'Không hợp lệ' };

export interface EvidenceFacts { result: string; validTo: string | null }

/**
 * A personal certificate offered as evidence lasts as long as the certificate itself and counts only while it stays
 * verified: editing the certificate clears its verification, so evidence resting on it waits for that again.
 */
export function evidenceFacts(result: string, validTo: string | null, cert: { validTo: string | null; verified: boolean } | null): EvidenceFacts {
  return cert ? { result: cert.verified ? result : 'UNCHECKED', validTo: cert.validTo } : { result, validTo };
}

/** Valid evidence still in force today: checked «Hợp lệ» and not past its own end date. */
export const liveEvidence = (e: EvidenceFacts[], today: string) => e.some((x) => x.result === 'VALID' && (!x.validTo || x.validTo >= today));

/** What the condition shows today: a «Đáp ứng» whose valid evidence has since lapsed reads «Hết hạn chứng cứ». */
export function conditionState(status: string, evidence: EvidenceFacts[], today: string): string {
  return status === 'MET' && !liveEvidence(evidence, today) ? 'EVIDENCE_EXPIRED' : status;
}

/** Why a status cannot be set, or null: «Đáp ứng» needs valid, checked, unexpired evidence. */
export function statusBlock(to: string, evidence: EvidenceFacts[], today: string): string | null {
  if (to === 'MET' && !liveEvidence(evidence, today)) return 'Chỉ đặt «Đáp ứng» khi có bằng chứng đã kiểm hợp lệ và còn hạn — có tệp chưa phải là đáp ứng.';
  if (to === 'EVIDENCE_EXPIRED') return 'Trạng thái này do hệ thống tính khi bằng chứng hết hạn.';
  return null;
}

/** «Tình trạng hạn» of a licence. */
export function expiryOf(validTo: string | null, revoked: boolean, today: string, noticeDays: number, plus: (d: string, n: number) => string): string {
  if (revoked) return 'REVOKED';
  if (!validTo) return 'NO_END';
  if (validTo < today) return 'EXPIRED';
  return validTo <= plus(today, noticeDays) ? 'SOON' : 'VALID';
}
export const EXPIRY: Record<string, string> = { VALID: 'Còn hạn', SOON: 'Sắp hết hạn', EXPIRED: 'Hết hạn', NO_END: 'Không thời hạn', REVOKED: 'Đã thu hồi' };
