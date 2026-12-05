import type { PrismaClient } from '../generated/prisma/client';
import { addDays, daysBetween } from '../schedule/plan';
import { big, maintOf } from './common';
import { scheduleRows } from './receipts.controller';
import { contractIn, khoiScope } from './khoi-scope';

/** Phụ lục F §4 thresholds for the sales indicators. */
export const SALES_LIGHTS = { planYellow: 90, planRed: 75, stockMonthsRed: 12, cancelYellow: 10, ratingYellow: 4 } as const;

const ratio = (a: bigint, b: bigint) => (b > 0n ? Number((a * 1000n) / b) / 10 : null);

/**
 * The sales figures of BC-D-02, BC-W-03, BC-M-02 and BC-W-01 for the days `from`–`to` (inclusive), one project or all.
 * Receipts «kế hoạch» are what fell due in the period; «thực tế» what came in. `khoi`: the Khối's sales screens, whose
 * «all» is the Khối's projects and whose contracts are those drawn up in the app (the debt-workbook history apart).
 */
export async function salesFigures(db: PrismaClient, from: string, to: string, today: string, project?: string, khoi = false) {
  const scope = khoi ? await khoiScope(db, project) : null;
  const inUnit = scope ? { unit: { projectCode: scope.projectCode } } : project ? { unit: { projectCode: project } } : {};
  const inProject = scope ? { projectCode: scope.projectCode } : project ? { projectCode: project } : {};
  const inContract = scope ? contractIn(scope) : inProject;
  const range = { gte: new Date(from), lte: new Date(to) };
  const stamp = { gte: new Date(`${from}T00:00:00+07:00`), lt: new Date(`${addDays(to, 1)}T00:00:00+07:00`) };
  const [leads, holds, deposits, cancelled, signed, receipts, units, works, campaigns, tickets, openTickets, rows, lastSold, agents] = await Promise.all([
    db.saleLead.findMany({ where: { createdAt: stamp, ...inProject }, select: { source: true, status: true } }),
    db.saleBooking.count({ where: { createdAt: stamp, ...inUnit } }),
    db.saleBooking.findMany({ where: { depositOn: range, ...inUnit }, select: { netPrice: true } }),
    db.saleBooking.count({ where: { cancelledAt: stamp, depositOn: { not: null }, ...inUnit } }),
    db.saleContract.findMany({ where: { signedOn: range, status: { in: ['SIGNED', 'LIQUIDATING', 'LIQUIDATED'] }, ...inContract }, select: { total: true, terms: true, agentId: true } }),
    db.saleReceipt.findMany({ where: { paidOn: range, ...(project && { OR: [{ contract: { projectCode: project } }, { bookingId: { not: null } }] }) }, select: { amount: true, kind: true, bookingId: true, contractId: true } }),
    db.saleUnit.groupBy({ by: ['status'], where: inProject, _count: true, _sum: { listPrice: true } }),
    db.work.aggregate({ where: { ...inProject, active: true }, _sum: { plannedRevenue: true } }),
    db.saleCampaign.findMany({ where: { fromOn: { lte: new Date(to) }, toOn: { gte: new Date(from) }, ...inProject }, select: { channel: true, spent: true, _count: { select: { leads: true } } } }),
    db.saleTicket.findMany({ where: { OR: [{ createdAt: stamp }, { closedAt: stamp }], ...(project && { contract: { projectCode: project } }) }, select: { kind: true, status: true, rating: true, createdAt: true, closedAt: true } }),
    db.saleTicket.findMany({ where: { status: { not: 'CLOSED' }, kind: 'COMPLAINT', createdAt: { lt: new Date(Date.parse(`${today}T00:00:00+07:00`) - 7 * 86_400_000) }, ...(project && { contract: { projectCode: project } }) }, select: { id: true } }),
    scheduleRows(db, today, scope ?? { projectCode: project }),
    db.saleContract.count({ where: { signedOn: { gte: new Date(addDays(today, -90)), lte: new Date(today) }, status: { in: ['SIGNED', 'LIQUIDATING'] }, ...inContract } }),
    db.saleAgent.findMany({ select: { id: true, name: true } }),
  ]);
  const depositBookings = project ? new Set((await db.saleBooking.findMany({ where: { id: { in: receipts.map((r) => r.bookingId).filter((x): x is string => !!x) }, unit: { projectCode: project } }, select: { id: true } })).map((b) => b.id)) : null;
  const counted = receipts.filter((r) => !project || r.contractId || (r.bookingId && depositBookings!.has(r.bookingId)));
  const received = counted.reduce((s, r) => s + big(r.amount), 0n);
  const due = rows.filter((r) => r.dueOn >= from && r.dueOn <= to).reduce((s, r) => s + r.amount, 0n);
  const dueToDate = rows.filter((r) => r.dueOn <= today).reduce((s, r) => s + r.amount, 0n);
  const paidToDate = rows.filter((r) => r.dueOn <= today).reduce((s, r) => s + r.paidAmount, 0n);
  const late = rows.filter((r) => r.late > 0);
  const bands = Object.fromEntries(['1-10', '11-30', '31-90', '>90'].map((b) => {
    const list = late.filter((r) => r.band === b);
    return [b, { amount: list.reduce((s, r) => s + r.owed, 0n).toString(), customers: new Set(list.map((r) => r.contract.customer.id)).size }];
  }));
  const signedValue = signed.reduce((s, c) => s + big(c.total) + maintOf(c.terms), 0n);
  const status = (s: string) => units.find((u) => u.status === s);
  const available = status('AVAILABLE');
  const perMonth = lastSold / 3;
  const bySource = new Map<string, { leads: number; qualified: number; converted: number }>();
  for (const l of leads) {
    const x = bySource.get(l.source) ?? { leads: 0, qualified: 0, converted: 0 };
    x.leads++;
    if (l.status === 'QUALIFIED' || l.status === 'CONVERTED') x.qualified++;
    if (l.status === 'CONVERTED') x.converted++;
    bySource.set(l.source, x);
  }
  const byChannel = new Map<string, { spent: bigint; leads: number }>();
  for (const c of campaigns) {
    const x = byChannel.get(c.channel) ?? { spent: 0n, leads: 0 };
    x.spent += big(c.spent);
    x.leads += c._count.leads;
    byChannel.set(c.channel, x);
  }
  const spent = campaigns.reduce((s, c) => s + big(c.spent), 0n);
  const qualified = leads.filter((l) => l.status === 'QUALIFIED' || l.status === 'CONVERTED').length;
  const rated = tickets.filter((t) => t.rating !== null && t.closedAt);
  const topAgents = [...signed.reduce((m, c) => (c.agentId ? m.set(c.agentId, (m.get(c.agentId) ?? 0) + 1) : m), new Map<string, number>())]
    .sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, n]) => ({ name: agents.find((a) => a.id === id)?.name ?? '', contracts: n }));
  const plannedRevenue = BigInt(works._sum.plannedRevenue?.toFixed(0) ?? '0');
  const signedAll = (await db.saleContract.findMany({ where: { status: { in: ['SIGNED', 'LIQUIDATING'] }, ...inContract }, select: { total: true, terms: true } })).reduce((s, c) => s + big(c.total) + maintOf(c.terms), 0n);
  return {
    from, to,
    leads: { total: leads.length, qualified, bySource: [...bySource].map(([source, v]) => ({ source, ...v })) },
    deals: { holds, deposits: deposits.length, cancelledDeposits: cancelled, contracts: signed.length, contractValue: signedValue.toString(), cancelRate: deposits.length ? Math.round((cancelled * 1000) / deposits.length) / 10 : null },
    receipts: { planned: due.toString(), actual: received.toString(), rate: ratio(received, due), onTimeRate: ratio(paidToDate, dueToDate) },
    debt: { owed: rows.reduce((s, r) => s + r.owed, 0n).toString(), overdue: late.reduce((s, r) => s + r.owed, 0n).toString(), customers: new Set(late.map((r) => r.contract.customer.id)).size, bands },
    stock: {
      available: available?._count ?? 0, availableValue: (available?._sum.listPrice ?? 0).toString(), notLaunched: status('NOT_LAUNCHED')?._count ?? 0,
      reserved: (status('RESERVED')?._count ?? 0) + (status('DEPOSITED')?._count ?? 0), sold: ['CONTRACTED', 'HANDED_OVER', 'TITLED'].reduce((s, k) => s + (status(k)?._count ?? 0), 0),
      perMonth: Math.round(perMonth * 10) / 10, months: perMonth > 0 ? Math.round(((available?._count ?? 0) / perMonth) * 10) / 10 : null,
    },
    plan: { revenue: plannedRevenue.toString(), signed: signedAll.toString(), rate: ratio(signedAll, plannedRevenue) },
    marketing: { spent: spent.toString(), perLead: leads.length ? (spent / BigInt(leads.length)).toString() : null, perQualified: qualified ? (spent / BigInt(qualified)).toString() : null, conversion: leads.length ? Math.round((signed.length * 1000) / leads.length) / 10 : null, byChannel: [...byChannel].map(([channel, v]) => ({ channel, spent: v.spent.toString(), leads: v.leads, perLead: v.leads ? (v.spent / BigInt(v.leads)).toString() : null })) },
    care: { opened: tickets.filter((t) => t.createdAt >= stamp.gte).length, closed: tickets.filter((t) => t.closedAt && t.closedAt >= stamp.gte && t.closedAt < stamp.lt).length, complaintsOver7: openTickets.length, rating: rated.length ? Math.round((rated.reduce((s, t) => s + t.rating!, 0) / rated.length) * 10) / 10 : null },
    agents: topAgents,
    nextDue: rows.filter((r) => r.owed > 0n && r.dueOn > to && daysBetween(to, r.dueOn) <= 31).reduce((s, r) => s + r.owed, 0n).toString(),
  };
}

export type SalesFigures = Awaited<ReturnType<typeof salesFigures>>;

/** One light for the sales tile of BC-W-01: debts past 30 days or collection far behind are red. */
export function salesLight(f: SalesFigures): 'green' | 'yellow' | 'red' | null {
  const over30 = BigInt(f.debt.bands['31-90']!.amount) + BigInt(f.debt.bands['>90']!.amount);
  const rate = f.receipts.onTimeRate;
  if (rate === null && over30 === 0n) return null;
  if (over30 > 0n || (rate !== null && rate < SALES_LIGHTS.planRed)) return 'red';
  if (rate !== null && rate < SALES_LIGHTS.planYellow) return 'yellow';
  return 'green';
}
