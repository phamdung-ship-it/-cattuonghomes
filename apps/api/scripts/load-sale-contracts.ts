/**
 * Turns the Khối's debt workbooks already loaded (sale_ledger_line) into customers, units and signed contracts, so Khách hàng 360,
 * the payment schedule, receipts and debt reminders work for buyers from before the app. LEASE rows stay with Cho thuê.
 *
 *   npx tsx scripts/load-sale-contracts.ts --as=<username> [--phones=<file.json>] [--apply]
 *
 * Without --apply it only counts and lists the problems. Running it again after a newer workbook (the 30/11 close) refreshes each
 * contract's figures and adds nothing twice. --phones is a list [{ project, unit, phone }] matched beforehand by unit and owner name.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { searchText } from '@home/server-kit';
import { newPrisma } from '../src/db';
import { vnDay } from '../src/positions/positions';
import { nextCode, phoneKey } from '../src/sale/common';
import { houseOf } from '../src/sale/ledger';
import { unitSearch } from '../src/sale/products.controller';

/** The part of the price not yet due has no date in the workbook; it waits here until the paper schedule is entered. */
export const NOT_DUE_ON = '2099-12-31';

export interface Part { no: number; title: string; amount: number; paidAmount: number; dueOn: string; paidOn: string | null }

