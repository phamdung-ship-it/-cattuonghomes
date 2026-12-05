/**
 * Moves the Khối's finance records out of the finance app in HTQT, where the team worked until now: the cash-flow group
 * catalogue, month plan lines, spend requests with their payments, receipts, internal transfers with each actual move,
 * planned opening balances and savings books. Every record keeps an ImportRef, so running it again only adds what is new.
 *
 *   psql -At -v blocks="'HOME'" -f scripts/htqt-finance-extract.sql > htqt-fin.json      (on the HTQT database)
 *   npx tsx scripts/load-htqt-finance.ts --from=htqt-fin.json --as=<username> [--users=hang_tt=ketoan.01,…] [--apply]
 *
 * --users names our account for each HTQT login, so a record keeps who typed it; anyone else's falls to --as.
 *
 * Without --apply it counts what it would write and what it cannot place.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { searchText } from '@home/server-kit';
import { newPrisma } from '../src/db';
import { fiscalMonths } from '../src/finance/rules';
import type { IntercompanyStatus, PrismaClient, SpendStatus } from '../src/generated/prisma/client';

type Num = number | string | null;
interface Entity { id: number; code: string; taxCode: string | null }
interface Group { id: number; code: string; name: string; flow: string | null; parentId: number | null; active: boolean }
interface Plan {
  id: number; entityId: number; flow: 'IN' | 'OUT'; groupId: number | null; counterparty: string | null; content: string; year: number; month: number; round: number;
  amount: Num; approvedAmount: Num; expectedOn: string | null; collectionProb: Num; priority: string | null; department: string | null; note: string | null;
  status: string; source: string | null; rejectReason: string | null; updatedAt: string | null; createdAt: string; createdBy: string | null;
}
interface Request {
  id: number; code: string; entityId: number; groupId: number | null; planId: number | null; counterparty: string | null; payee: string | null; content: string;
  amount: Num; approvedAmount: Num; payDate: string | null; priority: string | null; invoiceNo: string | null; offPlan: boolean; offPlanReason: string | null;
  budgetReason: string | null; status: string; proposedAt: string | null; ceoAt: string | null; ksnbAt: string | null; createdAt: string; createdBy: string | null;
}
interface Payment { id: number; requestId: number; paidOn: string; amount: Num; bankNo: string | null; bank: string | null; voucherNo: string | null; counterparty: string | null }
interface Receipt { id: number; planId: number; receivedOn: string; amount: Num; bankNo: string | null; bank: string | null; voucherNo: string | null; content: string | null; counterparty: string | null }
interface Transfer {
  id: number; parentId: number | null; from: number; to: number; fromCode: string; toCode: string; content: string | null; amount: Num; on: string | null;
  year: number | null; month: number | null; actualOn: string | null; actualAmount: Num; status: string; scope: string | null; fromBankNo: string | null; toBankNo: string | null;
}
export interface HtqtFinance {
  entities: Entity[]; others: { code: string; name: string; taxCode: string | null }[] | null; groups: Group[]; plans: Plan[] | null; requests: Request[] | null;
  payments: Payment[] | null; receipts: Receipt[] | null; transfers: Transfer[] | null;
  openings: { entityId: number; year: number; month: number; round: number; amount: Num; note: string | null }[] | null;
  bankSnapshots?: { bankNo: string | null; on: string; amount: Num }[] | null;
  savings: { entityId: number; bookNo: string; bank: string; depositOn: string; maturesOn: string; amount: Num; rate: Num; settled: boolean; settledOn: string | null; note: string | null }[] | null;
  annualPlans?: { id: number; entityId: number; fiscalYear: number; version: number; status: string; model: Record<string, unknown>; approvedAt: string | null; createdBy: string | null }[] | null;
  balanceSheets?: { id: number; entityId: number; reportDate: string; data: Record<string, Num>; sourceFile: string | null }[] | null;
  termLoans?: {
    id: number; entityId: number; bank: string; contractNo: string | null; signedOn: string | null; drawnOn: string | null; maturesOn: string | null; principal: Num; credit: Num; rate: Num; note: string | null;
    schedule: { no: number; dueOn: string; principal: Num; interest: Num; paidPrincipal: Num; paidInterest: Num; paidOn: string | null; note: string | null }[] | null;
  }[] | null;
}

const whole = (v: Num) => String(Math.round(Number(v ?? 0)));
const ym = (year: number, month: number) => `${year}-${String(month).padStart(2, '0')}`;
/**
 * HTQT dates as typed: an Excel day number alone came in as 1900-01-<day> and is that day of the record's month; a
 * mistyped year (232026) is no date, and the caller falls back to another one.
 */
