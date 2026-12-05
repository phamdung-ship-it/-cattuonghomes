/**
 * Brings ours in line with the records of the Khối's own sales app: blocks, NOXH files, the contracts drawn up there (with
 * buyer, co-owner, seller and price build-up), finishing contracts, payment schedules and receipts, handovers, handover
 * notices, pink books, consultation logs and opening notices. Run scripts/load-kd-app.ts first so their customers exist
 * here. A record already brought in is updated where theirs changed; a contract of our debt ledger is never touched, and a
 * unit sold there to someone else is reported as a conflict. Nothing is deleted: what ours holds from their app and theirs
 * no longer has is listed. Running it twice changes nothing more.
 *
 *   npx tsx scripts/load-kd-records.ts --from=<kd-export.json> --as=<username> [--apply]
 *
 * The JSON comes from scripts/export-kd.sql run on a copy of their database. Without --apply it only counts.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { searchText } from '@home/server-kit';
import { newPrisma } from '../src/db';
import { nextCode, phoneKey } from '../src/sale/common';
import { changed, contractStatus, covers, paidOf, pickCustomer, planSteps, priceItem, rentOf, sameBuyer, type TheirPolicy } from './kd-sync';
import { fold, PROJECT } from './load-kd-app';
import { forget, ours as byRef, refsOf, remember } from './import-ref';

type Day = string | null;
type Money = number | string | null;
export interface Who { name: string; phone: string; idNo: string }
export interface TheirBuilding { project: string; code: string; name: string; kind: string; floors: number | null; unitsTotal: number | null; note: string }
export interface TheirMember { name?: string; id_no?: string; phone?: string; relation?: string; bday?: string; bmonth?: string; byear?: string }
export interface TheirNoxh {
  ref: string; project: string; unit: string | null; customer: Who | null; kind: string; receivedOn: Day; planSignOn: Day; signPlace: string; signStatus: string;
  members: TheirMember[]; target: string; items: { n: string; st: string; qty: number }[]; supplementNote: string; supplementDue: Day; status: string;
  sxdSubmitOn: Day; sxdResult: string | null; sxdResultOn: Day; sxdDocNo: string; sxdNote: string; certifier: string; province: string; district: string; ward: string;
}
export interface TheirContract {
  number: string; kind: string; status: string; signStatus: string; signedOn: Day; contractOn: Day; unit: string; customer: Who | null; noxhRef: string | null;
  pretax: Money; vatAmount: Money; afterTax: Money; unitTotal: Money; discount: Money; basePrice: Money; areaNet: Money; areaFloor: Money; cornerPct: Money;
  cornerAmount: Money; maintFee: Money; finishValue: Money; fireInsurance: Money; commonArea: Money; lateRate: Money;
  permanentAddress: string; tempAddress: string; requestOn: Day; coSpouse: boolean | null; coName: string; coIdNo: string; coIdOn: Day; coIdBy: string;
  sellerName: string; sellerAddress: string; sellerPhone: string; sellerTaxCode: string; sellerBankAccount: string; sellerBank: string; sellerRep: string;
  sellerRepTitle: string; sellerProxyNo: string; planSignOn: Day; signPlace: string; loanStatus: string | null; loanBank: string; loanDoc3: boolean | null; note: string;
  value?: Money; reservation?: string | null;
}
export interface TheirReservation {
  code: string; deal: string; unit: string; customer: Who | null; notice: string | null; policy: string | null; unitValue: Money; finishValue: Money; price: Money; rent: Money;
  regAt: string; holdUntil: string | null; deposit: Money; depositOn: Day; docsDueOn: Day; source: string; referrerStaff: string; note: string; status: string;
}
export interface TheirContact { customer: Who | null; unit: string | null; at: string; channel: string; content: string; result: string; commitment: string; nextAt: string | null }
export interface TheirInstallment { contract: string; seq: number; name: string; dueOn: Day; pct: Money; amount: Money; ref: string }
export interface TheirReceipt { voucherNo: string; on: string; contract: string; installment: string | null; amount: Money; content: string }
export interface TheirHandover { contract: string; planOn: Day; handedOn: Day; recordNo: string; recipient: string; electricity: Money; water: Money; note: string }
export interface TheirHandoverNotice { code: string; project: string; block: string; docNo: string; noticeOn: Day; handoverOn: Day; payDays: number | null; units: string; note: string; status: string }
export interface TheirPinkbook {
  unit: string; project: string; contract: string | null; customer: Who | null; submitOn: Day; fileNo: string; appointOn: Day; certNo: string; certBook: string; issuedOn: Day; handedOn: Day; recipient: string;
}
export interface TheirNotice { code: string; deal: string; project: string; title: string; docNo: string; noticeOn: Day; openOn: Day; closeOn: Day; channels: string; units: string; note: string; status: string; unitOpts?: Record<string, string> }

export const NOXH_STATUS: Record<string, string> = { nhap: 'DRAFT', cho_duyet: 'REVIEW', da_nop: 'REVIEW', da_duyet: 'APPROVED', tu_choi: 'RETURNED', can_bo_sung: 'RETURNED' };
export const CONTRACT_STATUS: Record<string, 'DRAFT' | 'SIGNED' | 'CANCELLED' | 'LIQUIDATED'> = { du_thao: 'DRAFT', cho_duyet: 'DRAFT', tu_choi: 'DRAFT', da_ky: 'SIGNED', huy: 'CANCELLED', thanh_ly: 'LIQUIDATED' };
export const SIGN_STATUS: Record<string, string> = { chua_lien_he: 'NOT_CONTACTED', da_lien_he: 'CONTACTED', da_hen: 'BOOKED', can_bo_sung: 'NEED_PAPERS', da_ky: 'SIGNED' };
export const NOTICE_STATUS: Record<string, string> = { nhap: 'DRAFT', cho_duyet: 'PENDING', da_duyet: 'ISSUED', tu_choi: 'REJECTED', huy: 'CANCELLED' };
export const BOOKING_STATUS: Record<string, string> = { nhap: 'HELD', cho_duyet: 'HELD', giu_cho: 'HELD', da_coc: 'DEPOSITED', qua_han: 'EXPIRED', het_han: 'EXPIRED', huy: 'CANCELLED', chuyen_hd: 'CONVERTED' };
const SELLER: Record<string, string> = { truc_tiep: 'DIRECT', khach_gt: 'REFERRAL', ctv: 'CTV', cbnv: 'STAFF', dai_ly: 'AGENCY' };
const CHANNEL: Record<string, string> = { zalo: 'MESSAGE', dien_thoai: 'CALL', goi: 'CALL', gap: 'MEETING', truc_tiep: 'MEETING', email: 'EMAIL', tham_quan: 'VISIT' };
const day = (v: Day) => (v ? new Date(v.slice(0, 10)) : null);
const num = (v: Money) => (v == null || v === '' ? null : Number(v));

export function household(members: TheirMember[], head: Who | null) {
  const out = members.filter((m) => m.name?.trim()).map((m) => {
    const y = Number(m.byear), mo = Number(m.bmonth), d = Number(m.bday);
    const birthDate = y > 1900 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` : undefined;
    return { name: m.name!.trim(), idNo: m.id_no?.trim() ?? '', phone: m.phone?.trim() ?? '', relation: m.relation?.trim() || '', ...(birthDate && { birthDate }) };
  });
  // Their Mẫu 4 rows keep the householder on the file's customer and leave members empty.
  if (!out.length && head?.name) out.push({ name: head.name.trim(), idNo: head.idNo.trim(), phone: head.phone.trim(), relation: 'Chủ hộ' });
  else if (out[0] && !out[0].relation) out[0].relation = 'Chủ hộ';
  return out;
}

export const papers = (items: TheirNoxh['items']) => items.filter((i) => i.n?.trim()).map((i) => ({ item: i.n.trim(), qty: Math.max(0, Math.min(99, Number(i.qty) || 0)), ok: i.st === 'da_nhan' || i.st === 'du' }));

/** Their contract fields that land in our «Thông tin chi tiết» terms; empty ones are left out. */
export function terms(k: TheirContract) {
  const t: Record<string, unknown> = {
    permanentAddress: k.permanentAddress, tempAddress: k.tempAddress, requestOn: k.requestOn?.slice(0, 10), coSpouse: k.coSpouse ?? undefined, coName: k.coName, coIdNo: k.coIdNo,
    coIdOn: k.coIdOn?.slice(0, 10), coIdBy: k.coIdBy, sellerName: k.sellerName, sellerAddress: k.sellerAddress, sellerPhone: k.sellerPhone, sellerTaxCode: k.sellerTaxCode,
    sellerBankAccount: k.sellerBankAccount, sellerBank: k.sellerBank, sellerRep: k.sellerRep, sellerRepTitle: k.sellerRepTitle, sellerProxyNo: k.sellerProxyNo,
    basePricePerM2: num(k.basePrice), areaNet: num(k.areaNet), areaFloor: num(k.areaFloor), cornerPct: num(k.cornerPct), cornerAmount: num(k.cornerAmount), maintFee: num(k.maintFee),
    finishValue: num(k.finishValue), fireInsurance: num(k.fireInsurance), commonArea: num(k.commonArea), planSignOn: k.planSignOn?.slice(0, 10), signPlace: k.signPlace,
    signStatus: SIGN_STATUS[k.signStatus],
  };
  return Object.fromEntries(Object.entries(t).filter(([, v]) => v !== undefined && v !== null && v !== '')) as Record<string, string | number | boolean>;
}

