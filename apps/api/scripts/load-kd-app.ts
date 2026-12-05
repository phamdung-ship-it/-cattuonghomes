/**
 * Brings what the Khối's own sales app holds into ours: the price build-up and sale status of each unit, and the buyers'
 * details (ID card, address, phone…) that the debt workbooks never had. Their unit status wins except on a unit sold in
 * our ledger (see unitStatus in kd-sync.ts); for buyers a field is only filled where ours is empty. Running it twice
 * changes nothing more.
 *
 *   npx tsx scripts/load-kd-app.ts --from=<kd-app.json> --as=<username> [--apply]
 *
 * The JSON comes from scripts/export-kd.sql run on a copy of their database. Without --apply it only counts.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { searchText } from '@home/server-kit';
import { newPrisma } from '../src/db';
import { nextCode, phoneKey } from '../src/sale/common';
import { refsOf, remember } from './import-ref';
import { changed, fold, pickCustomer, unitStatus } from './kd-sync';
import { isCompany } from './load-sale-contracts';

type Money = number | string | null;
export interface TheirUnit {
  code: string; basePrice: Money; pretax: Money; vatPct: Money; taxAmount: Money; priceNet: Money; maintFee: Money;
  finishValue: Money; totalPrice: Money; position: string; doorDir: string; balconyDir: string; handoverPlan: string; activated: boolean; status?: string | null;
}
export interface TheirCustomer {
  name: string; phone: string; phone2: string; email: string; taxCode: string; bankAccount: string; kind: string; stage: string;
  source: string; project: string | null; needs: string; budget: Money; idNo: string; idIssuedOn: string | null; idIssuedBy: string;
  birthDate: string | null; address: string; units: string[];
}

/** Their project codes against ours. */
export const PROJECT: Record<string, string> = { TNT: '01', TN: '04', ECO: '05', TNS: '06', CTS: '07', DHP: '08' };
export const STAGE: Record<string, string> = { moi: 'NEW', dang_cham_soc: 'CARING', quan_tam_cao: 'HOT', da_nop_hsmn: 'FILED', da_ra_so: 'TITLE_ISSUED' };
export const SOURCE: Record<string, string> = { zalo: 'ZALO', truc_tiep: 'WALK_IN' };
export { fold };