export function date(v: string | null | undefined, month?: string): Date | null {
  const m = v ? /^(\d{4})-(\d{2})-(\d{2})/.exec(v) : null;
  if (!m) return null;
  const iso = m[1] === '1900' && month ? `${month}-${m[3]}` : `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.getUTCFullYear() < 2000 || iso.slice(0, 10) !== d.toISOString().slice(0, 10) ? null : d;
}
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toUpperCase();

/**
 * HTQT's pay rules, read from codes and names and passed down the group tree as its recursive queries did
 * (payments.ts OPERATING/WORK/LOAN_PRINCIPAL/TAX groups). The first match up the tree wins.
 */
export function payRules(groups: Group[]): Map<number, string | null> {
  const own = (g: Group): string | null => {
    if (g.flow === 'IN') return null;
    const code = g.code.toUpperCase().replace(/[^A-Z0-9]/g, ''), name = fold(g.name);
    if (code === 'VH' || g.code.toUpperCase() === 'CO-01' || name.includes('VAN HANH')) return 'OPERATING';
    if (code === 'GV' || /TRA.*GOC.*VAY.*NGAN HANG|TRA.*NO.*GOC.*VAY/.test(name)) return 'LOAN_PRINCIPAL';
    if (code === 'THUE' || code === 'TAX' || name.includes('THUE')) return 'TAX';
    if (['CV', 'CONGVIEC', 'WORK'].includes(code) || name.includes('CONG VIEC')) return 'WORK';
    return null;
  };
  const byId = new Map(groups.map((g) => [g.id, g]));
  const rule = (g: Group, seen = new Set<number>()): string | null => {
    const mine = own(g);
    if (mine || !g.parentId || seen.has(g.id)) return mine;
    const parent = byId.get(g.parentId);
    return parent ? rule(parent, seen.add(g.id)) : null;
  };
  return new Map(groups.map((g) => [g.id, rule(g)]));
}

/** HTQT request status to ours. Requests caught halfway through approval come back as drafts to be sent again here. */
export function spendStatus(status: string, paid: bigint, target: bigint): SpendStatus {
  if (status === 'PR-PAID-FULL' || (paid > 0n && paid >= target)) return 'PAID';
  if (status === 'PR-PAID-PART' || paid > 0n) return 'PAID_PART';
  if (status === 'PR-APPROVED') return 'APPROVED';
  if (status === 'PR-REJECTED') return 'REJECTED';
  return 'DRAFT';
}

export const transferStatus = (amount: bigint, done: bigint): IntercompanyStatus => (done <= 0n ? 'PLANNED' : done >= amount ? 'DONE' : 'IN_PROGRESS');

export async function load(db: PrismaClient, data: HtqtFinance, actorId: string, apply: boolean, people: Record<string, string> = {}) {
  const out: Record<string, number> = {};
  const count = (k: string, n = 1) => { out[k] = (out[k] ?? 0) + n; };
  const refs = new Map((await db.importRef.findMany({ where: { key: { startsWith: 'htqt:' } } })).map((r) => [r.key, r.targetId]));
  const remember = async (key: string, targetId: string, note = '') => { refs.set(key, targetId); if (apply) await db.importRef.create({ data: { key, targetId, note } }); };
  // HTQT writes «login|full name»; a login named in --users is that account of ours.
  const users = new Map((await db.user.findMany({ where: { username: { in: Object.values(people) } }, select: { id: true, username: true } })).map((u) => [u.username, u.id]));
  const by = (who: string | null) => (who && users.get(people[who.split('|')[0]!] ?? '')) || actorId;
  const typed = (who: string | null) => (who ? `Người lập trên HTQT: ${who.split('|').slice(1).join('|') || who}` : '');
  const fake = () => `00000000-0000-4000-8000-${String(Object.values(out).reduce((a, b) => a + b, 0)).padStart(12, '0')}`;

  // Legal entities by tax code; the counterpart companies of the Group that internal transfers name come in stopped.
  const ours = await db.legalEntity.findMany({ select: { code: true, taxCode: true } });
  const entity = new Map<number, string>();
  for (const e of data.entities) {
    const hit = ours.find((o) => o.taxCode && o.taxCode === e.taxCode);
    if (hit) entity.set(e.id, hit.code); else count('entity not matched');
  }
  const codeOf = new Map<string, string>(data.entities.filter((e) => entity.has(e.id)).map((e) => [e.code, entity.get(e.id)!]));
  for (const o of data.others ?? []) {
    const hit = ours.find((x) => x.taxCode && x.taxCode === o.taxCode) ?? ours.find((x) => x.code === o.code);
    if (hit) { codeOf.set(o.code, hit.code); continue; }
    codeOf.set(o.code, o.code);
    count('legal entity added (stopped)');
    if (apply) await db.legalEntity.create({ data: { code: o.code, name: o.name, taxCode: o.taxCode || null, active: false, search: searchText(o.code, o.name) } });
  }

  // The group catalogue: HTQT's own list replaces the eleven the app started with, which stay for sales receipts but are
  // stopped; a starting group whose code HTQT also uses moves to K-<code>.
  const rules = payRules(data.groups);
  const groupName = new Map(data.groups.map((g) => [g.id, g.name]));
  const theirCodes = new Set(data.groups.map((g) => g.code));
  const current = await db.cashFlowGroup.findMany();
  // A partial file (loans and balances only) carries no groups; the catalogue in use stays as it is.
  for (const g of data.groups.length ? current : []) {
    const same = data.groups.find((h) => h.name === g.name && (h.flow ?? 'OUT') === g.direction);
    if (same) continue;
    const code = theirCodes.has(g.code) ? `K-${g.code}` : g.code;
    if (code !== g.code || g.active) { count('starting group stopped'); if (apply) await db.cashFlowGroup.update({ where: { id: g.id }, data: { code, active: false, search: searchText(code, g.name) } }); }
  }
  const parentCode = new Map(data.groups.map((g) => [g.id, g.parentId ? data.groups.find((p) => p.id === g.parentId)?.code ?? null : null]));
  for (const [i, g] of data.groups.entries()) {
    const direction = g.flow === 'IN' ? 'IN' : 'OUT';
    const row = { name: g.name, direction, active: g.active, sortOrder: 100 + i, parentCode: parentCode.get(g.id) ?? null, payRule: rules.get(g.id) ?? null, search: searchText(g.code, g.name) } as const;
    const byName = current.find((c) => c.name === g.name && c.direction === direction);
    count('group');
    if (!apply) continue;
    if (byName) await db.cashFlowGroup.update({ where: { id: byName.id }, data: { ...row, code: g.code } });
    else await db.cashFlowGroup.upsert({ where: { code: g.code }, create: { ...row, code: g.code }, update: row });
  }

  // Bank accounts are matched by number; all of the Khối's are in the catalogue already.
  const accounts = await db.projectAccount.findMany({ select: { id: true, bank: true, number: true } });
  const account = (no: string | null) => (no ? accounts.find((a) => a.number === no) ?? null : null);
  const label = (no: string | null, bank: string | null) => { const a = account(no); return a ? `${a.bank} ${a.number}` : no ? `${bank ?? ''} ${no}`.trim() : ''; };

  for (const p of data.plans ?? []) {
    const key = `htqt:plan:${p.id}`;
    if (refs.has(key)) { count('plan line already in'); continue; }
    const entityCode = entity.get(p.entityId);
    const category = p.groupId ? groupName.get(p.groupId) : undefined;
    if (!entityCode || !category) { count('plan line skipped: no entity or group'); continue; }
    const approved = p.status === 'PL-APPROVED';
    count(approved ? 'plan line approved' : 'plan line as draft');
    const data_ = {
      planned: true, direction: p.flow, month: ym(p.year, p.month), round: p.round || 1, entityCode, category, counterparty: p.counterparty ?? '',
      note: [p.content, p.note].filter((x) => x?.trim()).join(' · ').slice(0, 2000), amount: whole(p.amount), expectedOn: date(p.expectedOn, ym(p.year, p.month)),
      approvedAmount: approved ? whole(p.approvedAmount ?? p.amount) : null, approvedAt: approved ? new Date(p.updatedAt ?? p.createdAt) : null,
      priority: p.priority ?? '', department: p.department ?? '', collectionProb: p.collectionProb == null ? null : Math.round(Number(p.collectionProb) * (Number(p.collectionProb) <= 1 ? 100 : 1)),
      rejectReason: p.rejectReason ?? '', source: 'IMPORT', createdById: by(p.createdBy), createdAt: new Date(p.createdAt),
    };
    if (!apply) { refs.set(key, fake()); continue; }
    const row = await db.cashPlanLine.create({ data: data_ });
    await remember(key, row.id, typed(p.createdBy));
  }

  const paidOf = new Map<number, bigint>();
  for (const m of data.payments ?? []) paidOf.set(m.requestId, (paidOf.get(m.requestId) ?? 0n) + BigInt(whole(m.amount)));
  const requestId = new Map<number, string>();
  const planById = new Map((data.plans ?? []).map((p) => [p.id, p]));
  const monthOf = (r: Request) => { const p = r.planId ? planById.get(r.planId) : null; return p ? ym(p.year, p.month) : (r.proposedAt ?? r.createdAt).slice(0, 7); };
  for (const r of data.requests ?? []) {
    const key = `htqt:request:${r.id}`;
    if (refs.has(key)) {
      requestId.set(r.id, refs.get(key)!);
      count('request already in');
      continue;
    }
    const entityCode = entity.get(r.entityId);
    if (!entityCode) { count('request skipped: no entity'); continue; }
    const target = BigInt(whole(r.approvedAmount ?? r.amount));
    const paid = paidOf.get(r.id) ?? 0n;
    const status = spendStatus(r.status, paid, target);
    count(`request ${status}`);
    const planLineId = r.planId ? refs.get(`htqt:plan:${r.planId}`) ?? null : null;
    const reason = r.offPlanReason || r.budgetReason;
    const data_ = {
      code: r.code, kind: 'EXPENSE' as const, entityCode, planLineId, category: r.groupId ? groupName.get(r.groupId) ?? null : null,
      payee: r.counterparty || r.payee || '', purpose: r.content, amount: whole(r.amount), approvedAmount: r.approvedAmount == null ? null : whole(r.approvedAmount),
      paidAmount: paid.toString(), dueOn: date(r.payDate, monthOf(r)) ?? date(r.proposedAt) ?? date(r.createdAt)!, priority: r.priority ?? '', invoiceNo: r.invoiceNo ?? '',
      overBudget: r.offPlan || !!r.budgetReason, overReason: reason || null, status, submittedAt: r.proposedAt ? new Date(r.proposedAt) : null,
      returnReason: null,
      legacyRef: key, createdById: by(r.createdBy), createdAt: new Date(r.createdAt), search: searchText(r.code, r.counterparty ?? r.payee ?? '', r.content),
    };
    if (!apply) { requestId.set(r.id, fake()); continue; }
    const row = await db.spendRequest.create({ data: data_ });
    requestId.set(r.id, row.id);
    await remember(key, row.id, typed(r.createdBy));
  }

  for (const m of data.payments ?? []) {
    const key = `htqt:payment:${m.id}`;
    if (refs.has(key)) { count('payment already in'); continue; }
    const id = requestId.get(m.requestId);
    if (!id) { count('payment skipped: request not moved'); continue; }
    count('payment');
    if (!m.bankNo) count('payment without account');
    if (!apply) continue;
    const row = await db.spendPayment.create({ data: { requestId: id, paidOn: date(m.paidOn)!, amount: whole(m.amount), voucherNo: m.voucherNo ?? '', account: label(m.bankNo, m.bank), counterparty: m.counterparty ?? '', legacyRef: key, createdById: actorId } });
    await remember(key, row.id);
  }

  // The team keeps working in HTQT until the switch: a request moved earlier takes its later approval and payments, as
  // long as nobody has paid it here (then ours is the record).
  for (const r of data.requests ?? []) {
    const id = requestId.get(r.id);
    if (!id || !apply) continue;
    const cur = await db.spendRequest.findUnique({ where: { id }, include: { payments: { select: { legacyRef: true, amount: true } } } });
    if (!cur || cur.payments.some((p) => !p.legacyRef)) continue;
    const paid = cur.payments.reduce((t, p) => t + BigInt(p.amount.toFixed(0)), 0n);
    const target = BigInt(whole(r.approvedAmount ?? r.amount));
    const status = spendStatus(r.status, paid, target);
    if (cur.status === status && BigInt(cur.paidAmount.toFixed(0)) === paid) continue;
    if (cur.status === 'DRAFT' && status === 'DRAFT') continue;
    count('request brought up to date');
    await db.spendRequest.update({ where: { id }, data: { paidAmount: paid.toString(), status, approvedAmount: r.approvedAmount == null ? null : whole(r.approvedAmount), returnReason: status === 'DRAFT' ? cur.returnReason : null } });
  }

  const planOf = new Map((data.plans ?? []).map((p) => [p.id, p]));
  for (const x of data.receipts ?? []) {
    const key = `htqt:receipt:${x.id}`;
    if (refs.has(key)) { count('receipt already in'); continue; }
    const plan = planOf.get(x.planId);
    const entityCode = plan && entity.get(plan.entityId);
    const category = plan?.groupId ? groupName.get(plan.groupId) : undefined;
    if (!plan || !entityCode || !category) { count('receipt skipped: plan line not moved'); continue; }
    count('receipt');
    if (!x.bankNo) count('receipt without account');
    if (!apply) continue;
    const row = await db.cashReceipt.create({
      data: {
        code: `PT-HT-${x.id}`, receivedOn: date(x.receivedOn)!, amount: whole(x.amount), accountId: account(x.bankNo)?.id ?? null, account: label(x.bankNo, x.bank), entityCode,
        planLineId: refs.get(`htqt:plan:${x.planId}`) ?? null, category, counterparty: x.counterparty ?? plan.counterparty ?? '', content: x.content || plan.content, voucherNo: x.voucherNo ?? '',
        createdById: actorId, search: searchText(`PT-HT-${x.id}`, x.counterparty ?? '', x.content ?? plan.content),
      },
    });
    await remember(key, row.id);
  }

  // A planned transfer is the parent row; each actual move HTQT wrote under it becomes one move of ours.
  const transfers = data.transfers ?? [];
  const children = new Map<number, Transfer[]>();
  for (const t of transfers) if (t.parentId) children.set(t.parentId, [...(children.get(t.parentId) ?? []), t]);
  for (const t of transfers.filter((x) => !x.parentId)) {
    const key = `htqt:transfer:${t.id}`;
    if (refs.has(key)) { count('transfer already in'); continue; }
    const from = codeOf.get(t.fromCode), to = codeOf.get(t.toCode);
    if (!from || !to) { count('transfer skipped: entity'); continue; }
    const moves = (children.get(t.id) ?? []).map((c) => ({ on: date(c.actualOn ?? c.on)!, amount: whole(c.actualAmount ?? c.amount), note: c.content ?? '' })).filter((m) => m.on && Number(m.amount) > 0);
    if (!moves.length && t.actualOn && Number(t.actualAmount) > 0) moves.push({ on: date(t.actualOn)!, amount: whole(t.actualAmount), note: '' });
    const done = moves.reduce((s, m) => s + BigInt(m.amount), 0n);
    const amount = BigInt(whole(t.amount));
    count('transfer'); count('transfer move', moves.length);
    if (!apply) continue;
    const last = moves.map((m) => m.on).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
    const month = t.year && t.month ? ym(t.year, t.month) : (t.on ?? t.actualOn ?? '').slice(0, 7);
    const row = await db.intercompanyTransfer.create({
      data: {
        code: `GDNB-HT-${t.id}`, fromEntityCode: from, toEntityCode: to, fromAccountId: account(t.fromBankNo)?.id ?? null, toAccountId: account(t.toBankNo)?.id ?? null,
        month, amount: amount.toString(), content: t.content ?? '', status: transferStatus(amount, done), scope: t.scope === 'GROUP' ? 'GROUP' : 'BLOCK',
        actualOn: last, actualAmount: done > 0n ? done.toString() : null, createdById: actorId, search: searchText(`GDNB-HT-${t.id}`, t.content ?? ''),
        moves: { create: moves.map((m) => ({ ...m, createdById: actorId })) },
      },
    });
    await remember(key, row.id);
  }

  for (const o of data.openings ?? []) {
    const entityCode = entity.get(o.entityId);
    if (!entityCode) continue;
    count('planned opening');
    if (apply) await db.cashPlanOpening.upsert({ where: { entityCode_month_round: { entityCode, month: ym(o.year, o.month), round: o.round || 1 } }, create: { entityCode, month: ym(o.year, o.month), round: o.round || 1, amount: whole(o.amount), note: o.note ?? '', createdById: actorId }, update: {} });
  }
  for (const s of data.savings ?? []) {
    const entityCode = entity.get(s.entityId);
    if (!entityCode) continue;
    count('savings book');
    if (apply) await db.savingsBook.upsert({
      where: { bank_bookNo: { bank: s.bank, bookNo: s.bookNo } },
      create: { entityCode, bookNo: s.bookNo, bank: s.bank, depositOn: date(s.depositOn)!, maturesOn: date(s.maturesOn)!, amount: whole(s.amount), rate: String(s.rate ?? 0), settledOn: s.settled ? date(s.settledOn ?? s.maturesOn) : null, note: s.note ?? '', createdById: actorId, search: searchText(s.bookNo, s.bank) },
      update: {},
    });
  }
  // Annual plans: HTQT's model uses our row keys (annual-plans.ts), cash rows become plan lines as the annual plan screen
  // writes them. A plan the Khối already started for that company and year is never overwritten: an empty draft is filled,
  // otherwise HTQT's comes in as the next version.
  for (const a of data.annualPlans ?? []) {
    const entityCode = entity.get(a.entityId), key = `htqt:annual:${a.id}`;
    if (!entityCode || refs.has(key)) { if (entityCode) count('annual plan already in'); continue; }
    const m = a.model as { opening_balance?: Num; cash_in?: Record<string, Num[]>; cash_out?: Record<string, Num[]>; revenue?: Record<string, Num[]>; costs?: Record<string, Num[]>; balance_sheet?: Record<string, Num> };
    const grid = (g: Record<string, Num[]> | undefined) => Object.fromEntries(Object.entries(g ?? {}).map(([k, v]) => [k, Array.from({ length: 12 }, (_, i) => whole(v[i] ?? 0))]));
    const existing = await db.annualPlan.findMany({ where: { entityCode, fiscalYear: a.fiscalYear }, include: { _count: { select: { lines: true } } }, orderBy: { version: 'desc' } });
    const blank = existing.find((p) => !p.approvedAt && !p.approvalRequestId && !p._count.lines && Number(p.opening) === 0 && !Object.keys(p.revenue as object).length && !Object.keys(p.costs as object).length && !Object.keys(p.balanceSheet as object).length);
    count(blank ? 'annual plan filled into an empty draft' : 'annual plan');
    if (!apply) continue;
    const fields = {
      opening: whole(m.opening_balance ?? 0), revenue: grid(m.revenue), costs: grid(m.costs),
      balanceSheet: Object.fromEntries(Object.entries(m.balance_sheet ?? {}).map(([k, v]) => [k, whole(v)])),
      approvedAt: a.status === 'APPROVED' ? new Date(a.approvedAt ?? Date.now()) : null, note: `Chuyển từ HTQT (bản ${a.version}${a.status === 'APPROVED' ? ', đã duyệt' : ''}).`,
    };
    const plan = blank
      ? await db.annualPlan.update({ where: { id: blank.id }, data: fields })
      : await db.annualPlan.create({ data: { ...fields, entityCode, fiscalYear: a.fiscalYear, version: (existing[0]?.version ?? 0) + 1, createdById: by(a.createdBy) } });
    const months = fiscalMonths(a.fiscalYear);
    const lines = (['IN', 'OUT'] as const).flatMap((direction) => Object.entries(grid(direction === 'IN' ? m.cash_in : m.cash_out)).flatMap(([category, cells]) =>
      cells.map((amount, i) => ({ direction, category, amount, month: months[i]! })).filter((c) => c.amount !== '0')));
    await db.cashPlanLine.createMany({ data: lines.map((l) => ({ ...l, planned: true, entityCode, annualPlanId: plan.id, createdById: by(a.createdBy) })) });
    count('annual plan line', lines.length);
    await remember(key, plan.id);
  }
  // Actual balance sheets: HTQT's field names are ours (balance-sheets.ts); one report per company and date.
  for (const b of data.balanceSheets ?? []) {
    const entityCode = entity.get(b.entityId), key = `htqt:bs:${b.id}`;
    if (!entityCode) continue;
    if (refs.has(key) || (await db.balanceSheetReport.findUnique({ where: { entityCode_reportDate: { entityCode, reportDate: date(b.reportDate)! } } }))) { count('balance sheet already in'); continue; }
    count('balance sheet');
    if (!apply) continue;
    const r = await db.balanceSheetReport.create({ data: { entityCode, reportDate: date(b.reportDate)!, data: Object.fromEntries(Object.entries(b.data).map(([k, v]) => [k, Math.round(Number(v ?? 0))])), sourceFile: b.sourceFile ?? 'HTQT', createdById: actorId } });
    await remember(key, r.id);
  }
  // Term loans: some were already typed in from the Khối's workbook under a longer number, so a loan whose number
  // holds HTQT's (or the other way round) is the same contract: it is left as it is, but for a repayment schedule it lacks.
  const loans: { id?: string; number: string; _count: { installments: number } }[] = await db.termLoan.findMany({ select: { id: true, number: true, _count: { select: { installments: true } } } });
  for (const t of data.termLoans ?? []) {
    const entityCode = entity.get(t.entityId), key = `htqt:termloan:${t.id}`;
    if (!entityCode) continue;
    const no = (t.contractNo ?? '').trim();
    const steps = (t.schedule ?? []).map((i) => ({ no: i.no, dueOn: date(i.dueOn)!, principal: whole(i.principal), interest: whole(i.interest), paidPrincipal: whole(i.paidPrincipal), paidInterest: whole(i.paidInterest), paidOn: date(i.paidOn), note: i.note ?? '' }));
    const typed = no.length >= 5 ? loans.find((l) => l.number.includes(no) || no.includes(l.number)) : undefined;
    if (refs.has(key) || typed) {
      // The workbook gave what was still owed and no schedule; with HTQT's schedule the principal is what was drawn and the paid steps reduce it.
      if (typed?.id && !typed._count.installments && steps.length) {
        count('term loan schedule added'); count('term loan installment', steps.length);
        if (apply) await db.termLoan.update({ where: { id: typed.id }, data: { principal: whole(t.principal), installments: { create: steps } } });
      } else count('term loan already in');
      continue;
    }
    count('term loan');
    if (!apply) continue;
    const loan = await db.termLoan.create({ data: {
      entityCode, bank: t.bank, number: no.length >= 5 ? no : `HTQT-${t.id}${no ? ` ${no}` : ''}`, signedOn: date(t.signedOn), drawnOn: date(t.drawnOn), maturesOn: date(t.maturesOn),
      credit: whole(t.credit ?? t.principal), principal: whole(t.principal), rate: t.rate == null ? null : String(t.rate), note: t.note ?? '',
      installments: { create: steps },
    } });
    loans.push({ number: loan.number, _count: { installments: steps.length } });
    count('term loan installment', steps.length);
    await remember(key, loan.id);
  }
  // The balance HTQT counts from: each account's closing balance on the snapshot day, everything after it being payments and receipts.
  for (const b of data.bankSnapshots ?? []) {
    const a = account(b.bankNo);
    if (!a) { count('bank snapshot without our account'); continue; }
    const on = date(b.on)!, name = `${a.bank} ${a.number}`;
    if (await db.cashBalance.count({ where: { on, OR: [{ accountId: a.id }, { account: name }] } })) { count('bank snapshot already in'); continue; }
    count('bank snapshot');
    if (apply) await db.cashBalance.create({ data: { on, account: name, accountId: a.id, amount: whole(b.amount), source: 'HTQT' } });
  }
  return out;
}

async function main() {
  const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const from = arg('from'), as = arg('as');
  const people = Object.fromEntries((arg('users') ?? '').split(',').filter(Boolean).map((p) => p.split('=') as [string, string]));
  if (!from || !as) throw new Error('Usage: --from=<htqt-fin.json> --as=<username> [--apply]');
  const db = newPrisma();
  const actor = await db.user.findUniqueOrThrow({ where: { username: as } });
  const apply = process.argv.includes('--apply');
  const run = (tx: PrismaClient) => load(tx, JSON.parse(readFileSync(from, 'utf8')) as HtqtFinance, actor.id, apply, people);
  // All or nothing, so a failure halfway leaves no half-moved month.
  const result = apply ? await db.$transaction((tx) => run(tx as unknown as PrismaClient), { timeout: 600_000, maxWait: 30_000 }) : await run(db);
  console.log(JSON.stringify({ apply, ...result }, null, 1));
  await db.$disconnect();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) void main().catch((e) => { console.error(e); process.exit(1); });
