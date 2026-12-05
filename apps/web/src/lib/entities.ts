import { formatMoney, type Tone } from '@home/ui';
import { vnDate } from '@/lib/schedule';

export type Data = Record<string, unknown>;
export interface FieldDef { label: string; type: 'text' | 'date' | 'money' | 'int' | 'pick'; options?: Record<string, string> }
export interface Lists {
  forms: Record<string, string>; statuses: Record<string, string>; roles: Record<string, string>; memberKinds: Record<string, string>; proof: Record<string, string>;
  changeTypes: Record<string, string>; changeStatus: Record<string, string>; profileFields: Record<string, FieldDef>;
}

export const CHANGE_TONE: Record<string, Tone> = { DRAFT: 'neutral', FILED: 'info', NEEDS_INFO: 'warning', RESULT: 'violet', CONFIRMING: 'warning', APPLIED: 'success', CANCELLED: 'neutral' };
export const AUTHORITY_STATE: Record<string, { label: string; tone: Tone }> = {
  active: { label: 'Còn hiệu lực', tone: 'success' }, soon: { label: 'Sắp hết hạn', tone: 'warning' }, expired: { label: 'Đã hết hạn', tone: 'danger' },
  revoked: { label: 'Đã thu hồi', tone: 'neutral' }, pending: { label: 'Chưa có hiệu lực', tone: 'info' },
};

/** A company field value as a person reads it. */
export function fieldText(def: FieldDef | undefined, v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  const s = String(v);
  if (!def) return s;
  if (def.type === 'money') return `${formatMoney(Number(s))} đồng`;
  if (def.type === 'date') return vnDate(s);
  if (def.type === 'pick') return def.options?.[s] ?? s;
  return s;
}

/** One line for an officer or member: who, in what capacity or share. */
export function personText(kind: string, d: Data | null, lists: Pick<Lists, 'roles'>): string {
  if (!d) return '—';
  if (kind === 'OFFICER') return `${lists.roles[d.role as string] ?? d.role}: ${d.name}`;
  return [d.name, d.pct !== null && d.pct !== undefined ? `${d.pct}%` : '', d.capital ? `${formatMoney(Number(d.capital))} đồng` : ''].filter(Boolean).join(' · ');
}
