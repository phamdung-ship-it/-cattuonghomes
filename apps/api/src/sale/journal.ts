import type { PrismaClient } from '../generated/prisma/client';
import { day } from '../schedule/schedule.service';
import { scheduleRows } from './receipts.controller';

export type JournalSource = 'FILE' | 'INSTALLMENT' | 'RECEIPT' | 'MANUAL';
export type Part = 'HOUSE' | 'FURNITURE';

export interface JournalRow {
  id: string; on: string; project: string; unitCode: string; customer: string; contractNo: string;
  entity: string; entityName: string; text: string; debitAccount: string; creditAccount: string; amount: number;
  part: Part; due: number; paid: number; interest: number; balance: number; source: JournalSource; entryId: string | null;
}

export interface JournalFilter { project?: string; entity?: string[]; unit?: string; from?: string; to?: string; q?: string }

const FURNITURE = /n[oộ]i\s*th[aấ]t/i;
export const partOf = (text: string): Part => (FURNITURE.test(text.normalize('NFC')) ? 'FURNITURE' : 'HOUSE');

/** Debit 131 is what the buyer now owes, credit 131 is money in; other accounts move nothing on this ledger. */
export const sides = (debit: string, credit: string, amount: number) => ({ due: debit === '131' ? amount : 0, paid: credit === '131' ? amount : 0 });

/**
 * Running balance per unit in date order. A loaded workbook line is the balance carried in, so it opens the unit whatever
 * day it was loaded; same-day lines put money owed before money in, so a unit paid on its due day never dips below zero.
 */
export function withBalance(rows: Omit<JournalRow, 'balance'>[]): JournalRow[] {
  const rank: Record<JournalSource, number> = { FILE: 0, INSTALLMENT: 1, MANUAL: 2, RECEIPT: 3 };
  const sorted = [...rows].sort((a, b) => a.project.localeCompare(b.project) || a.unitCode.localeCompare(b.unitCode) || Number(b.source === 'FILE') - Number(a.source === 'FILE') || a.on.localeCompare(b.on) || rank[a.source] - rank[b.source] || a.id.localeCompare(b.id));
  const run = new Map<string, number>();
  return sorted.map((r) => {
    const k = `${r.project}|${r.unitCode}`;
    const balance = (run.get(k) ?? 0) + r.due - r.paid;
    run.set(k, balance);
    return { ...r, balance };
  });
}

/**
 * The Bravo-style journal of buyer debt, built on demand from what the app already keeps: each loaded workbook line (when
 * the unit has no signed contract in the app), each installment and receipt of a signed contract, and Kế toán's hand
 * lines. Lease rent is not here; it has its own ledger on «Cho thuê».
 */
