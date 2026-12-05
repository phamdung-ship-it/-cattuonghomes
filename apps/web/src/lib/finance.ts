import { api, ApiError, confirm, type Option, type Tone } from '@home/ui';

/** Submits a spend request; without papers the server only warns (L24 02/12), so ask once and send it anyway. False when the user stops. */
export async function submitSpend(id: string, body: Record<string, unknown> = {}): Promise<boolean> {
  try {
    await api(`/api/finance/spends/${id}/submit`, { method: 'POST', body });
  } catch (e) {
    if (!(e instanceof ApiError && e.status === 409 && e.message.startsWith('Chưa đính kèm chứng từ'))) throw e;
    if (!(await confirm(e.message, { confirmLabel: 'Vẫn trình duyệt' }))) return false;
    await api(`/api/finance/spends/${id}/submit`, { method: 'POST', body: { ...body, withoutPapers: true } });
  }
  return true;
}

export type SpendKind = 'CONTRACT_PAYMENT' | 'ADVANCE' | 'SETTLEMENT' | 'EXPENSE';
export type SpendStatus = 'DRAFT' | 'IN_APPROVAL' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'EXPORTED' | 'PAID_PART' | 'PAID';

export const SPEND_KIND: Record<SpendKind, string> = { CONTRACT_PAYMENT: 'Thanh toán hợp đồng', ADVANCE: 'Tạm ứng', SETTLEMENT: 'Hoàn ứng', EXPENSE: 'Chi phí' };
export const SPEND_STATUS: Record<SpendStatus, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Nháp', tone: 'neutral' }, IN_APPROVAL: { label: 'Đang duyệt', tone: 'warning' }, APPROVED: { label: 'Đã duyệt, chờ chi', tone: 'info' },
  EXPORTED: { label: 'Đã chuyển MISA, chờ chi', tone: 'info' }, PAID_PART: { label: 'Đã chi một phần', tone: 'violet' }, PAID: { label: 'Đã chi', tone: 'success' },
  REJECTED: { label: 'Bị từ chối', tone: 'danger' }, CANCELLED: { label: 'Đã rút', tone: 'neutral' },
};
export const kindOptions = (all: boolean): Option[] => (Object.keys(SPEND_KIND) as SpendKind[]).filter((k) => all || k !== 'CONTRACT_PAYMENT').map((k) => ({ value: k, label: SPEND_KIND[k] }));
export const STATUS_OPTIONS: Option[] = (Object.keys(SPEND_STATUS) as SpendStatus[]).map((s) => ({ value: s, label: SPEND_STATUS[s].label }));

export const BUDGET_STATE: Record<'ok' | 'warn' | 'over' | 'empty', { label: string; tone: Tone }> = {
  ok: { label: 'Trong ngân sách', tone: 'success' }, warn: { label: 'Đã dùng từ 80%', tone: 'warning' }, over: { label: 'Vượt ngân sách', tone: 'danger' }, empty: { label: 'Chưa có số', tone: 'neutral' },
};

export const pct = (v: number) => (Number.isFinite(v) ? `${Math.round(v * 100)}%` : '—');
/** «2027-04» → «04/2027». */
export const monthLabel = (m: string) => `${m.slice(5, 7)}/${m.slice(0, 4)}`;

/** «yyyy-mm» of the month n months after `month`. */
export function addMonth(month: string, n: number): string {
  const t = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}
export const thisMonth = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).slice(0, 7);
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
/** Months a finance list is filtered by: a year back, a quarter ahead, newest first. */
export const monthOptions = (): Option[] => Array.from({ length: 16 }, (_, i) => addMonth(thisMonth(), 3 - i)).map((m) => ({ value: m, label: `Tháng ${monthLabel(m)}` }));
export const PAYABLE: SpendStatus[] = ['APPROVED', 'EXPORTED', 'PAID_PART'];

/** The fiscal year a month falls in: April to March, as the Khối's plans. */
export const fiscalYearOf = (m: string) => (Number(m.slice(5, 7)) >= 4 ? Number(m.slice(0, 4)) : Number(m.slice(0, 4)) - 1);
export const fiscalYearOptions = (): Option[] => [1, 0, -1, -2].map((i) => fiscalYearOf(thisMonth()) + i).map((y) => ({ value: String(y), label: `Năm TC ${y}-${y + 1}` }));
export const FISCAL_MONTHS = ['T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'T10', 'T11', 'T12', 'T1', 'T2', 'T3'];

export type PlanStatus = 'DRAFT' | 'CONTROL' | 'APPROVAL' | 'APPROVED' | 'REJECTED';
export const PLAN_STATUS: Record<PlanStatus, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Nháp', tone: 'neutral' }, CONTROL: { label: 'Chờ kiểm soát', tone: 'warning' }, APPROVAL: { label: 'Chờ duyệt', tone: 'violet' },
  APPROVED: { label: 'Đã duyệt', tone: 'success' }, REJECTED: { label: 'Bị từ chối', tone: 'danger' },
};
export const PLAN_STATUS_OPTIONS: Option[] = (Object.keys(PLAN_STATUS) as PlanStatus[]).map((s) => ({ value: s, label: PLAN_STATUS[s].label }));
/** Whole đồng with thousands dots; «—» for nothing. */
export const amount = (v: string | number | null | undefined) => (v === null || v === undefined || Number(v) === 0 ? '—' : Number(v).toLocaleString('vi-VN'));

/** HTQT's priority scale, used by plan lines and spend requests alike (the moved data carries P1–P3). */
export const PRIORITY_OPTIONS = [{ value: 'P1', label: 'P1 · Gấp' }, { value: 'P2', label: 'P2 · Cao' }, { value: 'P3', label: 'P3 · Bình thường' }];
