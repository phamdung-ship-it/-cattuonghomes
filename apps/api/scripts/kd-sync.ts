/**
 * Pure rules the Khối loaders (load-kd-app.ts, load-kd-records.ts) share to bring ours in line with their sales app on a
 * rerun. For 06/07 their app is what the Khối works in today, so their record wins, except where our debt ledger holds a
 * sale theirs never had: money collected before their app existed stays ours.
 */
export const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/\s+/g, ' ').trim();

export const UNIT_STATUS: Record<string, string> = {
  chua_mo_ban: 'NOT_LAUNCHED', con_ban: 'AVAILABLE', giu_cho: 'RESERVED', da_coc: 'DEPOSITED', da_ky_hd: 'CONTRACTED', da_ban_giao: 'HANDED_OVER', tam_khoa: 'BLOCKED', ngung_kd: 'BLOCKED',
};
const AFTER_SALE = ['HANDED_OVER', 'TITLED'];

export type UnitVerdict = { status: string | null; why: 'same' | 'take' | 'ledger' | 'conflict' | 'unknown' | 'leased' };
/**
 * The status ours should take from theirs, or null to keep ours. A unit sold in our ledger stays sold: their app never
 * had the ledger history, so «chưa mở bán» there is a gap of theirs, not a fact. If they are dealing that unit with
 * somebody (held, deposited, signed) it is a conflict for the Khối to settle.
 */
export function unitStatus(theirs: string | null, ours: string, ledgerSale: boolean): UnitVerdict {
  const mapped = theirs ? UNIT_STATUS[theirs] : undefined;
  if (!mapped) return { status: null, why: 'unknown' };
  if (mapped === ours) return { status: null, why: 'same' };
  if (ours === 'LEASED') return { status: null, why: 'leased' };
  if (!ledgerSale) return { status: mapped, why: 'take' };
  if (AFTER_SALE.includes(mapped)) return { status: mapped, why: 'take' };
  return { status: null, why: ['NOT_LAUNCHED', 'AVAILABLE', 'BLOCKED'].includes(mapped) ? 'ledger' : 'conflict' };
}

export interface Person { id: string; name: string; idNo: string }
/**
 * Finds our customer for one of theirs: ID card, then phone, then a name only one of ours carries. Two people of a
 * household often share a phone, so a phone hit is refused when the ID cards and the names both differ (one person may
 * carry an old ID card on one side and the new one on the other).
 */
export function pickCustomer<C extends Person>(w: { name: string; phone: string; idNo: string }, byIdNo: Map<string, C>, byPhone: Map<string, C>, byName: Map<string, C[]>, imported: Set<string>, phone: string): C | null {
  const id = w.idNo.trim();
  if (id && byIdNo.has(id)) return byIdNo.get(id)!;
  const p = phone.length >= 9 ? byPhone.get(phone) : undefined;
  if (p && !(id && p.idNo.trim() && p.idNo.trim() !== id && fold(p.name) !== fold(w.name))) return p;
  const named = byName.get(fold(w.name)) ?? [];
  if (named.length === 1) return named[0]!;
  const theirs = named.filter((c) => imported.has(c.id));
  return theirs.length === 1 ? theirs[0]! : null;
}

// jsonb hands keys back in its own order, so JSON is compared with keys sorted.
const sorted = (v: unknown): unknown => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted((v as Record<string, unknown>)[k])])) : v);
// Prisma hands back Decimal objects and Date at midnight UTC; their export gives numbers, numeric strings and ISO days.
const norm = (v: unknown): string | null => {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object' && !('toFixed' in v)) return JSON.stringify(sorted(v));
  const s = String(v);
  return /^-?\d+(\.\d+)?$/.test(s) ? String(Number(s)) : /^\d{4}-\d{2}-\d{2}T/.test(s) ? s.slice(0, 10) : s;
};
/** Only the fields of `next` that differ from `ours`, so an unchanged record is not written (and its updatedAt kept). */
export function changed<T extends Record<string, unknown>>(ours: Record<string, unknown>, next: T): Partial<T> {
  return Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== undefined && norm(v) !== norm(ours[k]))) as unknown as Partial<T>;
}

const STEP = ['DRAFT', 'LEGAL_REVIEW', 'READY', 'SIGNED'];
/**
 * The status a contract drafted in their app takes here. Legal review and «ready to sign» exist only in ours, and a
 * contract signed here may carry receipts, so a draft of theirs never pulls one of ours back; anything else of theirs wins.
 */
export function contractStatus(theirs: string, ours: string): string {
  return theirs === 'DRAFT' && STEP.indexOf(ours) > 0 ? ours : theirs;
}

/** What one installment has received, from the receipts booked against it. */
export function paidOf(amount: number, receipts: { amount: number; paidOn: string }[]) {
  const paid = receipts.reduce((s, r) => s + r.amount, 0);
  const last = receipts.map((r) => r.paidOn).sort().at(-1) ?? null;
  return { paidAmount: paid, paidOn: paid >= amount && paid > 0 ? last : null };
}

