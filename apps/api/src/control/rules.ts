import { fold } from '@home/server-kit';
import type { CommissionLine } from '../sale/commissions.controller';
import { phoneKey } from '../sale/common';
import type { PrismaService } from '../prisma.service';

/** IC-02: the post-check rules. Labels are what the screen shows. */
export const RULES = {
  SPLIT: 'Chia nhỏ giao dịch',
  NEAR_LIMIT: 'Chi gần ngưỡng',
  NO_ACCEPTANCE: 'Thanh toán chưa nghiệm thu',
  OVER_CONTRACT: 'Thanh toán vượt giá trị hợp đồng',
  SHARED_OWNER: 'Nhà thầu trùng chủ',
  NEW_PARTNER: 'Nhà cung cấp mới được thanh toán',
  DISCOUNT: 'Chiết khấu bất thường',
  DUP_COMMISSION: 'Hoa hồng trùng khách',
} as const;
export type Rule = keyof typeof RULES;

/** Điều 4: the window the split check of the approval engine also uses. */
export const SPLIT_DAYS = 30;
/** «Chi gần ngưỡng»: this share of a tier's ceiling or more. */
export const NEAR_SHARE = 0.9;
/** A partner paid this soon after it was entered is «NCC mới». */
export const NEW_PARTNER_DAYS = 30;
/** SALE_DISCOUNT: above 7 % of the price the extra discount leaves the Khối director's and the group CEO's reach. */
export const DISCOUNT_LIMIT = 7;
/** Older documents are not rechecked every hour. */
export const LOOK_BACK_DAYS = 180;

const DAY = 86_400_000;
const PAID = ['APPROVED', 'EXPORTED', 'PAID_PART', 'PAID'] as const;

export interface Hit {
  rule: Rule;
  refKey: string;
  title: string;
  detail: string;
  amount: number | null;
  link: string | null;
  projectCode: string | null;
}

const dong = (n: number) => `${Math.round(n).toLocaleString('vi-VN')} đ`;
const vnDate = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/');

export interface RequestRow {
  id: string;
  ruleCode: string;
  title: string;
  amount: number;
  partnerKey: string | null;
  packageCode: string | null;
  projectCode: string | null;
  link: string | null;
  createdAt: Date;
}

/** The smallest money ceiling of the rule at or above this amount; none when the amount is in the open-ended tier. */
export const ceilingFor = (ceilings: number[], amount: number) => ceilings.filter((c) => c >= amount).sort((a, b) => a - b)[0];

/**
 * Requests to the same partner and package within 30 days, each under a tier's ceiling while together they pass it.
 * Each run of requests is reported once, keyed by its first request, with the total the tier should have been chosen by.
 */
