import type { PrismaClient } from '../generated/prisma/client';
import { day } from '../schedule/schedule.service';
import { BAN_ACCOUNTANT, BAN_CARE, BAN_HEAD, BAN_LEASE, BAN_MARKETING, BAN_TITLES } from './ban';
import { bandOf } from './ban';
import { banProjects, MONEY_RULES, type MoneyRules } from './ban-rules';
import { big, holdersOf } from './common';
import { CARE_RULES, monthsBetween, rulesOf } from './lease';

/** Percent `rate` (up to four decimals) of `base`, whole đồng, rounded down. */
export const pct = (base: bigint, rate: number) => (base * BigInt(Math.round(rate * 10_000))) / 1_000_000n;

export interface Share { userId: string; percent: number }

/** An amount split by percentages that add to 100; the last share takes the rounding. */
export function split(amount: bigint, shares: Share[]): { userId: string; amount: bigint }[] {
  let left = amount;
  return shares.map((s, i) => {
    const part = i === shares.length - 1 ? left : pct(amount, s.percent);
    left -= part;
    return { userId: s.userId, amount: part };
  });
}

/** The support fund shared by KPI points (Điều 17.1); the largest holder takes the rounding. Nobody with points, nothing shared. */
export function byPoints(pool: bigint, points: Record<string, number>): { userId: string; amount: bigint }[] {
  const people = Object.entries(points).filter(([, p]) => p > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const total = people.reduce((s, [, p]) => s + p, 0);
  if (!total) return [];
  const scaled = BigInt(Math.round(total * 100));
  const parts = people.map(([userId, p]) => ({ userId, amount: (pool * BigInt(Math.round(p * 100))) / scaled }));
  parts[0]!.amount += pool - parts.reduce((s, x) => s + x.amount, 0n);
  return parts;
}

/** Điều 17.4: a sale at list price earns a share of the discount the band allowed, never more than the direct commission. */
export function listPriceBonus(base: bigint, band: number, direct: bigint, rate: number): bigint {
  const bonus = pct(pct(base, band), rate);
  return bonus > direct ? direct : bonus;
}

/** Điều 19.3: the day the year's delivered books reach the target, or null; `days` are the delivery days, one per book. */
export function targetReachedOn(days: string[], target: number): string | null {
  if (target <= 0 || days.length < target) return null;
  return [...days].sort()[target - 1]!;
}

/** Điều 20.1: the first part once signed with `firstAt` % collected, the second at `secondAt` % or on handover. */
export function milestones(collected: bigint, total: bigint, handedOver: boolean, r: Pick<MoneyRules, 'firstAt' | 'secondAt'>) {
  const at = (p: number) => total > 0n && collected * 100n >= total * BigInt(p);
  return { first: at(r.firstAt), second: at(r.secondAt) || handedOver };
}

export interface Draft {
  kind: string; userId?: string | null; agentId?: string | null; contractId?: string | null; leaseId?: string | null; milestone?: number | null;
  ref: string; base: bigint; rate: number; amount: bigint;
}

export const payeeOf = (l: { userId?: string | null; agentId?: string | null }) => (l.userId ? `u:${l.userId}` : l.agentId ? `a:${l.agentId}` : null);

/**
 * QT-12 (c): a payee whose month ends below zero (a clawback larger than what it earned) is paid nothing and the rest is
 * carried to the next sheets. Returns the lines that bring each such payee to zero, and what is carried.
 */
export function settle(lines: Draft[]): { zeroing: Draft[]; carry: Record<string, string> } {
  const totals = new Map<string, bigint>();
  for (const l of lines) {
    const k = payeeOf(l);
    if (k) totals.set(k, (totals.get(k) ?? 0n) + l.amount);
  }
  const zeroing: Draft[] = [];
  const carry: Record<string, string> = {};
  for (const [k, t] of totals) {
    if (t >= 0n) continue;
    carry[k] = (-t).toString();
    zeroing.push({ kind: 'CARRY_NEXT', ...(k.startsWith('u:') ? { userId: k.slice(2) } : { agentId: k.slice(2) }), ref: 'Chuyển trừ vào kỳ sau', base: 0n, rate: 0, amount: -t });
  }
  return { zeroing, carry };
}

const monthEnd = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
const first = async (db: PrismaClient, seat: string) => (await holdersOf(db, seat))[0] ?? null;

/** Who shares the support fund by default: the support seats of Điều 17.1, equal points until the month's KPI says otherwise. */
export async function defaultPoints(db: PrismaClient): Promise<Record<string, number>> {
  const people = await holdersOf(db, BAN_MARKETING, BAN_CARE, BAN_ACCOUNTANT, BAN_LEASE);
  return Object.fromEntries(people.map((u) => [u, 100]));
}

/**
 * BM-15 for a month over every Ban project (Chương IV): sale commission per milestone reached by the month's end and not on
 * an earlier sheet, lease commission for leases whose deposit and first period came in that month and extensions signed in
 * it, the pink-book bonus for books handed over in it, clawback of what was paid on contracts since liquidated, and what
 * earlier sheets carried. Rates are each contract's project rules.
 */
export async function banSheetLines(db: PrismaClient, month: string, points: Record<string, number>, carryIn: Record<string, string>): Promise<{ lines: Draft[]; carry: Record<string, string> }> {
  const end = monthEnd(month);
  const endDate = new Date(end);
  const startDate = new Date(`${month}-01`);
  const projects = await banProjects(db);
  const rules = new Map(projects.map((p) => [p.projectCode, p.money]));
  const ruleOf = (code: string) => rules.get(code) ?? MONEY_RULES;
  const codes = projects.map((p) => p.projectCode);
  const earlier = await db.saleBanCommissionLine.findMany({ where: { sheet: { month: { lt: month } }, contractId: { not: null } }, select: { contractId: true, milestone: true, kind: true, userId: true, agentId: true, amount: true } });
  const taken = new Set(earlier.filter((x) => x.milestone).map((x) => `${x.contractId}:${x.milestone}`));
  const head = await first(db, BAN_HEAD);
  const leaseManager = await first(db, BAN_LEASE);
  const out: Draft[] = [];
  let pool = 0n;

  const contracts = await db.saleContract.findMany({
    where: { projectCode: { in: codes }, status: 'SIGNED', legacy: false, signedOn: { lte: endDate } },
    include: { receipts: { where: { kind: { not: 'PENALTY' }, paidOn: { lte: endDate } }, select: { amount: true } }, handover: { select: { handedOn: true } }, unit: { select: { id: true, code: true, group: true } }, agent: { select: { commissionRate: true } } },
    orderBy: { code: 'asc' },
  });
  const offers = await db.saleLeaseOffer.findMany({ where: { unitId: { in: contracts.map((k) => k.unit.id) }, reply: 'ACCEPT' }, select: { unitId: true } });
  const tenantBuys = new Set(offers.map((o) => o.unitId));
  const bands = new Map((await db.saleSetting.findMany({ where: { projectCode: { in: codes } }, select: { projectCode: true, bands: true } })).map((x) => [x.projectCode, x.bands]));
  // Điều 17.5: the deal came from a lead an old customer referred.
  const leadOf = await db.saleBooking.findMany({ where: { id: { in: contracts.map((k) => k.bookingId).filter((x): x is string => !!x) }, leadId: { not: null } }, select: { id: true, leadId: true } });
  const fromReferral = new Set((await db.saleLead.findMany({ where: { id: { in: leadOf.map((b) => b.leadId!) }, source: 'REFERRAL' }, select: { id: true } })).map((l) => l.id));
  const referred = new Set(leadOf.filter((b) => fromReferral.has(b.leadId!)).map((b) => b.id));
  const care = await first(db, BAN_CARE);
  for (const k of contracts) {
    const r = ruleOf(k.projectCode);
    const collected = k.receipts.reduce((s, x) => s + big(x.amount), 0n);
    const reached = milestones(collected, big(k.total), !!k.handover?.handedOn && day(k.handover.handedOn)! <= end, r);
    const base = big(k.price) - big(k.discount);
    const ref = `${k.contractNo ?? k.code} · ${k.unit.code}`;
    const shares = ((k.shares as unknown as Share[]) ?? []).length ? (k.shares as unknown as Share[]) : [{ userId: k.salesUserId, percent: 100 }];
    for (const [no, ok, part] of [[1, reached.first, r.firstShare], [2, reached.second, 100 - r.firstShare]] as const) {
      if (!ok || taken.has(`${k.id}:${no}`)) continue;
      const scaled = (rate: number) => (rate * part) / 100;
      const people = (kind: string, rate: number, list: Share[]) => {
        for (const s of split(pct(base, scaled(rate)), list)) out.push({ kind, userId: s.userId, contractId: k.id, milestone: no, ref, base, rate: scaled(rate), amount: s.amount });
      };
      if (k.agentId) {
        out.push({ kind: 'AGENT_FEE', agentId: k.agentId, contractId: k.id, milestone: no, ref, base, rate: scaled(Number(k.agent!.commissionRate)), amount: pct(base, scaled(Number(k.agent!.commissionRate))) });
        people('AGENT_STAFF', r.agentStaff, shares);
      } else if (tenantBuys.has(k.unit.id) && leaseManager) {
        // Điều 18: a tenant buying its own unit; the lease manager takes the rest of the direct commission.
        const direct = pct(base, scaled(r.consultant));
        const consultants = pct(direct, r.tenantBuyShare);
        for (const s of split(consultants, shares)) out.push({ kind: 'DIRECT', userId: s.userId, contractId: k.id, milestone: no, ref, base, rate: scaled(r.consultant), amount: s.amount });
        out.push({ kind: 'DIRECT', userId: leaseManager, contractId: k.id, milestone: no, ref: `${ref} · người thuê mua`, base, rate: scaled(r.consultant), amount: direct - consultants });
      } else {
        const direct = pct(base, scaled(r.consultant));
        const referral = k.bookingId && referred.has(k.bookingId) && care ? pct(base, scaled(r.referralShare)) : 0n;
        for (const s of split(direct - referral, shares)) out.push({ kind: 'DIRECT', userId: s.userId, contractId: k.id, milestone: no, ref, base, rate: scaled(r.consultant), amount: s.amount });
        if (referral) out.push({ kind: 'REFERRAL', userId: care, contractId: k.id, milestone: no, ref: `${ref} · khách cũ giới thiệu`, base, rate: scaled(r.referralShare), amount: referral });
        if (big(k.discount) === 0n) {
          const bonus = listPriceBonus(base, bandOf(bands.get(k.projectCode), k.unit.group), direct, r.listPriceBonus);
          for (const s of split((bonus * BigInt(part)) / 100n, shares)) if (s.amount) out.push({ kind: 'LIST_PRICE', userId: s.userId, contractId: k.id, milestone: no, ref: `${ref} · bán đúng giá niêm yết`, base, rate: r.listPriceBonus, amount: s.amount });
        }
      }
      if (k.unit.group === 'D') people('HARD', r.hard, shares);
      pool += pct(base, scaled(r.support));
      if (head) out.push({ kind: 'HEAD', userId: head, contractId: k.id, milestone: no, ref, base, rate: scaled(r.head), amount: pct(base, scaled(r.head)) });
      out.push({ kind: 'EMULATION', contractId: k.id, milestone: no, ref, base, rate: scaled(r.emulation), amount: pct(base, scaled(r.emulation)) });
    }
  }
  for (const s of byPoints(pool, points)) out.push({ kind: 'SUPPORT', userId: s.userId, ref: 'Quỹ hỗ trợ bán hàng theo điểm KPI', base: pool, rate: 0, amount: s.amount });

  // Điều 18, 20.2: a new lease earns once its deposit and first period are in; an extension once signed.
  const leases = await db.saleLease.findMany({
    where: { projectCode: { in: codes } },
    include: { lines: { select: { rent: true, endedOn: true } } },
  });
  const prospects = new Map((await db.saleLeaseProspect.findMany({ where: { id: { in: leases.map((l) => l.prospectId).filter((x): x is string => !!x) } }, select: { id: true, assignedToId: true } })).map((p) => [p.id, p.assignedToId]));
  for (const l of leases) {
    const r = ruleOf(l.projectCode);
    const rent = l.lines.filter((x) => !x.endedOn).reduce((s, x) => s + big(x.rent), 0n);
    if (!l.legacy && l.moneyAt && day(l.moneyAt)! >= `${month}-01` && day(l.moneyAt)! <= end && l.toOn) {
      const months = monthsBetween(day(l.fromOn)!, day(l.toOn)!);
      const rate = months >= r.leaseLongMonths ? r.leaseLong : months >= r.leaseShortMonths ? r.leaseShort : 0;
      const closer = (l.prospectId && prospects.get(l.prospectId)) || l.createdById;
      if (rate) out.push({ kind: 'LEASE_NEW', userId: closer, leaseId: l.id, ref: `${l.code} · ${l.tenantName} · ${months} tháng`, base: rent, rate, amount: pct(rent, rate) });
    }
    for (const e of (l.extensions as unknown as { no: number; status: string; signedOn: string | null }[]).filter((x) => x.status === 'SIGNED' && x.signedOn && x.signedOn.slice(0, 7) === month)) {
      if (leaseManager) out.push({ kind: 'LEASE_RENEW', userId: leaseManager, leaseId: l.id, milestone: e.no, ref: `${l.code} · gia hạn lần ${e.no}`, base: rent, rate: r.leaseRenew, amount: pct(rent, r.leaseRenew) });
    }
  }

  // Điều 19: books handed over with a record in the month; the final payment is confirmed before any book goes out (QT-15).
  const year = month.slice(0, 4);
  const delivered = await db.saleTitle.findMany({ where: { projectCode: { in: codes }, deliveredOn: { gte: new Date(`${year}-01-01`), lte: endDate }, finalDebtAt: { not: null }, recordNo: { not: '' } }, select: { projectCode: true, deliveredOn: true } });
  const titleFund = async (kind: string, rows: typeof delivered, boost: number, what: string) => {
    for (const code of [...new Set(rows.map((b) => b.projectCode))]) {
      const r = ruleOf(code);
      const count = rows.filter((b) => b.projectCode === code).length;
      const fund = (BigInt(r.titleBonus) * BigInt(count) * BigInt(Math.round(boost * 100))) / 10_000n;
      for (const [seat, share] of [[BAN_TITLES, r.titleOfficer], [BAN_CARE, r.titleCare], [BAN_ACCOUNTANT, r.titleAccountant], [BAN_HEAD, r.titleHead]] as const) {
        const who = await first(db, seat);
        if (who && share) out.push({ kind, userId: who, ref: `${count} sổ ${what} · dự án ${code}`, base: fund, rate: share, amount: pct(fund, share) });
      }
    }
  };
  await titleFund('TITLE', delivered.filter((b) => b.deliveredOn! >= startDate), 100, 'đã trả khách');
  // Điều 19.3: once the year's target is met by the deadline the fund grows for every book of the year: the earlier months in the month it is met, each later month's own books after.
  const wide = projects[0];
  if (wide) {
    const target = rulesOf((await db.saleSetting.findUnique({ where: { projectCode: wide.projectCode }, select: { careRules: true } }))?.careRules, CARE_RULES).target;
    const reached = targetReachedOn(delivered.map((b) => day(b.deliveredOn)!), target);
    const deadline = `${year}-${String(wide.money.titleByMonth).padStart(2, '0')}-${String(wide.money.titleByDay).padStart(2, '0')}`;
    if (reached && reached <= deadline && wide.money.titleBoost) {
      const rows = reached.slice(0, 7) === month ? delivered : delivered.filter((b) => b.deliveredOn! >= startDate);
      await titleFund('TITLE_BOOST', rows, wide.money.titleBoost, `cộng ${wide.money.titleBoost} % vì đạt ${target.toLocaleString('vi-VN')} sổ`);
    }
  }

  // Điều 18: the quarter's occupancy bonus to the lease manager, on the sheet of its last month. Occupancy is read as it stands
  // when the sheet is drawn; shortcut: no month-end history of unit status is kept, so draw the sheet early in the next month.
  if (Number(month.slice(5, 7)) % 3 === 0 && leaseManager && wide?.money.occupancyBonus) {
    const qFrom = new Date(Date.UTC(Number(year), Number(month.slice(5, 7)) - 3, 1));
    const [leased, unsold, periods] = await Promise.all([
      db.saleUnit.count({ where: { projectCode: { in: codes }, status: 'LEASED' } }),
      db.saleUnit.count({ where: { projectCode: { in: codes }, status: { in: ['NOT_LAUNCHED', 'AVAILABLE', 'RESERVED', 'DEPOSITED', 'LEASED', 'BLOCKED'] } } }),
      db.saleLeasePeriod.findMany({ where: { dueOn: { gte: qFrom, lte: endDate }, lease: { projectCode: { in: codes } } }, select: { amount: true, paidAmount: true, paidOn: true, dueOn: true } }),
    ]);
    const occupancy = unsold ? (leased * 100) / unsold : 0;
    const onTime = periods.length ? (periods.filter((p) => big(p.paidAmount) >= big(p.amount) && p.paidOn && p.paidOn <= p.dueOn).length * 100) / periods.length : 0;
    if (occupancy >= wide.money.occupancyTarget && onTime >= wide.money.rentOnTime) {
      out.push({ kind: 'OCCUPANCY', userId: leaseManager, ref: `Quý ${Math.ceil(Number(month.slice(5, 7)) / 3)}/${year}: lấp đầy ${occupancy.toFixed(1)} %, thu đúng hạn ${onTime.toFixed(1)} %`, base: BigInt(wide.money.occupancyBonus), rate: 100, amount: BigInt(wide.money.occupancyBonus) });
    }
  }

  // Điều 20.3: what was paid on a contract since liquidated comes back, payee by payee, once.
  const gone = await db.saleContract.findMany({ where: { projectCode: { in: codes }, status: 'LIQUIDATED', liquidatedOn: { lte: endDate }, id: { in: [...new Set(earlier.map((x) => x.contractId!))] } }, select: { id: true, code: true, contractNo: true } });
  for (const k of gone) {
    if (earlier.some((x) => x.contractId === k.id && x.kind === 'CLAWBACK')) continue;
    const paid = new Map<string, bigint>();
    for (const x of earlier.filter((e) => e.contractId === k.id && big(e.amount) > 0n)) {
      const key = payeeOf(x);
      if (key) paid.set(key, (paid.get(key) ?? 0n) + big(x.amount));
    }
    for (const [key, amount] of paid) out.push({ kind: 'CLAWBACK', ...(key.startsWith('u:') ? { userId: key.slice(2) } : { agentId: key.slice(2) }), contractId: k.id, ref: `${k.contractNo ?? k.code} · thanh lý, thu hồi`, base: amount, rate: 0, amount: -amount });
  }
  for (const [key, amount] of Object.entries(carryIn)) out.push({ kind: 'CARRY', ...(key.startsWith('u:') ? { userId: key.slice(2) } : { agentId: key.slice(2) }), ref: 'Khoản thu hồi kỳ trước còn trừ', base: 0n, rate: 0, amount: -BigInt(amount) });

  const { zeroing, carry } = settle(out);
  return { lines: [...out, ...zeroing], carry };
}

/**
 * Điều 20.6: the year's selling cost (every commission and fund line of the Ban's sheets, agent fees included, and marketing
 * spend) against `costCap` % of the contract value signed in the year.
 */
export async function sellingCost(db: PrismaClient, year: string, extra = 0n) {
  const projects = await banProjects(db);
  const codes = projects.map((p) => p.projectCode);
  const r = projects[0]?.money ?? MONEY_RULES;
  const from = new Date(`${year}-01-01`);
  const to = new Date(`${Number(year) + 1}-01-01`);
  const [signed, lines, spend, campaigns] = await Promise.all([
    db.saleContract.findMany({ where: { projectCode: { in: codes }, signedOn: { gte: from, lt: to }, status: { in: ['SIGNED', 'LIQUIDATING'] }, legacy: false }, select: { price: true, discount: true } }),
    db.saleBanCommissionLine.aggregate({ where: { sheet: { month: { startsWith: year } }, amount: { gt: 0 }, kind: { not: 'CARRY_NEXT' } }, _sum: { amount: true } }),
    db.saleChannelSpend.aggregate({ where: { projectCode: { in: codes }, weekOf: { gte: from, lt: to } }, _sum: { amount: true } }),
    db.saleCampaign.aggregate({ where: { projectCode: { in: codes }, fromOn: { gte: from, lt: to } }, _sum: { spent: true } }),
  ]);
  const revenue = signed.reduce((s, k) => s + big(k.price) - big(k.discount), 0n);
  const cost = big(lines._sum.amount) + big(spend._sum.amount) + big(campaigns._sum.spent) + extra;
  const cap = pct(revenue, r.costCap);
  const used = cap > 0n ? Number((cost * 10_000n) / cap) / 100 : cost > 0n ? 100 : 0;
  return { revenue: revenue.toString(), cost: cost.toString(), cap: cap.toString(), used, warn: used >= r.costWarn, costCap: r.costCap, costWarn: r.costWarn };
}