/** Price, tax and total as ours keeps them: theirs when filled, else the unit's price build-up. */
export function money(k: TheirContract, unit: { priceNet: unknown; listPrice: unknown; taxAmount: unknown }) {
  const total = num(k.afterTax) ?? num(k.unitTotal) ?? num(unit.priceNet as Money) ?? num(unit.listPrice as Money);
  if (!total) return null;
  const vat = num(k.vatAmount) ?? num(unit.taxAmount as Money) ?? 0;
  const price = num(k.pretax) ?? total - vat;
  return { price: Math.round(price).toString(), vatAmount: Math.round(vat).toString(), total: Math.round(total).toString(), discount: Math.round(num(k.discount) ?? 0).toString() };
}

type Db = ReturnType<typeof newPrisma>;
interface Ctx {
  apply: boolean; actor: string; count: (k: string) => void; orphans: string[]; customerOf: (w: Who | null) => string | null;
  units: Map<string, { id: string; code: string; projectCode: string }>;
}
const quarterOf = (d: string) => `${d.slice(0, 4)}-Q${Math.ceil(Number(d.slice(5, 7)) / 3)}`;

/**
 * Their issued sale policies become our price list of the project (one list, kept up to date): each unit at its own
 * prices from their product table, a payment plan per policy scoped to the units it covers, the finishing value the
 * policy sets. Their lease policies become the project's lease price, per unit. Then their sign-ups (phiếu đăng ký)
 * are booked on that list, and the contract drawn from one is tied to it.
 */
