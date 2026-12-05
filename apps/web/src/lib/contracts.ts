import { api, type Option, type Tone } from '@home/ui';

export type ContractStatus = 'DRAFT' | 'ACTIVE' | 'SUSPENDED' | 'CLOSED';
export const CONTRACT_STATUS: Record<ContractStatus, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Dự kiến ký', tone: 'neutral' }, ACTIVE: { label: 'Hiệu lực', tone: 'success' }, SUSPENDED: { label: 'Dừng, chờ thanh lý', tone: 'danger' }, CLOSED: { label: 'Đã thanh lý', tone: 'info' },
};

/** The customer's «Tình trạng»: worked out by the API from the status, a completion acceptance and the settled value. */
export const STAGE: Record<string, { label: string; tone: Tone }> = {
  NOT_SIGNED: { label: 'Chưa ký', tone: 'neutral' }, IN_PROGRESS: { label: 'Đang thực hiện', tone: 'info' }, ACCEPTED: { label: 'Đã nghiệm thu hoàn thành', tone: 'success' },
  LIQUIDATED: { label: 'Đã quyết toán, thanh lý', tone: 'neutral' }, TERMINATED: { label: 'Chấm dứt', tone: 'danger' },
};

export const FLAGS: Record<string, string> = {
  SUNK_COST: 'Chi phí chìm', RELATED_PARTY: 'Bên liên quan', HISTORY: 'Lịch sử', MISSING_COST_CODE: 'Thiếu gói/mã chi phí', PARTY_A_FIXED: 'Bên A đã sửa',
  OLD_BASIS: 'Căn cứ cũ', NEEDS_CONFIRMATION: 'Cần xác nhận', OVERPAID: 'Trả vượt',
};
/** The flags a person sets; the other two come from the figures. */
export const STORED_FLAGS = ['SUNK_COST', 'RELATED_PARTY', 'HISTORY', 'PARTY_A_FIXED', 'OLD_BASIS', 'NEEDS_CONFIRMATION'];
export const flagTone = (code: string): Tone => (code === 'OVERPAID' ? 'danger' : code === 'HISTORY' || code === 'NEEDS_CONFIRMATION' ? 'warning' : 'neutral');

export type Tier = 'A_B' | 'B_B1' | 'B1_B2' | 'OTHER';
export const TIER: Record<Tier, { short: string; label: string }> = {
  A_B: { short: 'A-B', label: 'A-B (chủ đầu tư → tổng thầu)' },
  B_B1: { short: "B-B'", label: "B-B' (tổng thầu → công ty con thi công)" },
  B1_B2: { short: "B'-B''", label: "B'-B'' (công ty con → nhà thầu ngoài)" },
  OTHER: { short: 'Khác', label: 'Khác' },
};

export type GroupStatus = 'DRAFT' | 'AWAITING_SIGNATURE' | 'EFFECTIVE' | 'IN_PROGRESS' | 'SUSPENDED' | 'COMPLETED' | 'SETTLED' | 'LIQUIDATED' | 'TERMINATED' | 'EXPIRED';
export const GROUP_STATUS: Record<GroupStatus, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Dự thảo', tone: 'neutral' }, AWAITING_SIGNATURE: { label: 'Chờ ký', tone: 'warning' }, EFFECTIVE: { label: 'Hiệu lực', tone: 'success' },
  IN_PROGRESS: { label: 'Đang thực hiện', tone: 'info' }, SUSPENDED: { label: 'Tạm dừng', tone: 'warning' }, COMPLETED: { label: 'Hoàn thành', tone: 'success' },
  SETTLED: { label: 'Quyết toán', tone: 'success' }, LIQUIDATED: { label: 'Thanh lý', tone: 'neutral' }, TERMINATED: { label: 'Chấm dứt', tone: 'danger' }, EXPIRED: { label: 'Hết hạn', tone: 'danger' },
};

export const options = (m: Record<string, string | { label: string }>): Option[] => Object.entries(m).map(([value, x]) => ({ value, label: typeof x === 'string' ? x : x.label }));

/** Cost codes MD-09 as «CP5.03 · Khảo sát địa hình», level-2 codes only: a contract books on a leaf. */
export async function costCodeOptions(q: string): Promise<Option[]> {
  const page = await api<{ items: { code: string; name: string }[] }>(`/api/cost-codes?size=50&level=2&active=true${q ? `&q=${encodeURIComponent(q)}` : ''}`);
  return page.items.map((c) => ({ value: c.code, label: c.name, hint: c.code }));
}

/** Every page of a list with the filters on screen, for «Xuất Excel» (the API pages at 100). */
export async function fetchAll<T>(path: string, params: Record<string, string | string[] | undefined>): Promise<T[]> {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    const s = Array.isArray(v) ? v.join(',') : v;
    if (s) q.set(k, s);
  }
  const out: T[] = [];
  for (let page = 0; ; page++) {
    q.set('page', String(page));
    q.set('size', '100');
    const r = await api<{ items: T[]; total: number }>(`${path}?${q}`);
    out.push(...r.items);
    if (out.length >= r.total || !r.items.length) return out;
  }
}