export async function journalRows(db: PrismaClient, today: string, f: JournalFilter): Promise<JournalRow[]> {
  const projectWhere = f.project ? { projectCode: f.project } : {};
  const unitWhere = f.unit ? { unitCode: f.unit } : {};
  const [projects, lines, schedule, entries] = await Promise.all([
    db.project.findMany({ select: { code: true, investorCode: true, investor: { select: { name: true } } } }),
    db.saleLedgerLine.findMany({ where: { ...projectWhere, ...unitWhere, section: { not: 'LEASE' } }, include: { import: { select: { fileName: true, createdAt: true } } } }),
    scheduleRows(db, today, f.project ? { projectCode: f.project } : {}),
    db.saleJournalEntry.findMany({ where: { ...projectWhere, ...unitWhere } }),
  ]);
  const entityOf = new Map(projects.map((p) => [p.code, { code: p.investorCode ?? '', name: p.investor?.name ?? '' }]));
  const base = (project: string, unitCode: string) => ({ project, unitCode, entity: entityOf.get(project)?.code ?? '', entityName: entityOf.get(project)?.name ?? '' });
  const rows: Omit<JournalRow, 'balance'>[] = [];

  const inApp = new Set<string>();
  const who = new Map<string, { customer: string; contractNo: string }>();
  for (const i of schedule) {
    const c = i.contract;
    if (f.unit && c.unit.code !== f.unit) continue;
    const k = `${c.projectCode}|${c.unit.code}`;
    const party = { customer: c.customer.name, contractNo: c.contractNo ?? c.code };
    who.set(k, party);
    // MISA already holds the revenue of a contract taken over from the workbook: it keeps its opening line from the file,
    // and only money received in the app is booked.
    if (c.legacy) continue;
    inApp.add(k);
    // An installment is owed from its due day, as the accountants book it; later ones are not debt yet.
    if (i.dueOn > today) continue;
    const part = partOf(i.title);
    rows.push({ id: `i-${i.id}`, on: i.dueOn, ...base(c.projectCode, c.unit.code), ...party, text: `Đợt ${i.no} · ${i.title}`, debitAccount: '131', creditAccount: '5111', amount: Number(i.amount), part, due: Number(i.amount), paid: 0, interest: Number(i.fine), source: 'INSTALLMENT', entryId: null });
  }
  const receipts = await db.saleReceipt.findMany({
    where: { kind: { not: 'PENALTY' }, installmentId: { in: schedule.filter((i) => !f.unit || i.contract.unit.code === f.unit).map((i) => i.id) } },
    select: { id: true, code: true, amount: true, paidOn: true, installment: { select: { no: true, title: true, contract: { select: { projectCode: true, unit: { select: { code: true } } } } } } },
  });
  for (const r of receipts) {
    const c = r.installment!.contract;
    rows.push({ id: `r-${r.id}`, on: day(r.paidOn)!, ...base(c.projectCode, c.unit.code), ...who.get(`${c.projectCode}|${c.unit.code}`)!, text: `Thu tiền ${r.code} · đợt ${r.installment!.no}`, debitAccount: '112', creditAccount: '131', amount: Number(r.amount), part: partOf(r.installment!.title), due: 0, paid: Number(r.amount), interest: 0, source: 'RECEIPT', entryId: null });
  }
  for (const l of lines) {
    const k = `${l.projectCode}|${l.unitCode}`;
    if (inApp.has(k)) continue;
    const party = { customer: l.customerName, contractNo: l.contractNo };
    if (!who.has(k)) who.set(k, party);
    rows.push({ id: `f-${l.id}`, on: day(l.import.createdAt)!, ...base(l.projectCode, l.unitCode), ...party, text: `Số liệu theo tệp ${l.import.fileName}: phải thu theo tiến độ, đã thu lũy kế`, debitAccount: '', creditAccount: '', amount: Number(l.total), part: 'HOUSE', due: Number(l.dueToDate), paid: Number(l.paid), interest: 0, source: 'FILE', entryId: null });
  }
  for (const e of entries) {
    const amount = Number(e.amount);
    rows.push({ id: `m-${e.id}`, on: day(e.on)!, ...base(e.projectCode, e.unitCode), ...(who.get(`${e.projectCode}|${e.unitCode}`) ?? { customer: '', contractNo: '' }), text: e.text, debitAccount: e.debitAccount, creditAccount: e.creditAccount, amount, part: e.part as Part, ...sides(e.debitAccount, e.creditAccount, amount), interest: 0, source: 'MANUAL', entryId: e.id });
  }

  const term = f.q?.trim().toLowerCase();
  // Balance runs over a unit's whole history, so the date window is applied after it.
  return withBalance(rows).filter((r) =>
    (!f.entity?.length || f.entity.includes(r.entity)) && (!f.from || r.on >= f.from) && (!f.to || r.on <= f.to) &&
    (!term || `${r.unitCode} ${r.customer} ${r.contractNo} ${r.text}`.toLowerCase().includes(term)));
}

export function totals(rows: JournalRow[]) {
  const sum = (pick: (r: JournalRow) => number) => rows.reduce((s, r) => s + pick(r), 0);
  return {
    houseDue: sum((r) => (r.part === 'HOUSE' ? r.due : 0)), housePaid: sum((r) => (r.part === 'HOUSE' ? r.paid : 0)),
    furnitureDue: sum((r) => (r.part === 'FURNITURE' ? r.due : 0)), furniturePaid: sum((r) => (r.part === 'FURNITURE' ? r.paid : 0)),
    interest: sum((r) => r.interest), balance: sum((r) => r.due - r.paid),
  };
}