/** Two lines that keep the workbook's figures: total, due to date and paid add up exactly as the file states them. */
export function installments(m: { total: number; dueToDate: number; paid: number }, cutoff: string): Part[] {
  const due = Math.min(Math.max(m.dueToDate, 0), m.total);
  const later = m.total - due;
  const laterPaid = Math.min(Math.max(m.paid - due, 0), later);
  const duePaid = m.paid - laterPaid;
  const out: Part[] = [];
  if (due > 0 || duePaid !== 0 || later === 0) out.push({ no: 1, title: 'Đã đến hạn đến ngày chốt sổ công nợ', amount: due, paidAmount: duePaid, dueOn: cutoff, paidOn: duePaid >= due && duePaid > 0 ? cutoff : null });
  if (later > 0) out.push({ no: out.length + 1, title: 'Chưa đến hạn (ngày theo hợp đồng giấy)', amount: later, paidAmount: laterPaid, dueOn: NOT_DUE_ON, paidOn: laterPaid >= later ? cutoff : null });
  return out;
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
/** The workbook's customer code with the name, so one buyer of several units is one customer and a reused code is not merged. */
export const customerKey = (code: string, name: string) => `${code.trim().toUpperCase()}|${fold(name)}`;
export const isCompany = (name: string) => /công ty|cty|tnhh|cổ phần|doanh nghiệp/i.test(name);
/** Shophouse rows (OTM…, LK…) are houses; every other building holds apartments, as in the stock workbook. */
export const unitKind = (code: string) => (/^(OTM|LK)/i.test(houseOf(code)) ? 'Nhà liền kề' : 'Căn hộ');

const n = (v: { toFixed(d: number): string }) => Number(v.toFixed(0));
const seq = (first: string) => {
  const head = first.slice(0, first.lastIndexOf('-') + 1);
  let next = Number(first.slice(head.length));
  return () => `${head}${String(next++).padStart(4, '0')}`;
};

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const as = args.find((x) => x.startsWith('--as='))?.slice(5) ?? 'admin';
  const phonesFile = args.find((x) => x.startsWith('--phones='))?.slice(9);
  const phones = new Map<string, string>((phonesFile ? (JSON.parse(readFileSync(phonesFile, 'utf8')) as { project: string; unit: string; phone: string }[]) : []).map((p) => [`${p.project}|${p.unit}`, phoneKey(p.phone)]));
  const db = newPrisma();
  const user = await db.user.findUniqueOrThrow({ where: { username: as }, select: { id: true } });

  const [lines, imports, units, legacy, takenNos, usedPhones, customers] = await Promise.all([
    db.saleLedgerLine.findMany({ where: { section: { not: 'LEASE' } }, orderBy: [{ projectCode: 'asc' }, { unitCode: 'asc' }] }),
    db.saleLedgerImport.findMany({ select: { id: true, fileName: true, createdAt: true } }),
    db.saleUnit.findMany({ select: { id: true, projectCode: true, code: true, status: true } }),
    db.saleContract.findMany({ where: { legacy: true }, select: { id: true, unitId: true, customerId: true, _count: { select: { receipts: true } } } }),
    db.saleContract.findMany({ where: { legacy: false, contractNo: { not: null } }, select: { contractNo: true } }),
    db.saleCustomer.findMany({ where: { phone: { not: '' } }, select: { id: true, phone: true } }),
    db.saleCustomer.findMany({ where: { note: { startsWith: 'Nạp từ sổ công nợ' } }, select: { id: true, code: true, name: true, note: true, phone: true } }),
  ]);
  const importOf = new Map(imports.map((i) => [i.id, { file: i.fileName, cutoff: vnDay(i.createdAt) }]));
  const unitOf = new Map(units.map((u) => [`${u.projectCode}|${u.code}`, u]));
  const legacyOf = new Map(legacy.map((c) => [c.unitId, c]));
  const phoneOwner = new Map(usedPhones.map((c) => [c.phone, c.id]));
  // The customer key is kept in the note so a second run finds the same customer.
  const customerOf = new Map(customers.map((c) => [c.note.split('\n')[1] ?? '', c]));

  const issues: string[] = [];
  const taken = new Set(takenNos.map((x) => x.contractNo!));
  const usedNo = new Set<string>();
  const nextCustomer = seq(await nextCode(db.saleCustomer, 'KH'));
  const nextContract = seq(await nextCode(db.saleContract, 'HDMB'));
  const stats = { contracts: 0, refreshed: 0, skipped: 0, customers: 0, units: 0, phones: 0, owing: 0 };

  for (const l of lines) {
    const where = `${l.projectCode} ${l.unitCode}`;
    const m = { total: n(l.total), dueToDate: n(l.dueToDate), paid: n(l.paid) };
    if (m.total <= 0) { issues.push(`${where}: giá trị hợp đồng bằng 0, chưa nạp`); stats.skipped++; continue; }
    const { file, cutoff } = importOf.get(l.importId)!;
    const parts = installments(m, cutoff);
    if (m.total - m.paid > 0) stats.owing++;
    if (m.paid > m.total) issues.push(`${where}: đã thu vượt giá trị hợp đồng`);
    if (n(l.overdue) !== Math.max(0, m.dueToDate - m.paid)) issues.push(`${where}: cột quá hạn trong sổ khác (đến hạn − đã thu)`);
    const signed = (l.section === 'AGREEMENT' ? l.agreementOn ?? l.signedOn : l.signedOn ?? l.agreementOn) ?? null;
    if (!signed) issues.push(`${where}: sổ không ghi ngày ký`);

    let contractNo: string | null = l.contractNo || null;
    if (contractNo && (taken.has(contractNo) || usedNo.has(contractNo))) { issues.push(`${where}: số hợp đồng ${contractNo} trùng hợp đồng khác, giữ trong nội dung`); contractNo = null; }
    if (!l.contractNo) issues.push(`${where}: sổ không ghi số hợp đồng`);
    if (contractNo) usedNo.add(contractNo);
    const body = [
      `Hợp đồng ký trước khi dùng ERP, nạp từ sổ công nợ «${file}» chốt ngày ${cutoff.split('-').reverse().join('/')}.`,
      l.section === 'SUSPENDED' ? 'Văn bản tạm đóng: thanh lý tạm treo, đợi hồ sơ.' : '',
      !contractNo && l.contractNo ? `Số hợp đồng trên sổ: ${l.contractNo} (trùng với hợp đồng khác).` : '',
      l.titleStatus ? `Tình trạng sổ: ${l.titleStatus}.` : '',
    ].filter(Boolean).join('\n');

    let unit = unitOf.get(`${l.projectCode}|${l.unitCode}`);
    if (unit && ['AVAILABLE', 'NOT_LAUNCHED'].includes(unit.status)) issues.push(`${where}: căn đã có hợp đồng nhưng vẫn nằm trong bảng hàng tồn`);
    const old = unit ? legacyOf.get(unit.id) : undefined;
    if (old?._count.receipts) { issues.push(`${where}: hợp đồng đã có phiếu thu trên app, không cập nhật số liệu`); stats.skipped++; continue; }

    const key = customerKey(l.customerCode, l.customerName);
    const phone = phones.get(`${l.projectCode}|${l.unitCode}`) ?? '';
    let customer = customerOf.get(key);
    if (!apply) {
      if (!customer) { customerOf.set(key, { id: '', code: '', name: l.customerName, note: '', phone }); stats.customers++; }
      if (!unit) stats.units++;
      if (phone && phone.length >= 9 && !phoneOwner.has(phone)) { phoneOwner.set(phone, key); stats.phones++; }
      old ? stats.refreshed++ : stats.contracts++;
      continue;
    }

    if (!customer) {
      const code = nextCustomer();
      const ok = phone.length >= 9 && !phoneOwner.has(phone) ? phone : '';
      const c = await db.saleCustomer.create({
        data: { code, kind: isCompany(l.customerName) ? 'ORGANIZATION' : 'PERSON', name: l.customerName, phone: ok, note: `Nạp từ sổ công nợ, mã khách trên sổ ${l.customerCode}\n${key}`, createdById: user.id, search: searchText(code, l.customerName, ok, l.customerCode) },
      });
      if (ok) { phoneOwner.set(ok, c.id); stats.phones++; }
      customer = { id: c.id, code, name: c.name, note: c.note, phone: ok };
      customerOf.set(key, customer);
      stats.customers++;
    } else if (!customer.phone && phone.length >= 9 && !phoneOwner.has(phone)) {
      await db.saleCustomer.update({ where: { id: customer.id }, data: { phone, search: searchText(customer.code, customer.name, phone) } });
      phoneOwner.set(phone, customer.id); customer.phone = phone; stats.phones++;
    }
    if (!unit) {
      const block = houseOf(l.unitCode), kind = unitKind(l.unitCode);
      unit = await db.saleUnit.create({ data: { projectCode: l.projectCode, fromLedger: true, code: l.unitCode, block, kind, status: 'CONTRACTED', search: unitSearch({ code: l.unitCode, block, kind, direction: '' }) }, select: { id: true, projectCode: true, code: true, status: true } });
      stats.units++;
    }
    const money = { price: String(m.total), total: String(m.total), lateRatePerDay: 0, body, contractNo, signedOn: signed ? new Date(signed) : null, kind: l.section === 'AGREEMENT' ? 'AGREEMENT' : 'SPA' };
    const rows = parts.map((p) => ({ no: p.no, title: p.title, amount: String(p.amount), paidAmount: String(p.paidAmount), dueOn: new Date(p.dueOn), paidOn: p.paidOn ? new Date(p.paidOn) : null }));
    if (old) {
      await db.$transaction([
        db.saleInstallment.deleteMany({ where: { contractId: old.id } }),
        db.saleContract.update({ where: { id: old.id }, data: { ...money, customerId: customer.id, installments: { create: rows } } }),
      ]);
      stats.refreshed++;
    } else {
      await db.saleContract.create({
        data: { ...money, code: nextContract(), projectCode: l.projectCode, unitId: unit.id, customerId: customer.id, salesUserId: user.id, createdById: user.id, status: 'SIGNED', signMethod: 'PAPER', legacy: true, installments: { create: rows } },
      });
      stats.contracts++;
    }
  }
  console.log(JSON.stringify({ apply, lines: lines.length, ...stats, issues: issues.length }));
  for (const i of issues) console.log(i);
  await db.$disconnect();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