/** The fields of theirs that fill an empty field of ours; ours wins where both have a value. */
export function fillBlanks(ours: Record<string, unknown>, theirs: TheirCustomer) {
  const out: Record<string, unknown> = {};
  const text = (k: string, v: string) => { if (v.trim() && !String(ours[k] ?? '').trim()) out[k] = v.trim(); };
  text('phone2', theirs.phone2); text('email', theirs.email); text('taxCode', theirs.taxCode); text('bankAccount', theirs.bankAccount);
  text('idNo', theirs.idNo); text('idIssuedBy', theirs.idIssuedBy); text('address', theirs.address); text('needs', theirs.needs);
  if (theirs.idIssuedOn && !ours.idIssuedOn) out.idIssuedOn = new Date(theirs.idIssuedOn);
  if (theirs.birthDate && !ours.birthDate) out.birthDate = new Date(theirs.birthDate);
  if (theirs.budget != null && ours.budget == null) out.budget = theirs.budget;
  const project = theirs.project ? PROJECT[theirs.project] : undefined;
  if (project && !ours.interestProject) out.interestProject = project;
  const stage = STAGE[theirs.stage];
  if (stage && (ours.stage ?? 'NEW') === 'NEW' && stage !== 'NEW') out.stage = stage;
  const source = SOURCE[theirs.source];
  if (source && (ours.source ?? 'OTHER') === 'OTHER') out.source = source;
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const from = args.find((x) => x.startsWith('--from='))?.slice(7);
  const as = args.find((x) => x.startsWith('--as='))?.slice(5) ?? 'admin';
  if (!from) throw new Error('--from=<kd-app.json> is required');
  const data = JSON.parse(readFileSync(from, 'utf8')) as { units: TheirUnit[]; customers: TheirCustomer[] };
  const db = newPrisma();
  const user = await db.user.findUniqueOrThrow({ where: { username: as }, select: { id: true } });
  const stats = { units: 0, unitsMissing: 0, unitsChanged: 0, statusTaken: 0, statusLedger: 0, statusConflict: 0, byUnit: 0, byPhone: 0, byIdNo: 0, created: 0, filled: 0, phones: 0, unchanged: 0 };
  const conflicts: string[] = [];

  const units = new Map((await db.saleUnit.findMany({ select: {
    id: true, code: true, status: true, listPrice: true, basePrice: true, pretax: true, vatPct: true, taxAmount: true, priceNet: true, maintFee: true, finishValue: true, totalPrice: true,
    position: true, doorDir: true, balconyDir: true, handoverPlan: true, activated: true,
  } })).map((u) => [u.code, u]));
  const ledgerSold = new Set((await db.saleContract.findMany({ where: { legacy: true, status: { notIn: ['CANCELLED', 'LIQUIDATED'] } }, select: { unitId: true } })).map((k) => k.unitId));
  // Their HĐMB draft converting the buyer's own HĐV (load-kd-records.ts ties it by prevId) is the same sale, not a clash.
  const converting = new Set((await db.saleContract.findMany({ where: { prevId: { not: null }, status: { notIn: ['CANCELLED', 'LIQUIDATED'] } }, select: { unitId: true } })).map((k) => k.unitId));
  for (const t of data.units) {
    const u = units.get(t.code);
    if (!u) { stats.unitsMissing++; continue; }
    stats.units++;
    const { code: _code, status: theirStatus, ...prices } = t;
    const v0 = unitStatus(theirStatus ?? null, u.status, ledgerSold.has(u.id));
    const verdict = v0.why === 'conflict' && converting.has(u.id) ? { status: null, why: 'ledger' as const } : v0;
    if (verdict.why === 'take') stats.statusTaken++;
    if (verdict.why === 'ledger') stats.statusLedger++;
    if (verdict.why === 'conflict') { stats.statusConflict++; conflicts.push(`${t.code} · theirs ${theirStatus} · ours ${u.status} (ledger sale)`); }
    const data2 = changed(u, { ...prices, ...(u.listPrice == null && t.totalPrice != null && { listPrice: t.totalPrice }), ...(verdict.status && { status: verdict.status as never }) });
    if (!Object.keys(data2).length) continue;
    stats.unitsChanged++;
    if (apply) await db.saleUnit.update({ where: { id: u.id }, data: data2 });
  }

  const customers = await db.saleCustomer.findMany();
  const byPhone = new Map(customers.filter((c) => c.phone).map((c) => [phoneKey(c.phone), c]));
  const byIdNo = new Map(customers.filter((c) => c.idNo).map((c) => [c.idNo.trim(), c]));
  const buyerOfUnit = new Map((await db.saleContract.findMany({ where: { liquidatedOn: null }, select: { unit: { select: { code: true } }, customerId: true } })).map((k) => [k.unit.code, k.customerId]));
  const byId = new Map(customers.map((c) => [c.id, c]));
  // A customer an earlier run brought in without phone or ID card is found again by name, so a rerun creates nobody twice.
  const imported = new Set((await refsOf(db, 'customer')).values());
  const byKhoiName = new Map<string, (typeof customers)[number][]>();
  const khoiCount = new Map<string, number>();
  for (const c of customers.filter((x) => imported.has(x.id))) {
    byKhoiName.set(fold(c.name), [...(byKhoiName.get(fold(c.name)) ?? []), c]);
    khoiCount.set(fold(c.name), (khoiCount.get(fold(c.name)) ?? 0) + 1);
  }
  // Their app can hold two people of one name without phone: as many of that name as they have, never more.
  const theirCount = new Map<string, number>();
  for (const t of data.customers) theirCount.set(fold(t.name), (theirCount.get(fold(t.name)) ?? 0) + 1);

  for (const t of data.customers) {
    const phone = phoneKey(t.phone);
    const unitMatch = t.units.map((code) => byId.get(buyerOfUnit.get(code) ?? '')).find((c) => c && fold(c.name) === fold(t.name));
    const idMatch = t.idNo.trim() ? byIdNo.get(t.idNo.trim()) : undefined;
    const ours = unitMatch ?? pickCustomer(t, byIdNo, byPhone, byKhoiName, imported, phone) ?? undefined;
    const phoneMatch = !idMatch && ours && phoneKey(ours.phone) === phone;
    if (!ours) {
      const n = fold(t.name);
      if ((khoiCount.get(n) ?? 0) >= (theirCount.get(n) ?? 0)) { stats.unchanged++; continue; }
      khoiCount.set(n, (khoiCount.get(n) ?? 0) + 1);
      stats.created++;
      if (apply) {
        const code = await nextCode(db.saleCustomer, 'KH');
        const ok = phone.length >= 9 && !byPhone.has(phone) ? phone : '';
        const c = await db.saleCustomer.create({ data: {
          code, name: t.name.trim(), kind: isCompany(t.name) ? 'ORGANIZATION' : 'PERSON', phone: ok, createdById: user.id,
          ...fillBlanks({}, t), search: searchText(code, t.name, ok, t.idNo),
        } });
        await remember(db, 'customer', c.id, c.id);
        if (ok) byPhone.set(ok, c);
      }
      continue;
    }
    if (unitMatch) stats.byUnit++; else if (phoneMatch) stats.byPhone++; else stats.byIdNo++;
    const data2 = fillBlanks(ours as unknown as Record<string, unknown>, t);
    if (!ours.phone && phone.length >= 9 && !byPhone.has(phone)) { data2.phone = phone; stats.phones++; }
    if (!Object.keys(data2).length) { stats.unchanged++; continue; }
    stats.filled++;
    if (apply) {
      await db.saleCustomer.update({ where: { id: ours.id }, data: { ...data2, search: searchText(ours.code, ours.name, (data2.phone as string) ?? ours.phone, (data2.idNo as string) ?? ours.idNo) } });
      if (data2.phone) byPhone.set(data2.phone as string, ours);
    }
  }
  console.log(JSON.stringify(stats));
  if (conflicts.length) console.log(`Căn bán trong sổ công nợ mà app Khối đang giao dịch với người khác (giữ nguyên, cần Khối quyết):\n${conflicts.join('\n')}`);
  console.log(apply ? 'ĐÃ GHI' : 'CHẠY THỬ – chưa ghi gì');
  await db.$disconnect();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main().catch((e) => { console.error(e); process.exit(1); });