async function loadPolicies(db: Db, policies: TheirPolicy[], reservations: TheirReservation[], contracts: TheirContract[], c: Ctx) {
  const projectsOf = (kind: string) => [...new Set(policies.filter((p) => p.kind === kind).flatMap((p) => p.projects.map((x) => PROJECT[x]).filter((x): x is string => !!x)))];
  const unitsOf = (projectCode: string) => db.saleUnit.findMany({ where: { projectCode }, orderBy: { code: 'asc' }, select: { id: true, code: true, block: true, floorArea: true, position: true, pretax: true, vatPct: true, priceNet: true, maintFee: true } });
  const lists = new Map<string, string>();
  const [listRefs, leaseRefs, planRefs, noticeRefs] = await Promise.all([refsOf(db, 'price-list'), refsOf(db, 'lease-price'), refsOf(db, 'policy'), refsOf(db, 'notice')]);
  for (const projectCode of projectsOf('ban')) {
    const pols = policies.filter((p) => p.kind === 'ban' && p.projects.some((x) => PROJECT[x] === projectCode));
    const units = await unitsOf(projectCode);
    const items = units.flatMap((u) => { const it = priceItem(u as never, pols.find((p) => covers(p, u.code, u.block)) ?? null); return it ? [{ unitId: u.id, ...it }] : []; });
    const starts = pols.map((p) => p.startOn).filter(Boolean).sort(), ends = pols.map((p) => p.endOn).filter(Boolean).sort();
    const header = { name: `Chính sách bán hàng ${pols.map((p) => `${p.code} v${p.version}`).join(', ')}`.slice(0, 200), status: 'ACTIVE' as const, effectiveFrom: day(starts[0] ?? null), effectiveTo: day(ends.at(-1) ?? null) };
    const withRows = { items: true, policies: true } as const;
    let list = await byRef(listRefs, projectCode, (id) => db.salePriceList.findUnique({ where: { id }, include: withRows }));
    if (!list) {
      c.count('priceListAdded');
      if (!c.apply) continue;
      const version = ((await db.salePriceList.aggregate({ where: { projectCode }, _max: { version: true } }))._max.version ?? 0) + 1;
      // A list that stands for one of their policies carries that policy's code, unless another list already has it.
      const own = pols.length === 1 && !(await db.salePriceList.findUnique({ where: { code: pols[0]!.code }, select: { id: true } }));
      list = await db.salePriceList.create({ data: { projectCode, code: own ? pols[0]!.code : `BG-${projectCode}-${String(version).padStart(2, '0')}`, version, ...header, createdById: c.actor }, include: withRows });
      await remember(db, 'price-list', projectCode, list.id);
    } else {
      const diff = changed(list, header);
      c.count(Object.keys(diff).length ? 'priceListUpdated' : 'priceListKept');
      if (c.apply && Object.keys(diff).length) await db.salePriceList.update({ where: { id: list.id }, data: diff });
    }
    lists.set(projectCode, list.id);
    // Their policy is what the Khối sells by for this project now, so a list made here before steps aside.
    const others = await db.salePriceList.count({ where: { projectCode, status: 'ACTIVE', id: { not: list.id } } });
    if (others) { c.count('priceListRetired'); if (c.apply) await db.salePriceList.updateMany({ where: { projectCode, status: 'ACTIVE', id: { not: list.id } }, data: { status: 'RETIRED' } }); }
    const have = new Map(list.items.map((i) => [i.unitId, i]));
    for (const it of items) {
      const { unitId, ...fields } = it;
      const mine = have.get(unitId);
      const diff = mine ? changed(mine, fields) : fields;
      c.count(!mine ? 'priceItemAdded' : Object.keys(diff).length ? 'priceItemUpdated' : 'priceItemKept');
      if (c.apply && Object.keys(diff).length) await db.salePriceItem.upsert({ where: { priceListId_unitId: { priceListId: list.id, unitId } }, create: { priceListId: list.id, unitId, ...fields }, update: diff });
    }
    const priced = new Set(items.map((i) => i.unitId));
    for (const i of list.items) if (!priced.has(i.unitId)) { c.count('priceItemDropped'); if (c.apply) await db.salePriceItem.delete({ where: { priceListId_unitId: { priceListId: list.id, unitId: i.unitId } } }); }
    const tags = new Set<string>();
    const planRefOf = new Map([...planRefs].map(([r, id]) => [id, r]));
    for (const [n, p] of pols.entries()) {
      const tag = `${projectCode}/${p.code} v${p.version}`;
      tags.add(tag);
      const all = !p.units.trim() || p.units.split(/[,;\s]+/).includes('*');
      const fields = {
        kind: 'PAYMENT_PLAN' as const, name: `${p.code} v${p.version}${p.name ? ` · ${p.name}` : ''}`.slice(0, 200), plan: planSteps(p.paySchedule, p.maintStep),
        unitIds: all ? [] : units.filter((u) => covers(p, u.code, u.block)).map((u) => u.id), condition: p.content.trim(), sortOrder: n + 1,
      };
      const mine = list.policies.find((x) => planRefs.get(tag) === x.id);
      const diff = mine ? changed(mine, fields) : fields;
      c.count(!mine ? 'planAdded' : Object.keys(diff).length ? 'planUpdated' : 'planKept');
      if (!c.apply || !Object.keys(diff).length) continue;
      if (mine) await db.salePolicy.update({ where: { id: mine.id }, data: diff });
      else { const made = await db.salePolicy.create({ data: { priceListId: list.id, ...fields } }); await remember(db, 'policy', tag, made.id); planRefs.set(tag, made.id); }
    }
    // A policy their app replaced: dropped unless a booking already chose it.
    for (const x of list.policies.filter((x) => planRefOf.has(x.id) && !tags.has(planRefOf.get(x.id)!))) {
      if (await db.saleBooking.count({ where: { planId: x.id } })) { c.orphans.push(`payment plan ${x.name} (booked)`); continue; }
      c.count('planDropped');
      if (c.apply) { await db.salePolicy.delete({ where: { id: x.id } }); await forget(db, 'policy', x.id); }
    }
  }

  for (const projectCode of projectsOf('thue')) {
    const pols = policies.filter((p) => p.kind === 'thue' && p.projects.some((x) => PROJECT[x] === projectCode));
    const units = await unitsOf(projectCode);
    const lines = units.flatMap((u) => {
      const p = pols.find((x) => covers(x, u.code, u.block));
      const rent = p && rentOf(p, u as never);
      return p && rent ? [{ kind: u.code, rent, depositMonths: p.depositMode === 'thang' ? Number(p.depositMonths ?? 0) : 0, comps: [] as number[] }] : [];
    });
    const fields = { quarter: quarterOf(pols[0]!.startOn ?? new Date().toISOString()), lines, status: 'ACTIVE', note: `Theo ${pols.map((p) => `${p.code} v${p.version}${p.name ? ` · ${p.name}` : ''}`).join('; ')}` };
    const mine = await byRef(leaseRefs, projectCode, (id) => db.saleLeasePrice.findUnique({ where: { id } }));
    const diff = mine ? changed(mine, fields) : fields;
    c.count(!mine ? 'leasePriceAdded' : Object.keys(diff).length ? 'leasePriceUpdated' : 'leasePriceKept');
    if (!c.apply) continue;
    const id = mine ? mine.id : (await db.saleLeasePrice.create({ data: { code: await nextCode(db.saleLeasePrice, 'BGT'), projectCode, ...fields, createdById: c.actor } })).id;
    if (!mine) await remember(db, 'lease-price', projectCode, id);
    if (mine && Object.keys(diff).length) await db.saleLeasePrice.update({ where: { id }, data: diff as never });
    await db.saleLeasePrice.updateMany({ where: { projectCode, status: 'ACTIVE', id: { not: id } }, data: { status: 'RETIRED' } });
  }

  const booked = new Map<string, string>();
  for (const r of reservations) {
    if (r.deal === 'thue') { c.count('reservationLease'); continue; }
    const unit = c.units.get(r.unit);
    const customerId = c.customerOf(r.customer);
    const listId = unit && lists.get(unit.projectCode);
    if (!unit || !customerId || !listId) { c.count(!unit ? 'reservationNoUnit' : !customerId ? 'reservationNoCustomer' : 'reservationNoPriceList'); continue; }
    const item = await db.salePriceItem.findUnique({ where: { priceListId_unitId: { priceListId: listId, unitId: unit.id } } });
    if (!item) { c.count('reservationNoPrice'); continue; }
    const plans = await db.salePolicy.findMany({ where: { priceListId: listId, kind: 'PAYMENT_PLAN', OR: [{ unitIds: { isEmpty: true } }, { unitIds: { has: unit.id } }] }, orderBy: { sortOrder: 'asc' } });
    const plan = plans.find((p) => r.policy && planRefs.get(`${unit.projectCode}/${r.policy}`) === p.id) ?? plans[0];
    const notice = r.notice ? await byRef(noticeRefs, r.notice, (id) => db.saleNotice.findUnique({ where: { id }, select: { id: true } })) : null;
    const maint = Number(item.maintFee ?? 0);
    // Their sign-up keeps the value it was made at; the list may have moved since.
    const total = r.unitValue != null ? Math.round(Number(r.unitValue)) - maint : Number(item.total ?? 0);
    const fields = {
      unitId: unit.id, customerId, priceListId: listId, planId: plan?.id ?? null, basePrice: item.price, netPrice: item.price, vatRate: item.vatRate, total: String(total), maintFee: String(maint),
      finishValue: String(Math.round(Number(r.finishValue ?? 0))), depositAmount: String(Math.round(Number(r.deposit ?? 0))), depositOn: day(r.depositOn), expiresAt: new Date(r.holdUntil ?? r.regAt),
      status: (BOOKING_STATUS[r.status] ?? 'HELD') as never, noticeId: notice?.id ?? null, sellerSource: SELLER[r.source] ?? 'DIRECT', referrerStaff: r.referrerStaff, docsDueOn: day(r.docsDueOn),
    };
    const mine = await db.saleBooking.findUnique({ where: { code: r.code } });
    const diff = mine ? changed(mine, fields) : fields;
    c.count(!mine ? 'bookingAdded' : Object.keys(diff).length ? 'bookingUpdated' : 'bookingKept');
    if (!c.apply) continue;
    const id = mine ? mine.id : (await db.saleBooking.create({ data: { code: r.code, ...fields, salesUserId: c.actor, note: r.note ?? '', createdAt: new Date(r.regAt) } })).id;
    if (!mine) await remember(db, 'booking', r.code, id);
    if (mine && Object.keys(diff).length) await db.saleBooking.update({ where: { id }, data: diff });
    booked.set(r.code, id);
  }
  for (const k of contracts.filter((x) => x.reservation && x.kind !== 'hoan_thien')) {
    const bookingId = booked.get(k.reservation!);
    const ours = bookingId ? await db.saleContract.findUnique({ where: { contractNo: k.number }, select: { id: true, bookingId: true, legacy: true } }) : null;
    if (!ours || ours.legacy || ours.bookingId === bookingId) continue;
    if (ours.bookingId) { c.orphans.push(`contract ${k.number} tied to another booking`); continue; }
    c.count('contractBookingLinked');
    if (c.apply) await db.saleContract.update({ where: { id: ours.id }, data: { bookingId } });
  }
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const from = args.find((x) => x.startsWith('--from='))?.slice(7);
  const as = args.find((x) => x.startsWith('--as='))?.slice(5) ?? 'admin';
  if (!from) throw new Error('--from=<kd-export.json> is required');
  const data = JSON.parse(readFileSync(from, 'utf8')) as {
    buildings: TheirBuilding[]; noxh: TheirNoxh[]; contracts: TheirContract[]; contacts: TheirContact[]; notices: TheirNotice[];
    installments?: TheirInstallment[]; receipts?: TheirReceipt[]; handovers?: TheirHandover[]; handoverNotices?: TheirHandoverNotice[]; pinkbooks?: TheirPinkbook[];
    policies?: TheirPolicy[]; reservations?: TheirReservation[];
  };
  const db = newPrisma();
  const actor = (await db.user.findUniqueOrThrow({ where: { username: as }, select: { id: true } })).id;
  const stats: Record<string, number> = {};
  const count = (k: string) => { stats[k] = (stats[k] ?? 0) + 1; };
  const conflicts: string[] = [];
  const orphans: string[] = [];

  const units = new Map((await db.saleUnit.findMany({
    select: { id: true, code: true, projectCode: true, block: true, floorArea: true, position: true, pretax: true, vatPct: true, priceNet: true, maintFee: true, listPrice: true, taxAmount: true },
  })).map((u) => [u.code, u]));
  const customers = await db.saleCustomer.findMany({ select: { id: true, code: true, name: true, phone: true, idNo: true } });
  const byId = new Map(customers.filter((c) => c.idNo.trim()).map((c) => [c.idNo.trim(), c]));
  const byPhone = new Map(customers.filter((c) => c.phone).map((c) => [phoneKey(c.phone), c]));
  const byName = new Map<string, typeof customers>();
  for (const c of customers) byName.set(fold(c.name), [...(byName.get(fold(c.name)) ?? []), c]);
  const imported = new Set((await refsOf(db, 'customer')).values());
  const customerOf = (w: Who | null) => (w ? pickCustomer(w, byId, byPhone, byName, imported, phoneKey(w.phone))?.id ?? null : null);

  for (const b of data.buildings) {
    const projectCode = PROJECT[b.project];
    if (!projectCode) { count('buildingNoProject'); continue; }
    if (await db.saleBuilding.findUnique({ where: { projectCode_code: { projectCode, code: b.code } } })) { count('buildingKept'); continue; }
    count('buildingAdded');
    if (apply) await db.saleBuilding.create({ data: { projectCode, code: b.code, name: b.name, kind: /liền kề|lien_ke|shophouse/i.test(b.kind) ? 'ROW_HOUSE' : 'APARTMENT', floors: b.floors, unitsTotal: b.unitsTotal, note: b.note } });
  }

  const files = new Map<string, string>();
  const known = new Map<string, Record<string, unknown> & { id: string }>();
  const noxhRefs = await refsOf(db, 'noxh');
  const noxhRefOf = new Map([...noxhRefs].map(([r, id]) => [id, r]));
  for (const f of await db.saleNoxhFile.findMany({ where: { id: { in: [...noxhRefs.values()] } } })) { const ref = noxhRefOf.get(f.id)!; files.set(ref, f.id); known.set(ref, f); }
  for (const n of data.noxh) {
    const projectCode = PROJECT[n.project];
    if (!projectCode || !n.receivedOn) { count('noxhSkipped'); continue; }
    const fields = {
      projectCode, unitId: (n.unit && units.get(n.unit)?.id) || null, customerId: customerOf(n.customer), kind: n.kind === 'thue' ? 'RENT' : 'BUY',
      receivedOn: day(n.receivedOn)!, planSignOn: day(n.planSignOn), signPlace: n.signPlace, signStatus: n.signStatus === 'da_hen' ? 'BOOKED' : 'NOT_REACHED',
      household: household(n.members, n.customer), target: n.target, items: papers(n.items), supplementNote: n.supplementNote, supplementDue: day(n.supplementDue),
      status: NOXH_STATUS[n.status] ?? 'DRAFT', sxdSubmitOn: day(n.sxdSubmitOn), sxdResult: n.sxdResult === 'duoc_duyet' ? 'OK' : n.sxdResult === 'khong_duyet' ? 'REFUSED' : null,
      sxdResultOn: day(n.sxdResultOn), sxdDocNo: n.sxdDocNo, certifier: n.certifier, province: n.province, district: n.district, ward: n.ward,
    };
    const ours = known.get(n.ref);
    if (ours) {
      const diff = changed(ours, fields);
      if (!Object.keys(diff).length) { count('noxhKept'); continue; }
      count('noxhUpdated');
      if (apply) await db.saleNoxhFile.update({ where: { id: ours.id }, data: diff });
      continue;
    }
    count('noxhAdded');
    if (!apply) continue;
    const code = await nextCode(db.saleNoxhFile, 'NOXH');
    const f = await db.saleNoxhFile.create({ data: { code, ...fields, note: n.sxdNote ?? '', createdById: actor } });
    await remember(db, 'noxh', n.ref, f.id);
    files.set(n.ref, f.id);
  }
  const theirRefs = new Set(data.noxh.map((n) => n.ref));
  for (const [ref, f] of known) if (!theirRefs.has(ref)) orphans.push(`NOXH ${String(f.code)}`);

  const ourNo = new Map<string, string>();
  for (const k of data.contracts) {
    const unit = units.get(k.unit);
    if (k.kind === 'hoan_thien') {
      const sale = unit && await db.saleContract.findFirst({ where: { unitId: unit.id, status: 'SIGNED' }, select: { id: true } });
      if (!sale) { count('finishNoSaleContract'); continue; }
      const status = CONTRACT_STATUS[k.status] ?? 'DRAFT';
      const fields = { contractId: sale.id, value: Math.round(num(k.finishValue) ?? num(k.value ?? null) ?? 0).toString(), discount: Math.round(num(k.discount) ?? 0).toString(), status, signedOn: status === 'SIGNED' ? day(k.signedOn) ?? day(k.contractOn) : null };
      const ours = await db.saleFinishContract.findUnique({ where: { contractNo: k.number } });
      if (ours) {
        const diff = changed(ours, fields);
        count(Object.keys(diff).length ? 'finishUpdated' : 'finishKept');
        if (apply && Object.keys(diff).length) await db.saleFinishContract.update({ where: { id: ours.id }, data: diff });
        continue;
      }
      count('finishAdded');
      if (apply) { const made = await db.saleFinishContract.create({ data: { code: await nextCode(db.saleFinishContract, 'HDHT'), contractNo: k.number, ...fields, createdById: actor } }); await remember(db, 'finish-contract', k.number, made.id); }
      continue;
    }
    if (k.kind !== 'hdmb') { count('contractOtherKind'); continue; }
    const mine = await db.saleContract.findUnique({ where: { contractNo: k.number } });
    if (mine) ourNo.set(k.number, mine.id);
    const customerId = customerOf(k.customer) ?? mine?.customerId ?? null;
    if (!unit || !customerId) { count(unit ? 'contractNoCustomer' : 'contractNoUnit'); continue; }
    if (mine) {
      // A contract of our debt ledger keeps what the ledger says: the money collected before their app existed is ours.
      if (mine.legacy) { count('contractKept'); continue; }
      const m = money(k, unit);
      const status = contractStatus(CONTRACT_STATUS[k.status] ?? 'DRAFT', mine.status);
      const diff = changed(mine, {
        unitId: unit.id, customerId, ...(m ?? {}), status: status as never, signedOn: status === 'SIGNED' ? day(k.signedOn) ?? day(k.contractOn) : null,
        loanStatus: k.loanStatus === 'co' ? 'YES' : k.loanStatus === 'khong' ? 'NO' : null, loanBank: k.loanBank, loanDoc3: !!k.loanDoc3, terms: { ...(mine.terms as object), ...terms(k) },
      });
      count(Object.keys(diff).length ? 'contractUpdated' : 'contractKept');
      if (apply && Object.keys(diff).length) await db.saleContract.update({ where: { id: mine.id }, data: diff });
      continue;
    }
    const live = await db.saleContract.findFirst({ where: { unitId: unit.id, status: { notIn: ['CANCELLED', 'LIQUIDATED'] } }, select: { id: true, kind: true, contractNo: true, terms: true, customerId: true, customer: { select: { name: true, idNo: true } } } });
    // Their HĐMB converting the buyer's loan agreement (HĐV) of the unit stands beside it, tied by prev_id, as in their app.
    const converts = live?.kind === 'AGREEMENT' && (live.customerId === customerId || sameBuyer(live.customer, k, data.noxh.find((n) => n.ref === k.noxhRef)?.members));
    if (live && !converts) {
      // A unit sold to someone else in our debt workbook is a conflict for the Khối to settle, never merged.
      if (live.customerId !== customerId && fold(live.customer.name) !== fold(k.customer?.name ?? '')) { count('contractConflict'); conflicts.push(`${k.unit} · ${k.number} · ours ${live.contractNo ?? live.id}`); continue; }
      const diff = changed(live, { ...(!live.contractNo && { contractNo: k.number }), terms: { ...terms(k), ...(live.terms as object) } });
      count(Object.keys(diff).length ? 'contractFilled' : 'contractKept');
      if (apply && Object.keys(diff).length) await db.saleContract.update({ where: { id: live.id }, data: diff });
      continue;
    }
    const m = money(k, unit);
    if (!m) { count('contractNoPrice'); continue; }
    count(converts ? 'contractAddedAfterLoan' : 'contractAdded');
    if (!apply) continue;
    const noxhFileId = k.noxhRef ? files.get(k.noxhRef) ?? null : null;
    const taken = noxhFileId ? await db.saleContract.findUnique({ where: { noxhFileId }, select: { id: true } }) : null;
    const status = CONTRACT_STATUS[k.status] ?? 'DRAFT';
    const made = await db.saleContract.create({ data: {
      code: await nextCode(db.saleContract, 'HDMB'), contractNo: k.number, projectCode: unit.projectCode, unitId: unit.id, customerId, salesUserId: actor, createdById: actor,
      ...m, status, signedOn: status === 'SIGNED' ? day(k.signedOn) ?? day(k.contractOn) : null, terms: terms(k), noxhFileId: taken ? null : noxhFileId,
      loanStatus: k.loanStatus === 'co' ? 'YES' : k.loanStatus === 'khong' ? 'NO' : null, loanBank: k.loanBank, loanDoc3: !!k.loanDoc3, prevId: converts ? live!.id : null,
    } });
    ourNo.set(k.number, made.id);
  }
  const theirNos = new Set(data.contracts.map((k) => k.number));
  for (const k of await db.saleContract.findMany({ where: { legacy: false, contractNo: { startsWith: 'HDCH.' } }, select: { code: true, contractNo: true } })) if (!theirNos.has(k.contractNo!)) orphans.push(`contract ${k.code} (${k.contractNo})`);

  // Schedules and receipts only for contracts drawn up in their app: a ledger contract's schedule comes from the debt workbook.
  const appContract = async (no: string) => { const id = ourNo.get(no); return id ? db.saleContract.findFirst({ where: { id, legacy: false }, select: { id: true } }) : null; };
  const seqOf = new Map((data.installments ?? []).map((i) => [i.ref, i.seq]));
  const byContract = new Map<string, TheirInstallment[]>();
  for (const i of data.installments ?? []) byContract.set(i.contract, [...(byContract.get(i.contract) ?? []), i]);
  for (const [no, rows] of byContract) {
    const k = await appContract(no);
    if (!k) {
      // Their finishing contract's schedule («Tiến độ thu giá trị hoàn thiện») is kept on our finishing contract.
      const f = await db.saleFinishContract.findUnique({ where: { contractNo: no } });
      if (!f) { count('scheduleNoContract'); continue; }
      const schedule = rows.map((i) => ({ no: i.seq, title: i.name.slice(0, 500), percent: num(i.pct), amount: Math.round(num(i.amount) ?? 0), dueOn: i.dueOn?.slice(0, 10) ?? null }));
      const diff = changed(f, { schedule });
      count(Object.keys(diff).length ? 'finishScheduleUpdated' : 'finishScheduleKept');
      if (apply && Object.keys(diff).length) await db.saleFinishContract.update({ where: { id: f.id }, data: { schedule } });
      continue;
    }
    const ours = new Map((await db.saleInstallment.findMany({ where: { contractId: k.id } })).map((i) => [i.no, i]));
    for (const i of rows) {
      if (!i.dueOn) { count('installmentNoDue'); continue; }
      const fields = { title: i.name.slice(0, 500), percent: num(i.pct), amount: Math.round(num(i.amount) ?? 0).toString(), dueOn: day(i.dueOn)! };
      const mine = ours.get(i.seq);
      if (!mine) { count('installmentAdded'); if (apply) await db.saleInstallment.create({ data: { contractId: k.id, no: i.seq, ...fields } }); continue; }
      const diff = changed(mine, fields);
      count(Object.keys(diff).length ? 'installmentUpdated' : 'installmentKept');
      if (apply && Object.keys(diff).length) await db.saleInstallment.update({ where: { id: mine.id }, data: diff });
    }
    for (const [n, i] of ours) if (!rows.some((r) => r.seq === n)) orphans.push(`installment ${n} of ${no} (${i.id})`);
  }
  const touched = new Set<string>();
  const receiptRefs = await refsOf(db, 'receipt');
  for (const r of data.receipts ?? []) {
    const ref = `${r.voucherNo} · ${r.contract}`;
    const seen = () => byRef(receiptRefs, ref, (id) => db.saleReceipt.findUnique({ where: { id }, select: { id: true } }));
    const k = await appContract(r.contract);
    if (!k) {
      // A receipt of their finishing contract goes on the sale contract it belongs to, as kind FINISH, outside its schedule.
      const f = await db.saleFinishContract.findUnique({ where: { contractNo: r.contract }, select: { contractId: true } });
      if (!f) { count('receiptNoContract'); continue; }
      if (await seen()) { count('finishReceiptKept'); continue; }
      count('finishReceiptAdded');
      if (apply) { const made = await db.saleReceipt.create({ data: { code: await nextCode(db.saleReceipt, 'PT'), contractId: f.contractId, kind: 'FINISH', amount: Math.round(num(r.amount) ?? 0).toString(), paidOn: day(r.on)!, note: r.content ?? '', createdById: actor } }); await remember(db, 'receipt', ref, made.id); }
      continue;
    }
    if (await seen()) { count('receiptKept'); continue; }
    const seq = r.installment ? seqOf.get(r.installment) : undefined;
    const inst = apply || seq != null ? await db.saleInstallment.findFirst({ where: { contractId: k.id, ...(seq != null ? { no: seq } : {}) }, orderBy: { no: 'asc' }, select: { id: true } }) : null;
    count('receiptAdded');
    if (!apply) continue;
    const made = await db.saleReceipt.create({ data: {
      code: await nextCode(db.saleReceipt, 'PT'), contractId: k.id, installmentId: inst?.id ?? null, kind: 'INSTALLMENT', amount: Math.round(num(r.amount) ?? 0).toString(),
      paidOn: day(r.on)!, note: r.content ?? '', createdById: actor,
    } });
    await remember(db, 'receipt', ref, made.id);
    if (inst) touched.add(inst.id);
  }
  // Paid amounts follow the receipts, so a rerun lands on the same figure however many receipts were added.
  for (const id of touched) {
    const i = await db.saleInstallment.findUniqueOrThrow({ where: { id }, include: { receipts: { where: { kind: { not: 'PENALTY' } }, select: { amount: true, paidOn: true } } } });
    const p = paidOf(Number(i.amount), i.receipts.map((r) => ({ amount: Number(r.amount), paidOn: r.paidOn.toISOString().slice(0, 10) })));
    await db.saleInstallment.update({ where: { id }, data: { paidAmount: p.paidAmount.toString(), paidOn: p.paidOn ? new Date(p.paidOn) : null } });
  }

  for (const h of data.handovers ?? []) {
    const id = ourNo.get(h.contract);
    if (!id) { count('handoverNoContract'); continue; }
    const fields = { plannedOn: day(h.planOn), handedOn: day(h.handedOn), recordNo: h.recordNo, recipient: h.recipient, electricity: num(h.electricity), water: num(h.water) };
    const ours = await db.saleHandover.findUnique({ where: { contractId: id } });
    const diff = ours ? changed(ours, fields) : fields;
    count(!ours ? 'handoverAdded' : Object.keys(diff).length ? 'handoverUpdated' : 'handoverKept');
    if (apply && Object.keys(diff).length) await db.saleHandover.upsert({ where: { contractId: id }, create: { contractId: id, ...fields }, update: diff });
    if (apply && !ours) await remember(db, 'handover', h.contract, id);
  }

  const handoverNoticeRefs = await refsOf(db, 'handover-notice');
  for (const n of data.handoverNotices ?? []) {
    const projectCode = PROJECT[n.project];
    if (!projectCode || !n.handoverOn) { count('handoverNoticeSkipped'); continue; }
    const to = new Date(`${n.handoverOn.slice(0, 10)}T00:00:00Z`); to.setUTCDate(to.getUTCDate() + (n.payDays ?? 0));
    const fields = { projectCode, block: n.block, docNo: n.docNo, fromOn: day(n.handoverOn)!, toOn: to, issuedOn: n.status === 'da_duyet' ? day(n.noticeOn) ?? day(n.handoverOn) : null, cancelledAt: n.status === 'huy' ? day(n.noticeOn) ?? new Date() : null };
    const ours = await byRef(handoverNoticeRefs, n.code, (id) => db.saleHandoverNotice.findUnique({ where: { id } }));
    if (ours) {
      const diff = changed(ours, fields);
      count(Object.keys(diff).length ? 'handoverNoticeUpdated' : 'handoverNoticeKept');
      if (apply && Object.keys(diff).length) await db.saleHandoverNotice.update({ where: { id: ours.id }, data: diff });
      continue;
    }
    count('handoverNoticeAdded');
    if (apply) { const made = await db.saleHandoverNotice.create({ data: { code: await nextCode(db.saleHandoverNotice, 'TBBG'), kind: 'HANDOVER', ...fields, note: [n.note, n.units && `Căn: ${n.units}`].filter(Boolean).join('\n'), createdById: actor } }); await remember(db, 'handover-notice', n.code, made.id); }
  }

  for (const b of data.pinkbooks ?? []) {
    const projectCode = PROJECT[b.project];
    const unit = units.get(b.unit);
    if (!projectCode || !unit) { count('pinkbookNoUnit'); continue; }
    const contractId = (b.contract && ourNo.get(b.contract)) || null;
    const fields = {
      unitId: unit.id, ...(contractId && { contractId }), submittedOn: day(b.submitOn), receiptNo: b.fileNo, appointmentOn: day(b.appointOn), issueNo: b.certNo, bookNo: b.certBook,
      issuedOn: day(b.issuedOn), deliveredOn: day(b.handedOn), recipient: b.recipient,
    };
    const ours = await db.saleTitle.findUnique({ where: { projectCode_unitCode: { projectCode, unitCode: b.unit } } });
    const diff = ours ? changed(ours, fields) : fields;
    count(!ours ? 'pinkbookAdded' : Object.keys(diff).length ? 'pinkbookUpdated' : 'pinkbookKept');
    if (!apply || !Object.keys(diff).length) continue;
    const buyer = contractId ? await db.saleContract.findUnique({ where: { id: contractId }, select: { customer: { select: { name: true, phone: true } } } }) : null;
    const name = buyer?.customer.name ?? b.customer?.name ?? '';
    await db.saleTitle.upsert({
      where: { projectCode_unitCode: { projectCode, unitCode: b.unit } }, update: diff,
      create: { projectCode, unitCode: b.unit, ...fields, customerName: name, customerPhone: buyer?.customer.phone ?? b.customer?.phone ?? '', source: 'APP', category: 'READY', search: searchText(b.unit, name) },
    });
  }

  // Their app keeps a few leads twice under one name with neither phone nor ID card; nothing tells them apart there or here,
  // so a log of such a lead goes to the first blank one of that name.
  const blankNamesake = (w: Who | null) => (w && !w.phone && !w.idNo ? (byName.get(fold(w.name)) ?? []).filter((x) => !x.phone && !x.idNo.trim() && imported.has(x.id)).sort((a, b) => a.code.localeCompare(b.code))[0]?.id ?? null : null);
  for (const c of data.contacts) {
    const customerId = customerOf(c.customer) ?? blankNamesake(c.customer);
    if (!customerId) { count('contactNoCustomer'); continue; }
    const at = new Date(c.at);
    if (await db.saleInteraction.findFirst({ where: { customerId, at, content: c.content } })) { count('contactKept'); continue; }
    count('contactAdded');
    if (apply) await db.saleInteraction.create({ data: {
      customerId, userId: actor, kind: CHANNEL[c.channel] ?? 'NOTE', content: c.content, outcome: c.result, at, nextAt: c.nextAt ? new Date(c.nextAt) : null,
      unitId: (c.unit && units.get(c.unit)?.id) || null, commitment: c.commitment,
    } });
  }

  const noticeRefs = await refsOf(db, 'notice');
  for (const n of data.notices) {
    const projectCode = PROJECT[n.project];
    if (!projectCode) { count('noticeNoProject'); continue; }
    const unitIds = n.units.split(',').map((s) => units.get(s.trim())?.id).filter((x): x is string => !!x);
    const deal = n.deal === 'thue' ? 'LEASE' : 'SALE';
    // Their unit_opts: «thue» lets the unit, «ban» lets it on the sale plan; a unit they left without one is let.
    const opts = Object.fromEntries(Object.entries(n.unitOpts ?? {}).map(([code, v]) => [code.trim().toUpperCase(), v]));
    const unitPlans = deal === 'LEASE' ? Object.fromEntries(n.units.split(',').map((s) => s.trim()).filter((c) => units.has(c)).map((c) => [units.get(c)!.id, opts[c.toUpperCase()] === 'ban' ? 'SELL' : 'LEASE'])) : {};
    const status = NOTICE_STATUS[n.status] ?? 'DRAFT';
    const fields = { projectCode, deal, title: n.title, docNo: n.docNo, noticeOn: day(n.noticeOn), openOn: day(n.openOn), closeOn: day(n.closeOn), channels: n.channels, unitIds, unitPlans, launchedIds: status === 'ISSUED' && deal === 'SALE' ? unitIds : [], status };
    const ours = await byRef(noticeRefs, n.code, (id) => db.saleNotice.findUnique({ where: { id } }));
    if (ours) {
      const diff = changed(ours, fields);
      count(Object.keys(diff).length ? 'noticeUpdated' : 'noticeKept');
      if (apply && Object.keys(diff).length) await db.saleNotice.update({ where: { id: ours.id }, data: diff });
      continue;
    }
    count('noticeAdded');
    if (apply) {
      const made = await db.saleNotice.create({ data: { code: await nextCode(db.saleNotice, deal === 'LEASE' ? 'TB-CHOTHUE' : 'TB-MOBAN'), ...fields, note: n.note ?? '', createdById: actor } });
      await remember(db, 'notice', n.code, made.id);
    }
  }
  await loadPolicies(db, data.policies ?? [], data.reservations ?? [], data.contracts, { apply, actor, count, orphans, customerOf, units });

  const theirNotices = new Set(data.notices.map((n) => n.code));
  const noticeCodes = new Map((await db.saleNotice.findMany({ where: { id: { in: [...noticeRefs.values()] } }, select: { id: true, code: true } })).map((s) => [s.id, s.code]));
  for (const [ref, id] of noticeRefs) if (!theirNotices.has(ref) && noticeCodes.has(id)) orphans.push(`notice ${noticeCodes.get(id)}`);

  console.log(JSON.stringify(stats));
  if (conflicts.length) console.log(`Căn đã có hợp đồng của người mua khác (không ghi):\n${conflicts.join('\n')}`);
  if (orphans.length) console.log(`Có ở đây từ app Khối nhưng app Khối không còn (không xoá, cần xem):\n${orphans.join('\n')}`);
  console.log(apply ? 'ĐÃ GHI' : 'CHẠY THỬ – chưa ghi gì');
  await db.$disconnect();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main().catch((e) => { console.error(e); process.exit(1); });