type Money = number | string | null;
const num = (v: Money | undefined) => (v === null || v === undefined || v === '' ? null : Number(v));
/** Their «Chính sách bán hàng / cho thuê» as scripts/export-kd.sql gives it (issued versions only). */
export interface TheirPolicy {
  code: string; version: number; kind: 'ban' | 'thue'; name: string; docNo: string; projects: string[]; startOn: string | null; endOn: string | null; units: string;
  mode: string; unitPrice: Money; maintPct: Money; vatPct: Money; finishValues: Record<string, Money>; paySchedule: { name?: string; pct?: Money; days?: number | null; maint?: boolean }[];
  finishSchedule: { name?: string; pct?: Money; days?: number | null }[]; maintStep: number | null; content: string; sellerTypes: string;
  rentMode: string | null; rentPrice: Money; rentPriceCorner: Money; rentPriceLift: Money; rentFixed: Money; rentVatPct: Money; rentTerm: number | null;
  depositMode: string | null; depositMonths: Money; rentValues: Record<string, Money>;
}

/** Their polHas: «Căn hộ áp dụng» lists unit codes or building codes; empty or «*» covers the whole project. */
export function covers(p: Pick<TheirPolicy, 'units'>, code: string, block: string) {
  const g = (p.units || '*').split(/[,;\s]+/).map((s) => s.trim().toUpperCase()).filter(Boolean);
  return g.includes('*') || g.includes(block.toUpperCase()) || g.includes(code.toUpperCase());
}

/**
 * Their «Tiến độ thu tiền» as our plan steps: a step with no days is tied to an event (hand-over, the certificate). Their
 * maintenance row is its own step at «Phí bảo trì thu cùng hạn đợt» (the n-th row), due with the row before it.
 */
export function planSteps(rows: TheirPolicy['paySchedule'], maintStep: number | null) {
  const steps: { title: string; percent: number; days: number | null; maint?: boolean }[] = rows.filter((r) => !r.maint).map((r) => ({ title: (r.name ?? '').trim().slice(0, 500), percent: num(r.pct) ?? 0, days: r.days ?? null }));
  const m = rows.find((r) => r.maint);
  if (m) steps.splice(Math.max(0, Math.min(steps.length, (maintStep ?? steps.length + 1) - 1)), 0, { title: (m.name ?? 'Phí bảo trì').trim().slice(0, 500), percent: 0, days: null, maint: true });
  return steps;
}

export interface UnitPrices { code: string; block: string; floorArea: Money; position: string; pretax: Money; vatPct: Money; priceNet: Money; maintFee: Money }
/**
 * One unit's line on the price list as their booking prices it: the unit's own prices from their product table (or
 * «đơn giá × diện tích» on a policy priced that way), and the finishing value only the policy sets.
 */
export function priceItem(u: UnitPrices, pol: TheirPolicy | null) {
  const vat = num(u.vatPct) ?? num(pol?.vatPct) ?? 5;
  const finishValue = num(pol?.finishValues[u.code.toUpperCase()] ?? pol?.finishValues[u.code]) ?? null;
  if (pol?.mode === 'don_gia' && num(pol.unitPrice) && num(u.floorArea)) {
    const after = Math.round(num(pol.unitPrice)! * num(u.floorArea)!), before = after / (1 + vat / 100);
    return { price: Math.round(before), vatRate: vat, total: after, maintFee: Math.round((before * (num(pol.maintPct) ?? 2)) / 100 / 1000) * 1000, finishValue };
  }
  const net = num(u.priceNet);
  const price = num(u.pretax) ?? (net ? Math.round(net / (1 + vat / 100)) : null);
  if (!price) return null;
  return { price: Math.round(price), vatRate: vat, total: net ?? Math.round((price * (1 + vat / 100)) / 1000) * 1000, maintFee: num(u.maintFee), finishValue };
}

/** Their rentOf + furniture rent: monthly rent of a unit under a lease policy, rounded to the thousand. */
export function rentOf(p: TheirPolicy, u: UnitPrices) {
  const vat = 1 + (num(p.rentVatPct) ?? 0) / 100;
  const own = num(p.rentValues[u.code.toUpperCase()] ?? p.rentValues[u.code]);
  const unit = own && own > 0 ? own : p.rentMode === 'co_dinh' ? num(p.rentFixed) : (u.position === 'goc' && num(p.rentPriceCorner)) || (u.position === 'thang' && num(p.rentPriceLift)) || num(p.rentPrice);
  if (!unit || unit <= 0) return null;
  const rent = p.rentMode === 'co_dinh' ? Math.round((unit * vat) / 1000) * 1000 : num(u.floorArea) ? Math.round((unit * num(u.floorArea)! * vat) / 1000) * 1000 : null;
  return rent === null ? null : rent + (num(p.finishValues[u.code.toUpperCase()] ?? p.finishValues[u.code]) ?? 0);
}

/**
 * Whether their HĐMB is for the buyer of our loan agreement (HĐV) on the unit: the same person, or the HĐV holder is the
 * co-owner or a member of the household on the NOXH file. Then the HĐMB converts the HĐV (their prev_id) instead of
 * clashing with it.
 */
export function sameBuyer(ours: { name: string; idNo: string }, theirs: { customer: { name: string; idNo: string } | null; coName: string; coIdNo: string }, household: { name?: string; id_no?: string }[] = []) {
  const n = fold(ours.name), id = ours.idNo.trim();
  const people = [{ name: theirs.customer?.name ?? '', idNo: theirs.customer?.idNo ?? '' }, { name: theirs.coName, idNo: theirs.coIdNo }, ...household.map((m) => ({ name: m.name ?? '', idNo: m.id_no ?? '' }))];
  return people.some((p) => (!!n && fold(p.name) === n) || (!!id && p.idNo.trim() === id));
}
