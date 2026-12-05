/** CTG One SCR-P05-01…05 lists and the rules that turn a period's facts into its two separate columns (KT11). */

export const BASIS_KINDS: Record<string, string> = { LAW: 'Pháp luật', INTERNAL: 'Quy chế nội bộ', CONTRACT: 'Hợp đồng', LICENCE: 'Giấy phép', CONDITION: 'Điều kiện kinh doanh' };
export const AREAS: Record<string, string> = {
  GENERAL: 'Chung', ENTERPRISE: 'Doanh nghiệp', TAX: 'Thuế – tài chính', LABOUR: 'Lao động', LAND: 'Đất đai – xây dựng', ENVIRONMENT: 'Môi trường',
  DATA: 'Dữ liệu cá nhân', SOFTWARE_AI: 'Phần mềm – AI', CONTRACT: 'Hợp đồng', INVESTMENT: 'Đầu tư', FIRE: 'Phòng cháy chữa cháy', HOUSING: 'Quản lý nhà', OTHER: 'Khác',
};
export const SEVERITY: Record<string, string> = { LOW: 'Thấp', MEDIUM: 'Trung bình', HIGH: 'Cao', CRITICAL: 'Nghiêm trọng' };
export const EVIDENCE_KINDS: Record<string, string> = { REPORT: 'Báo cáo', FORM: 'Biểu mẫu', VOUCHER: 'Chứng từ', AGENCY_CONFIRMATION: 'Xác nhận của cơ quan', MINUTES: 'Biên bản', OTHER: 'Khác' };
export const CHECK_RESULTS: Record<string, string> = {
  PASS: 'Đạt', MISSING: 'Thiếu', WRONG_PERIOD: 'Sai kỳ', WRONG_UNIT: 'Sai đơn vị', MISMATCH: 'Không khớp số liệu', UNCHECKED: 'Chưa kiểm',
};
export const CHANNELS: Record<string, string> = { ONLINE: 'Cổng dịch vụ công', EMAIL: 'Thư điện tử', POST: 'Bưu điện', IN_PERSON: 'Nộp trực tiếp', SOFTWARE: 'Phần mềm chuyên ngành', OTHER: 'Khác' };
/** OPEN … the period waits for the owner; SUBMITTED / CHECKING with Pháp chế; ACCEPTED, FAILED, EXEMPT are final. */
export const FINAL = ['ACCEPTED', 'FAILED', 'EXEMPT'];

export type Tone = 'neutral' | 'info' | 'warning' | 'danger' | 'success' | 'violet';

export interface PeriodFacts {
  status: string; dueOn: string; internalDueOn: string | null; requestedAt: Date | string | null; reminderCount: number; submittedOn: string | null; reviewNote: string; files: number;
}

/** «Tiếp nhận hồ sơ»: having files is only «received», never «complied». */
export function receiptState(p: PeriodFacts, today: string): { label: string; tone: Tone } {
  if (p.status === 'NEEDS_INFO') return { label: 'Yêu cầu bổ sung', tone: 'warning' };
  if (p.submittedOn && p.status !== 'OPEN') return { label: `Đã nhận hồ sơ ${p.submittedOn.split('-').reverse().join('/')}${p.files ? ` · ${p.files} tệp` : ''}`, tone: 'info' };
  if (FINAL.includes(p.status)) return { label: '—', tone: 'neutral' };
  if (p.dueOn < today) return { label: 'Quá hạn — chưa nộp', tone: 'danger' };
  if (!p.requestedAt) return { label: 'Chưa gửi yêu cầu', tone: 'neutral' };
  return p.reminderCount > 0 ? { label: `Đã nhắc (${p.reminderCount})`, tone: 'warning' } : { label: 'Đã gửi yêu cầu', tone: 'info' };
}

/** «Kết luận tuân thủ»: only a person's confirmation makes a period «Đã tuân thủ». */
export function verdictState(p: PeriodFacts, today: string): { label: string; tone: Tone } {
  if (p.status === 'ACCEPTED') return { label: 'Đã tuân thủ', tone: 'success' };
  if (p.status === 'FAILED') return { label: 'Không đạt', tone: 'danger' };
  if (p.status === 'EXEMPT') return { label: 'Miễn', tone: 'neutral' };
  if (p.dueOn < today) return { label: 'Quá hạn', tone: 'danger' };
  if (p.status === 'CHECKING') return { label: 'Đang kiểm tra', tone: 'violet' };
  return { label: 'Chưa kiểm tra', tone: 'neutral' };
}

export interface ChecklistFacts { id: string; name: string; required: boolean; submissions: number; result: string | null; checkedById: string | null }

/**
 * Why «Xác nhận tuân thủ» is not open yet, or null when it is: every required component filed and checked «Đạt», and the
 * person confirming is not the one who checked (CTG One QĐ-BA-10). A duty without a checklist needs one filing.
 */