export function splitHits(rows: RequestRow[], ceilings: Map<string, number[]>, ruleNames: Map<string, string>): Hit[] {
  const groups = new Map<string, RequestRow[]>();
  for (const r of rows) {
    if (!r.partnerKey) continue;
    const key = `${r.ruleCode}|${r.partnerKey}|${r.packageCode ?? ''}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const hits: Hit[] = [];
  for (const group of groups.values()) {
    group.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    for (let i = 0; i < group.length; ) {
      const run = group.filter((r, j) => j >= i && r.createdAt.getTime() - group[i]!.createdAt.getTime() <= SPLIT_DAYS * DAY);
      const total = run.reduce((s, r) => s + r.amount, 0);
      const ceiling = ceilingFor(ceilings.get(run[0]!.ruleCode) ?? [], Math.max(...run.map((r) => r.amount)));
      if (run.length > 1 && ceiling !== undefined && total > ceiling) {
        const first = run[0]!;
        hits.push({
          rule: 'SPLIT', refKey: `SPLIT:${first.id}`, amount: total, projectCode: first.projectCode, link: `/phe-duyet/${first.id}`,
          title: `${run.length} hồ sơ cho ${first.partnerKey} trong ${SPLIT_DAYS} ngày, cộng lại vượt ngưỡng ${dong(ceiling)}`,
          detail: `${ruleNames.get(first.ruleCode) ?? first.ruleCode}${first.packageCode ? ` · gói ${first.packageCode}` : ''} · tổng ${dong(total)}: ${run.map((r) => `${r.title} (${dong(r.amount)}, ${vnDate(r.createdAt)})`).join('; ')}`,
        });
        i += run.length;
      } else i++;
    }
  }
  return hits;
}

/** One request at 90 % or more of the ceiling of its tier. */
export function nearLimitHits(rows: RequestRow[], ceilings: Map<string, number[]>, ruleNames: Map<string, string>): Hit[] {
  return rows.flatMap((r) => {
    const ceiling = ceilingFor(ceilings.get(r.ruleCode) ?? [], r.amount);
    if (ceiling === undefined || r.amount < ceiling * NEAR_SHARE) return [];
    return [{
      rule: 'NEAR_LIMIT' as const, refKey: `NEAR_LIMIT:${r.id}`, amount: r.amount, projectCode: r.projectCode, link: `/phe-duyet/${r.id}`,
      title: `${r.title}: ${r.amount >= ceiling ? 'chạm' : 'gần'} ngưỡng duyệt (${(r.amount / 1e6).toLocaleString('vi-VN')}/${(ceiling / 1e6).toLocaleString('vi-VN')} triệu)`,
      detail: `${ruleNames.get(r.ruleCode) ?? r.ruleCode} · ${dong(r.amount)} / ngưỡng ${dong(ceiling)}${r.partnerKey ? ` · ${r.partnerKey}` : ''}`,
    }];
  });
}

export interface ContractRow {
  id: string;
  number: string | null;
  name: string;
  contractor: string;
  projectCode: string;
  value: number;
  appendixValue: number | null;
  settledValue: number | null;
  advanceRate: number | null;
  signedOn: Date | null;
}
export interface SpendRow {
  id: string;
  code: string;
  contractId: string | null;
  paymentClaimId: string | null;
  amount: number;
}

/**
 * Contract payments that skip a payment claim (so no signed acceptance stands behind them) beyond the contract's
 * advance, or any payment of an unsigned contract; and payments that together pass the contract's value.
 */
export function contractPaymentHits(contracts: ContractRow[], spends: SpendRow[]): Hit[] {
  const hits: Hit[] = [];
  for (const c of contracts) {
    const mine = spends.filter((s) => s.contractId === c.id);
    if (!mine.length) continue;
    const label = `${c.number ?? 'HĐ chưa số'} · ${c.name} · ${c.contractor}`;
    const free = mine.filter((s) => !s.paymentClaimId);
    const freeSum = free.reduce((s, x) => s + x.amount, 0);
    const advance = c.signedOn ? (c.value * (c.advanceRate ?? 0)) / 100 : 0;
    if (free.length && freeSum > advance) {
      hits.push({
        rule: 'NO_ACCEPTANCE', refKey: `NO_ACCEPTANCE:${c.id}`, amount: freeSum, projectCode: c.projectCode, link: `/de-nghi-chi/${free[0]!.id}`,
        title: c.signedOn ? `Chi ${dong(freeSum)} theo ${label} không qua đợt thanh toán đã nghiệm thu` : `Chi cho hợp đồng chưa ký: ${label}`,
        detail: `${free.map((s) => `${s.code} ${dong(s.amount)}`).join('; ')}${c.signedOn ? ` · tạm ứng hợp đồng cho phép ${dong(advance)}` : ''}`,
      });
    }
    const ceiling = c.settledValue ?? c.value + (c.appendixValue ?? 0);
    const paid = mine.reduce((s, x) => s + x.amount, 0);
    if (paid > ceiling) {
      hits.push({
        rule: 'OVER_CONTRACT', refKey: `OVER_CONTRACT:${c.id}`, amount: paid - ceiling, projectCode: c.projectCode, link: `/de-nghi-chi/${mine.at(-1)!.id}`,
        title: `Đã chi ${dong(paid)}, vượt giá trị ${label}`,
        detail: `Giá trị${c.settledValue !== null ? ' quyết toán' : c.appendixValue ? ' gồm phụ lục' : ''} ${dong(ceiling)} · vượt ${dong(paid - ceiling)} · ${mine.length} đề nghị chi`,
      });
    }
  }
  return hits;
}

export interface PartnerRow {
  taxCode: string;
  name: string;
  representative: string;
  phone: string;
  email: string;
  bank: string;
  accountNo: string;
  createdAt: Date;
}

/** Partners sharing a representative, phone, email or bank account. */
export function sharedOwnerHits(partners: PartnerRow[]): Hit[] {
  const keys: [string, string, (p: PartnerRow) => string][] = [
    ['REP', 'người đại diện', (p) => fold(p.representative)],
    ['PHONE', 'số điện thoại', (p) => { const k = phoneKey(p.phone); return k.length >= 9 ? k : ''; }],
    ['EMAIL', 'email', (p) => p.email.trim().toLowerCase()],
    ['BANK', 'tài khoản ngân hàng', (p) => p.accountNo.replace(/\D/g, '')],
  ];
  const hits: Hit[] = [];
  for (const [kind, label, keyOf] of keys) {
    const groups = new Map<string, PartnerRow[]>();
    for (const p of partners) {
      const k = keyOf(p);
      if (k.length >= 3) groups.set(k, [...(groups.get(k) ?? []), p]);
    }
    for (const [k, group] of groups) {
      if (group.length < 2) continue;
      const shown = kind === 'REP' ? group[0]!.representative : kind === 'PHONE' ? group[0]!.phone : kind === 'EMAIL' ? group[0]!.email : `${group[0]!.accountNo} ${group[0]!.bank}`;
      hits.push({
        rule: 'SHARED_OWNER', refKey: `SHARED_OWNER:${kind}:${k}`, amount: null, projectCode: null, link: null,
        title: `${group.length} đối tác chung ${label}: ${shown.trim()}`,
        detail: group.map((p) => `${p.name} (MST ${p.taxCode})`).join('; '),
      });
    }
  }
  return hits;
}

export interface PaymentRow {
  requestId: string;
  code: string;
  payee: string;
  paidOn: Date;
  amount: number;
  projectCode: string | null;
}

/** A partner paid within 30 days of being entered; the payee is matched by tax code or by name. */
export function newPartnerHits(partners: PartnerRow[], payments: PaymentRow[]): Hit[] {
  const byKey = new Map<string, PartnerRow>();
  for (const p of partners) {
    byKey.set(p.taxCode, p);
    byKey.set(fold(p.name), p);
  }
  const hits = new Map<string, Hit>();
  for (const pay of [...payments].sort((a, b) => a.paidOn.getTime() - b.paidOn.getTime())) {
    const p = byKey.get(pay.payee.trim()) ?? byKey.get(fold(pay.payee));
    if (!p || hits.has(p.taxCode)) continue;
    const days = Math.floor((pay.paidOn.getTime() - p.createdAt.getTime()) / DAY);
    if (days > NEW_PARTNER_DAYS) continue;
    hits.set(p.taxCode, {
      rule: 'NEW_PARTNER', refKey: `NEW_PARTNER:${p.taxCode}`, amount: pay.amount, projectCode: pay.projectCode, link: `/de-nghi-chi/${pay.requestId}`,
      title: `${p.name} được chi ${Math.max(0, days)} ngày sau khi tạo`,
      detail: `MST ${p.taxCode} · tạo ${vnDate(p.createdAt)} · ${pay.code} chi ${dong(pay.amount)} ngày ${vnDate(pay.paidOn)}`,
    });
  }
  return [...hits.values()];
}

export interface BookingRow {
  id: string;
  code: string;
  unit: string;
  projectCode: string;
  basePrice: number;
  policyDiscount: number;
  extraDiscount: number;
}
export interface SaleContractRow {
  id: string;
  code: string;
  unit: string;
  projectCode: string;
  discount: number;
  /** What the booking it came from allowed: policy plus approved extra discount. */
  allowed: number | null;
}

/** An extra discount above 7 % of the price, or a contract discounting more than its booking allowed. */
export function discountHits(bookings: BookingRow[], contracts: SaleContractRow[]): Hit[] {
  const hits: Hit[] = [];
  for (const b of bookings) {
    if (!b.basePrice || !b.extraDiscount) continue;
    if (b.extraDiscount * 100 <= DISCOUNT_LIMIT * b.basePrice) continue;
    const pct = (b.extraDiscount / b.basePrice) * 100;
    hits.push({
      rule: 'DISCOUNT', refKey: `DISCOUNT:B:${b.id}`, amount: b.extraDiscount, projectCode: b.projectCode, link: `/booking?id=${b.id}`,
      title: `${b.code} · căn ${b.unit}: chiết khấu bổ sung ${pct.toLocaleString('vi-VN', { maximumFractionDigits: 2 })}%`,
      detail: `Giá ${dong(b.basePrice)} · chiết khấu chính sách ${dong(b.policyDiscount)} · bổ sung ${dong(b.extraDiscount)}`,
    });
  }
  for (const c of contracts) {
    if (c.allowed === null || c.discount <= c.allowed) continue;
    hits.push({
      rule: 'DISCOUNT', refKey: `DISCOUNT:C:${c.id}`, amount: c.discount - c.allowed, projectCode: c.projectCode, link: `/hop-dong-ban/${c.id}`,
      title: `${c.code} · căn ${c.unit}: chiết khấu trên hợp đồng cao hơn đã duyệt`,
      detail: `Hợp đồng ${dong(c.discount)} · giữ chỗ được duyệt ${dong(c.allowed)}`,
    });
  }
  return hits;
}

export type CommissionRow = CommissionLine & { month: string; customerId: string | null };

/** The same contract paid twice, or one customer's commission split between different payees. */
export function duplicateCommissionHits(lines: CommissionRow[]): Hit[] {
  const hits: Hit[] = [];
  const byContract = new Map<string, CommissionRow[]>();
  for (const l of lines) byContract.set(l.contractId, [...(byContract.get(l.contractId) ?? []), l]);
  for (const [id, group] of byContract) {
    if (group.length < 2) continue;
    hits.push({
      rule: 'DUP_COMMISSION', refKey: `DUP_COMMISSION:K:${id}`, amount: group.slice(1).reduce((s, l) => s + Number(l.amount), 0), projectCode: group[0]!.projectCode, link: '/dai-ly?tab=commissions',
      title: `Hợp đồng ${group[0]!.contractCode} được tính hoa hồng ${group.length} lần`,
      detail: group.map((l) => `tháng ${l.month}: ${l.name} ${dong(Number(l.amount))}`).join('; '),
    });
  }
  const byCustomer = new Map<string, CommissionRow[]>();
  for (const l of lines) if (l.customerId) byCustomer.set(l.customerId, [...(byCustomer.get(l.customerId) ?? []), l]);
  for (const [id, group] of byCustomer) {
    const payees = new Set(group.map((l) => `${l.payee}:${l.agentId ?? l.userId}`));
    if (payees.size < 2) continue;
    hits.push({
      rule: 'DUP_COMMISSION', refKey: `DUP_COMMISSION:C:${id}`, amount: group.reduce((s, l) => s + Number(l.amount), 0), projectCode: group[0]!.projectCode, link: '/dai-ly?tab=commissions',
      title: `Khách ${group[0]!.customer} có hoa hồng cho ${payees.size} người nhận khác nhau`,
      detail: group.map((l) => `${l.contractCode}: ${l.name} ${dong(Number(l.amount))} (tháng ${l.month})`).join('; '),
    });
  }
  return hits;
}

const num = (v: { toString(): string } | null | undefined) => (v === null || v === undefined ? null : Number(v.toString()));

/** Reads the subsystems' data and runs every rule. */
export async function findHits(db: PrismaService, now = new Date()): Promise<Hit[]> {
  const since = new Date(now.getTime() - LOOK_BACK_DAYS * DAY);
  const [rules, requests, contracts, spends, partners, payments, bookings, saleContracts, sheets] = await Promise.all([
    db.approvalRule.findMany({ select: { code: true, name: true, tiers: { select: { maxAmount: true } } } }),
    db.approvalRequest.findMany({ where: { status: { in: ['PENDING', 'APPROVED'] }, createdAt: { gte: since } }, select: { id: true, ruleCode: true, title: true, amount: true, partnerKey: true, packageCode: true, projectCode: true, link: true, createdAt: true } }),
    db.contract.findMany({ select: { id: true, number: true, name: true, contractor: true, projectCode: true, value: true, appendixValue: true, settledValue: true, advanceRate: true, signedOn: true } }),
    db.spendRequest.findMany({ where: { kind: 'CONTRACT_PAYMENT', status: { in: [...PAID] }, contractId: { not: null } }, select: { id: true, code: true, contractId: true, paymentClaimId: true, amount: true } }),
    db.partner.findMany({ select: { taxCode: true, name: true, representative: true, phone: true, email: true, bank: true, accountNo: true, createdAt: true } }),
    db.spendPayment.findMany({ where: { paidOn: { gte: since } }, select: { paidOn: true, amount: true, request: { select: { id: true, code: true, payee: true, projectCode: true } } } }),
    db.saleBooking.findMany({ where: { status: { notIn: ['CANCELLED', 'EXPIRED'] }, extraDiscount: { gt: 0 } }, select: { id: true, code: true, basePrice: true, policyDiscount: true, extraDiscount: true, unit: { select: { code: true, projectCode: true } } } }),
    db.saleContract.findMany({ where: { status: { not: 'CANCELLED' }, discount: { gt: 0 } }, select: { id: true, code: true, projectCode: true, discount: true, unit: { select: { code: true } }, booking: { select: { policyDiscount: true, extraDiscount: true, status: true } } } }),
    db.saleCommission.findMany({ select: { month: true, lines: true } }),
  ]);
  const ceilings = new Map(rules.map((r) => [r.code, r.tiers.flatMap((t) => (t.maxAmount === null ? [] : [Number(t.maxAmount)]))]));
  const names = new Map(rules.map((r) => [r.code, r.name]));
  const reqRows: RequestRow[] = requests.map((r) => ({ ...r, amount: Number(r.amount) }));
  const lines = sheets.flatMap((s) => (s.lines as unknown as CommissionLine[]).map((l) => ({ ...l, month: s.month })));
  const customers = new Map((await db.saleContract.findMany({ where: { id: { in: [...new Set(lines.map((l) => l.contractId))] } }, select: { id: true, customerId: true } })).map((k) => [k.id, k.customerId]));
  return [
    ...splitHits(reqRows, ceilings, names),
    ...nearLimitHits(reqRows, ceilings, names),
    ...contractPaymentHits(
      contracts.map((c) => ({ ...c, value: Number(c.value), appendixValue: num(c.appendixValue), settledValue: num(c.settledValue), advanceRate: num(c.advanceRate) })),
      spends.map((s) => ({ ...s, amount: Number(s.amount) })),
    ),
    ...sharedOwnerHits(partners),
    ...newPartnerHits(partners, payments.map((p) => ({ requestId: p.request.id, code: p.request.code, payee: p.request.payee, projectCode: p.request.projectCode, paidOn: p.paidOn, amount: Number(p.amount) }))),
    ...discountHits(
      bookings.map((b) => ({ id: b.id, code: b.code, unit: b.unit.code, projectCode: b.unit.projectCode, basePrice: Number(b.basePrice), policyDiscount: Number(b.policyDiscount), extraDiscount: Number(b.extraDiscount) })),
      saleContracts.map((k) => ({ id: k.id, code: k.code, unit: k.unit.code, projectCode: k.projectCode, discount: Number(k.discount), allowed: k.booking ? Number(k.booking.policyDiscount) + Number(k.booking.extraDiscount) : null })),
    ),
    ...duplicateCommissionHits(lines.map((l) => ({ ...l, customerId: customers.get(l.contractId) ?? null }))),
  ];
}

/**
 * Runs the rules and keeps one anomaly per hit: a new one is created, a known one refreshed while it is still open;
 * a concluded one is left as concluded. Returns the anomalies created by this run.
 */
export async function runRules(db: PrismaService, now = new Date()) {
  const hits = await findHits(db, now);
  const known = new Map((await db.controlAnomaly.findMany({ where: { refKey: { in: hits.map((h) => h.refKey) } }, select: { refKey: true, status: true } })).map((a) => [a.refKey, a.status]));
  for (const h of hits.filter((x) => known.has(x.refKey))) {
    const open = known.get(h.refKey) === 'NEW' || known.get(h.refKey) === 'CHECKING';
    await db.controlAnomaly.update({ where: { refKey: h.refKey }, data: open ? { title: h.title, detail: h.detail, amount: h.amount, link: h.link, projectCode: h.projectCode, lastSeenAt: now } : { lastSeenAt: now } });
  }
  const fresh = hits.filter((h) => !known.has(h.refKey));
  await db.controlAnomaly.createMany({ data: fresh.map((h) => ({ ...h, detectedAt: now, lastSeenAt: now })), skipDuplicates: true });
  const created = await db.controlAnomaly.findMany({ where: { refKey: { in: fresh.map((h) => h.refKey) }, detectedAt: now } });
  return { found: hits.length, created };
}
