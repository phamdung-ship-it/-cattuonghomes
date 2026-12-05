import { randomUUID } from 'node:crypto';
import { diffLines } from './common';

export const SOURCE_STATUS: Record<string, string> = {
  WAITING: 'Chờ Pháp chế tiếp nhận', REVIEWING: 'Pháp chế đang thẩm định', IN_APPROVAL: 'Chờ duyệt pháp lý', NEEDS_MORE: 'Pháp chế yêu cầu bổ sung',
  CLEARED: 'Pháp chế đã duyệt', REREVIEW: 'Thẩm định lại', CANCELLED: 'Đã huỷ',
};
export const CHANGE: Record<string, string> = { ADDED: 'Thêm', MISSING: 'Thiếu', MODIFIED: 'Sửa' };
export const LEVEL: Record<string, string> = { NONE: 'Không', LOW: 'Thấp', MEDIUM: 'Trung bình', HIGH: 'Cao', SEVERE: 'Nghiêm trọng' };
export const DECISION: Record<string, string> = { ACCEPT: 'Chấp nhận', REJECT: 'Không chấp nhận', EDIT: 'Yêu cầu sửa' };
export const OBLIGATION: Record<string, string> = { EXPIRY: 'Hết hạn', PAYMENT: 'Thanh toán', RENEWAL: 'Gia hạn / thanh lý', WARRANTY: 'Bảo hành', REPORT: 'Báo cáo / thông báo', OTHER: 'Khác' };

export interface Finding {
  id: string; kind: 'DEVIATION' | 'RISK'; clause: string; template: string; draft: string; change: string | null; level: string | null;
  basis: string; suggestion: string; decision: string | null; note: string;
}
export interface Obligation { id: string; kind: string; content: string; dueOn: string | null; owner: string; done: boolean }
export interface TextVersion { no: number; body: string; origin: 'SENT' | 'LEGAL' | 'SIGNED'; by: string | null; at: string }

/** The review's status as the sending module sees it (SCR-P03-08). */
export function sourceStatus(r: { status: string; round: number; aiAt: Date | null; texts: unknown }): string {
  if (r.status === 'CANCELLED' || r.status === 'REJECTED') return 'CANCELLED';
  if (r.status === 'CLEARED') return 'CLEARED';
  if (r.status === 'IN_APPROVAL') return 'IN_APPROVAL';
  if (r.status === 'RETURNED') return 'NEEDS_MORE';
  if (r.round > 1) return 'REREVIEW';
  return !r.aiAt && !(r.texts as unknown[]).length ? 'WAITING' : 'REVIEWING';
}

const clauseOf = (line: string) => /^(Điều\s+\d+[a-z]?|\d+(\.\d+)*\.?)/iu.exec(line.trim())?.[1]?.replace(/\.$/, '') ?? '';

/** Departures from the template: a missing template line and an added line under the same article read as one edit. */
export function deviations(template: string, draft: string): Finding[] {
  const { added, removed } = diffLines(template, draft);
  const out: Finding[] = [];
  const free = [...added];
  for (const t of removed) {
    const c = clauseOf(t);
    const i = c ? free.findIndex((d) => clauseOf(d) === c) : free.findIndex((d) => d.slice(0, 25) === t.slice(0, 25));
    const d = i >= 0 ? free.splice(i, 1)[0] : null;
    out.push(finding('DEVIATION', { clause: c, template: t, draft: d ?? '', change: d ? 'MODIFIED' : 'MISSING' }));
  }
  for (const d of free) out.push(finding('DEVIATION', { clause: clauseOf(d), draft: d, change: 'ADDED' }));
  return out.slice(0, 80);
}

export function finding(kind: Finding['kind'], f: Partial<Finding>): Finding {
  return { id: randomUUID(), kind, clause: '', template: '', draft: '', change: null, level: null, basis: '', suggestion: '', decision: null, note: '', ...f };
}

/** «Mức | Điều khoản | Rủi ro | Căn cứ | Đề xuất» lines from the AI, as risk findings; a line that does not split is kept whole. */
export function riskLines(text: string): Finding[] {
  const levels: Record<string, string> = { 'nghiêm trọng': 'SEVERE', cao: 'HIGH', 'trung bình': 'MEDIUM', thấp: 'LOW', không: 'NONE' };
  return text.split('\n').map((l) => l.replace(/^[-•*]\s*/, '').trim()).filter((l) => l.length > 5).slice(0, 30).map((l) => {
    const [lv, clause, risk, basis, suggestion] = l.split('|').map((x) => x.trim());
    const level = levels[(lv ?? '').toLowerCase()];
    return level ? finding('RISK', { level, clause: clause ?? '', draft: risk ?? '', basis: basis ?? '', suggestion: suggestion ?? '' }) : finding('RISK', { level: 'MEDIUM', draft: l });
  });
}

const KINDS: [RegExp, string][] = [[/thanh toán|tạm ứng|quyết toán/iu, 'PAYMENT'], [/bảo hành/iu, 'WARRANTY'], [/gia hạn|thanh lý/iu, 'RENEWAL'], [/hết hạn|hiệu lực đến|chấm dứt/iu, 'EXPIRY'], [/báo cáo|thông báo/iu, 'REPORT']];

/** Dated duties in a signed text: every line naming a date and a payment, warranty, renewal, expiry or notice. */
export function obligationsIn(text: string): Obligation[] {
  const out: Obligation[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(line);
    const kind = KINDS.find(([re]) => re.test(line))?.[1];
    if (!m || !kind) continue;
    out.push({ id: randomUUID(), kind, content: line.slice(0, 500), dueOn: `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`, owner: '', done: false });
  }
  return out.slice(0, 50);
}