export function confirmBlock(items: ChecklistFacts[], submissions: number, userId: string): { missing: string[]; reason: string } | null {
  const required = items.filter((i) => i.required);
  if (!items.length) return submissions ? null : { missing: [], reason: 'Chưa có lần nộp nào.' };
  const missing = required.filter((i) => !i.submissions).map((i) => i.name);
  if (missing.length) return { missing, reason: `Còn thiếu: ${missing.join('; ')}.` };
  const notPassed = required.filter((i) => i.result !== 'PASS').map((i) => i.name);
  if (notPassed.length) return { missing: [], reason: `Chưa kiểm Đạt: ${notPassed.join('; ')}.` };
  if (required.some((i) => i.checkedById === userId)) return { missing: [], reason: 'Người xác nhận phải khác người kiểm tra checklist.' };
  return null;
}

/** «2026-M11» → «Tháng 11/2026», «2026-Q4» → «Quý 4/2026»; legacy keys («2026-11», a date) read as they are. */
export function periodLabel(key: string): string {
  // A period of a duty kept per project or entity is «2026-M10 · DA-001».
  const [base, ...where] = key.split(' · ');
  if (where.length) return `${periodLabel(base!)} · ${where.join(' · ')}`;
  const m = /^(\d{4})-(W|M|Q|H)(\d{1,2})$/.exec(key);
  if (!m) return key;
  const n = Number(m[3]);
  return `${{ W: 'Tuần', M: 'Tháng', Q: 'Quý', H: '6 tháng' }[m[2] as 'W']} ${m[2] === 'H' ? (n === 1 ? 'đầu' : 'cuối') : n}/${m[1]}`;
}

/** CTG One dieu_kien_kich_hoat operators. */
export const ACTIVATION_OPS: Record<string, string> = {
  EQ: 'bằng', NE: 'khác', HAS: 'có', NOT_HAS: 'không có', GT: 'lớn hơn', LT: 'nhỏ hơn', IN: 'thuộc danh sách', CONTAINS: 'chứa',
};
export interface Activation { field: string; op: string; value?: string }

const norm = (v: unknown) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
const present = (v: unknown) => v !== undefined && v !== null && v !== '' && v !== false && !(Array.isArray(v) && !v.length);
const num = (v: unknown) => (typeof v === 'number' ? v : Number(String(v ?? '').replace(',', '.')));

/**
 * CTG One dieuKienThoa: every condition must hold (AND); none means always. A missing attribute fails every operator but
 * «không có», so a project whose record lacks the field is left out rather than guessed in.
 */
export function meetsActivation(conditions: Activation[] | null | undefined, attrs: Record<string, unknown>): boolean {
  for (const c of conditions ?? []) {
    if (!c?.field) continue;
    const v = attrs[c.field];
    let ok: boolean;
    switch (c.op) {
      case 'HAS': ok = present(v) && norm(v) !== 'khong'; break;
      case 'NOT_HAS': ok = !present(v) || norm(v) === 'khong'; break;
      case 'NE': ok = present(v) && norm(v) !== norm(c.value); break;
      case 'GT': ok = present(v) && Number.isFinite(num(v)) && num(v) > num(c.value); break;
      case 'LT': ok = present(v) && Number.isFinite(num(v)) && num(v) < num(c.value); break;
      case 'IN': ok = String(c.value ?? '').split(',').map(norm).includes(norm(v)); break;
      case 'CONTAINS': ok = norm(v).includes(norm(c.value)); break;
      default: ok = norm(v) === norm(c.value);
    }
    if (!ok) return false;
  }
  return true;
}

export interface ScopeDuty { entityCode: string | null; entityCodes: string[]; objectKind: string | null; objectIds: string[]; activation: Activation[] }
export interface ScopeObject { id: string; code: string; kind: string; entityCode: string | null; projectCode: string | null; active: boolean; attributes: Record<string, unknown> }
export interface Target { objectId: string | null; entityCode: string | null; suffix: string | null }

/**
 * CTG One cacDichApDung: where a regular period opens. A duty kept per project or site opens one on each active object of
 * that kind it covers (picked by hand, else all, within its entities) whose attributes meet the activation conditions; a
 * duty over several entities opens one per entity; otherwise the single period of today. Suffix null keeps the old key.
 */
export function dutyTargets(d: ScopeDuty, objects: ScopeObject[]): Target[] {
  const entities = d.entityCodes.length ? d.entityCodes : d.entityCode ? [d.entityCode] : null;
  if (d.objectKind) {
    return objects
      .filter((o) => o.active && o.kind === d.objectKind && (!d.objectIds.length || d.objectIds.includes(o.id)) && (!entities || (!!o.entityCode && entities.includes(o.entityCode))))
      .filter((o) => meetsActivation(d.activation, { ...o.attributes, kind: o.kind, entityCode: o.entityCode, projectCode: o.projectCode }))
      .map((o) => ({ objectId: o.id, entityCode: o.entityCode, suffix: o.code }));
  }
  if (d.entityCodes.length) return d.entityCodes.map((e) => ({ objectId: null, entityCode: e, suffix: e }));
  return [{ objectId: null, entityCode: null, suffix: null }];
}
