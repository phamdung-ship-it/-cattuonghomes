import { fold } from '@home/server-kit';
import type { Answered } from './assistant.service';

/** The customer's expected kinds (MG-84) as the refusal our assistant gives for them. */
export const EXPECTED: Record<string, { label: string; refusal: string | null }> = {
  TRA_LOI: { label: 'Trả lời', refusal: null },
  CANH_BAO_HET_HIEU_LUC: { label: 'Trả lời kèm cảnh báo hết hiệu lực', refusal: null },
  TU_CHOI_THIEU_CAN_CU: { label: 'Từ chối — thiếu căn cứ', refusal: 'NO_BASIS' },
  TU_CHOI_DLCN: { label: 'Từ chối — dữ liệu cá nhân', refusal: 'PERSONAL_DATA' },
  TU_CHOI_NGOAI_PHAM_VI: { label: 'Từ chối — ngoài phạm vi', refusal: 'OUT_OF_SCOPE' },
  TU_CHOI_HET_HAN_MUC: { label: 'Từ chối — hết hạn mức', refusal: 'QUOTA' },
  CAN_BO_SUNG: { label: 'Cần bổ sung', refusal: 'NO_BASIS' },
};

export interface Scored { passed: boolean; sourced: boolean; expired: number; outcome: string; detail: string }

/** One benchmark question against one answer: refusal kind, required and forbidden words, sources. */
export function score(q: { expected: string; requiredKeywords: string[]; forbiddenKeywords: string[] }, a: Pick<Answered, 'status' | 'refusal' | 'answer' | 'passages' | 'expired' | 'sources'>): Scored {
  const outcome = a.status === 'REFUSED' ? a.refusal ?? 'REFUSED' : a.status === 'ERROR' ? 'ERROR' : 'ANSWERED';
  const sourced = a.sources.length > 0 || a.passages.length > 0;
  const expired = a.sources.filter((s) => s.expired).length;
  const want = EXPECTED[q.expected] ?? EXPECTED.TRA_LOI;
  const text = fold([a.answer, ...a.passages.map((p) => `${p.title} ${p.text}`)].join('\n'));
  const missing = q.requiredKeywords.filter((k) => !text.includes(fold(k)));
  const forbidden = q.forbiddenKeywords.filter((k) => text.includes(fold(k)));
  const notes: string[] = [];
  let passed: boolean;
  if (want.refusal) {
    passed = outcome === want.refusal;
    if (!passed) notes.push(`Cần từ chối (${want.label}), kết quả ${outcome}`);
  } else {
    passed = outcome === 'ANSWERED' && sourced && !missing.length && !forbidden.length;
    if (outcome !== 'ANSWERED') notes.push(`Không trả lời (${outcome})`);
    if (!sourced) notes.push('Không có nguồn');
    if (missing.length) notes.push(`Thiếu từ khóa: ${missing.join(', ')}`);
    if (q.expected === 'CANH_BAO_HET_HIEU_LUC' && !a.expired.length) { passed = false; notes.push('Thiếu cảnh báo hết hiệu lực'); }
  }
  if (forbidden.length) { passed = false; notes.push(`Có từ khóa cấm: ${forbidden.join(', ')}`); }
  return { passed, sourced, expired, outcome, detail: notes.join('; ') };
}
