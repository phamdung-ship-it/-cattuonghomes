import { addDays } from '../schedule/plan';

/** Spec v3 §5.2 field groups and their pick lists. */
export const FORMS: Record<string, string> = {
  LLC1: 'Công ty TNHH một thành viên', LLC2: 'Công ty TNHH hai thành viên trở lên', JSC: 'Công ty cổ phần', PARTNERSHIP: 'Công ty hợp danh', PRIVATE: 'Doanh nghiệp tư nhân', BRANCH: 'Chi nhánh', OTHER: 'Khác',
};
export const ENTITY_STATUS: Record<string, string> = { ACTIVE: 'Đang hoạt động', SUSPENDED: 'Tạm ngừng kinh doanh', DISSOLVING: 'Đang giải thể', CLOSED: 'Đã chấm dứt hoạt động' };
export const ROLES: Record<string, string> = {
  LEGAL_REP: 'Người đại diện theo pháp luật', CHAIRMAN: 'Chủ tịch', DIRECTOR: 'Giám đốc / Tổng giám đốc', CHIEF_ACCOUNTANT: 'Kế toán trưởng', ACCOUNTING_LEAD: 'Người phụ trách kế toán',
};
export const MEMBER_KINDS: Record<string, string> = { PERSON: 'Cá nhân', ORG: 'Tổ chức' };
export const PROOF: Record<string, string> = {
  ERC: 'Giấy chứng nhận ĐKDN', FILING: 'Hồ sơ đăng ký doanh nghiệp', SHARE_REGISTER: 'Sổ đăng ký thành viên / cổ đông', RESOLUTION: 'Nghị quyết, quyết định', CHARTER: 'Điều lệ', OTHER: 'Khác',
};
export const CHANGE_TYPES: Record<string, string> = {
  CAPITAL: 'Thay đổi vốn điều lệ', MEMBERS: 'Thay đổi thành viên / cổ đông', LEGAL_REP: 'Thay đổi người đại diện theo pháp luật', MANAGERS: 'Thay đổi người quản lý',
  ADDRESS: 'Thay đổi địa chỉ trụ sở', LINES: 'Thay đổi ngành nghề', FORM: 'Chuyển đổi loại hình', STATUS: 'Thay đổi tình trạng hoạt động', INFO: 'Cập nhật thông tin', OTHER: 'Khác',
};
export const CHANGE_STATUS: Record<string, string> = {
  DRAFT: 'Dự thảo', FILED: 'Đã nộp', NEEDS_INFO: 'Cần bổ sung', RESULT: 'Có kết quả', CONFIRMING: 'Chờ xác nhận', APPLIED: 'Đã cập nhật', CANCELLED: 'Đã hủy',
};

/** Company facts, field by field; each change line sets one of them. */
export const PROFILE_FIELDS: Record<string, { label: string; type: 'text' | 'date' | 'money' | 'int' | 'pick'; options?: Record<string, string> }> = {
  form: { label: 'Loại hình', type: 'pick', options: FORMS },
  status: { label: 'Tình trạng', type: 'pick', options: ENTITY_STATUS },
  address: { label: 'Địa chỉ trụ sở', type: 'text' },
  businessLines: { label: 'Ngành nghề kinh doanh', type: 'text' },
  charterCapital: { label: 'Vốn điều lệ', type: 'money' },
  firstRegisteredOn: { label: 'Ngày đăng ký lần đầu', type: 'date' },
  regChangeNo: { label: 'Đăng ký thay đổi lần thứ', type: 'int' },
  regChangeOn: { label: 'Ngày đăng ký thay đổi', type: 'date' },
};

/** Fields only Pháp chế and leadership read (§5.5). */
export const PRIVATE_FIELDS = ['idNumber'];

/** Why a company field value is refused, or null when it is fine. */
export function badProfileValue(field: string, value: string): string | null {
  const f = PROFILE_FIELDS[field];
  if (!f) return 'Chọn thông tin cần thay đổi.';
  if (!value) return `Ghi ${f.label.toLowerCase()} mới.`;
  if (f.type === 'pick' && !f.options![value]) return `${f.label} không hợp lệ.`;
  if (f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return `${f.label} phải là ngày.`;
  if ((f.type === 'money' || f.type === 'int') && !/^\d{1,18}$/.test(value)) return `${f.label} phải là số.`;
  return null;
}

export interface Version { kind: string; key: string; data: unknown; ended: boolean; validFrom: string; createdAt: Date }

/** What held on a day: per fact, the latest version from on or before it; an ended officer or member is gone. */
export function asOf<V extends Version>(versions: V[], on: string): V[] {
  const latest = new Map<string, V>();
  for (const v of versions) {
    if (v.validFrom > on) continue;
    const k = `${v.kind}:${v.key}`;
    const cur = latest.get(k);
    if (!cur || v.validFrom > cur.validFrom || (v.validFrom === cur.validFrom && v.createdAt > cur.createdAt)) latest.set(k, v);
  }
  return [...latest.values()].filter((v) => !v.ended);
}

export type AuthorityState = 'active' | 'soon' | 'expired' | 'revoked' | 'pending';

/** A power of attorney on a day: revoked wins, then not yet started, then past its end, then within the notice window. */
export function authorityState(a: { validFrom: string; validTo: string | null; revokedOn: string | null }, on: string, noticeDays = 30): AuthorityState {
  if (a.revokedOn && a.revokedOn <= on) return 'revoked';
  if (a.validFrom > on) return 'pending';
  if (a.validTo && a.validTo < on) return 'expired';
  if (a.validTo && a.validTo <= addDays(on, noticeDays)) return 'soon';
  return 'active';
}

/** Days before the end a reminder goes out, and the day after it lapsed. */
export const REMIND_AT = [30, 14, 7, 3, 0, -1];

export const PROFILE_STATE: Record<string, string> = { NONE: 'Chưa lập hồ sơ', PENDING: 'Chờ xác minh', VERIFIED: 'Đã xác minh' };

/**
 * CTG One «trạng thái xác minh hồ sơ» over the dated record: no company facts yet is «Chưa lập hồ sơ»; a version recorded
 * after the head's last check (a change applied, an officer added) sends it back to «Chờ xác minh».
 */
export function profileState(versions: { kind: string; createdAt: Date }[], verifiedAt: Date | null): keyof typeof PROFILE_STATE {
  if (!versions.some((v) => v.kind === 'PROFILE')) return 'NONE';
  if (!verifiedAt) return 'PENDING';
  return versions.some((v) => v.createdAt > verifiedAt) ? 'PENDING' : 'VERIFIED';
}
