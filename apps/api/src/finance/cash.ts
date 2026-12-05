import { moneyOf, remaining } from '../contracts/money';
import type { PrismaClient } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { monthStart } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { dueRows } from './loans.controller';
import { addMonths, fiscalQuarterOf, fiscalYearOf, quarterAmounts, rollCash, SHORTFALL_DAYS, spread } from './rules';

/** Lines that move the cash plan: typed on Rolling Cash, or monthly-plan lines once approved and not replaced by an adjustment. */
export const COUNTED_PLAN = { annualPlanId: null, supersededAt: null, OR: [{ planned: false }, { approvedAt: { not: null } }] };

export const HORIZON_MONTHS = 12;
const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');

export interface CashRow {
  month: string;
  opening: string; closing: string;
  inflow: string; outflow: string;
  /** Outflow by where it comes from. */
  requests: string; contracts: string; operating: string; loans: string; other: string;
  floor: string; short: boolean;
}

/**
 * FI-03 / Điều 8: twelve months from `from`. Out: approved and pending requests by their due month (late ones
 * in the first month), what is left on each signed contract spread to its end, the operating budget by
 * quarter, and the lines typed in. In: what buyers still owe on signed sale contracts by due month (late ones in the
 * first month), and the lines typed in. Opening: the
 * newest balance of each account. Loans: every receipt and term period still owed, on its due day. A month is short when it closes under the floor of Điều 8: one month of
 * running costs plus what falls due within 30 days.
 */
/** FI-03 «kịch bản»: receipts later or smaller, spending larger than planned. */
export interface Scenario { inDelay: number; inCut: number; outRise: number }
export const NO_SCENARIO: Scenario = { inDelay: 0, inCut: 0, outRise: 0 };
const scale = (v: bigint, percent: number) => (v * BigInt(Math.round(percent * 100))) / 10000n;

export async function cashPlan(db: PrismaClient, from = vnDay(new Date()).slice(0, 7), project?: string, scenario: Scenario = NO_SCENARIO) {
  const months = Array.from({ length: HORIZON_MONTHS }, (_, i) => addMonths(from, i));
  const last = months.at(-1)!;
  const inside = (m: string) => (m < from ? from : m);
  const add = (map: Map<string, bigint>, m: string, v: bigint) => { if (m <= last) map.set(inside(m), (map.get(inside(m)) ?? 0n) + v); };
  const scope = project ? { projectCode: project } : {};

  const [balances, lines, spends, contracts, operating, projects, repayments, installments] = await Promise.all([
    db.cashBalance.findMany({ orderBy: { on: 'desc' } }),
    db.cashPlanLine.findMany({ where: { month: { gte: from, lte: last }, ...COUNTED_PLAN, ...scope } }),
    db.spendRequest.findMany({ where: { status: { in: ['IN_APPROVAL', 'APPROVED', 'EXPORTED', 'PAID_PART'] }, ...scope } }),
    db.contract.findMany({ where: { status: { in: ['ACTIVE', 'SUSPENDED'] }, number: { not: null }, ...scope } }),
    project ? Promise.resolve([]) : db.budgetLine.findMany({ where: { scope: 'OPERATING', approvedAt: { not: null }, fiscalYear: { in: [...new Set(months.map(fiscalYearOf))] } } }),
    db.project.findMany({ select: { code: true, t1On: true, lots: { select: { code: true, endMonth: true } } } }),
    // Loans are the Khối's, not a project's: a project's plan leaves them out.
    project ? Promise.resolve([]) : dueRows(db, vnDay(new Date())),
    db.saleInstallment.findMany({ where: { contract: { status: 'SIGNED', ...scope } }, select: { amount: true, paidAmount: true, dueOn: true } }),
  ]);

  const seen = new Set<string>();
  const opening = balances.filter((b) => !seen.has(b.account) && seen.add(b.account)).reduce((s, b) => s + big(b.amount), 0n);
  const inflow = new Map<string, bigint>(), requests = new Map<string, bigint>(), byContract = new Map<string, bigint>(), contractOut = new Map<string, bigint>(), loanOut = new Map<string, bigint>(), opOut = new Map<string, bigint>(), other = new Map<string, bigint>();
  for (const l of lines) {
    const amount = big(l.approvedAmount ?? l.amount);
    if (l.direction === 'IN') add(inflow, addMonths(l.month, scenario.inDelay), scale(amount, 100 - scenario.inCut));
    else add(other, l.month, amount);
  }
  // SL-05 → FI-03: the schedule of every signed sale contract.
  for (const i of installments) {
    const left = big(i.amount) - big(i.paidAmount);
    if (left > 0n) add(inflow, addMonths(day(i.dueOn)!.slice(0, 7), scenario.inDelay), scale(left, 100 - scenario.inCut));
  }
  for (const s of spends) {
    const left = big(s.amount) - big(s.paidAmount);
    add(requests, day(s.dueOn)!.slice(0, 7), left);
    if (s.contractId) byContract.set(s.contractId, (byContract.get(s.contractId) ?? 0n) + left);
  }
  for (const c of contracts) {
    const owed = (remaining(moneyOf(c)) ?? 0n) - (byContract.get(c.id) ?? 0n);
    if (owed <= 0n) continue;
    const p = projects.find((x) => x.code === c.projectCode);
    const lotEnd = p?.t1On && c.lotCode ? p.lots.find((l) => l.code === c.lotCode)?.endMonth : undefined;
    const end = day(c.endsOn)?.slice(0, 7) ?? (lotEnd !== undefined ? monthStart(day(p!.t1On)!, lotEnd).slice(0, 7) : last);
    for (const [m, v] of spread(owed, from, end > last ? last : end)) add(contractOut, m, v);
  }
  for (const r of repayments) if (r.state !== 'settled') add(loanOut, r.dueOn.slice(0, 7), BigInt(r.principal) + BigInt(r.interest));
  for (const l of operating) {
    const q = quarterAmounts(big(l.amount), l.quarters.map(Number));
    for (const m of months) if (fiscalYearOf(m) === l.fiscalYear) add(opOut, m, q[fiscalQuarterOf(m) - 1]! / 3n);
  }
  if (scenario.outRise) for (const map of [requests, contractOut, opOut, other]) for (const [m, v] of map) map.set(m, scale(v, 100 + scenario.outRise));
  const rows = rollCash(opening, months.map((m) => ({
    month: m, inflow: inflow.get(m) ?? 0n,
    outflow: (requests.get(m) ?? 0n) + (contractOut.get(m) ?? 0n) + (opOut.get(m) ?? 0n) + (loanOut.get(m) ?? 0n) + (other.get(m) ?? 0n),
  })));
  const out: CashRow[] = rows.map((r, i) => {
    const next = months[i + 1];
    const floor = (opOut.get(r.month) ?? 0n) + (next ? (requests.get(next) ?? 0n) + (contractOut.get(next) ?? 0n) + (loanOut.get(next) ?? 0n) : 0n);
    return {
      month: r.month, opening: r.opening.toString(), closing: r.closing.toString(), inflow: r.inflow.toString(), outflow: r.outflow.toString(),
      requests: (requests.get(r.month) ?? 0n).toString(), contracts: (contractOut.get(r.month) ?? 0n).toString(), operating: (opOut.get(r.month) ?? 0n).toString(), loans: (loanOut.get(r.month) ?? 0n).toString(), other: (other.get(r.month) ?? 0n).toString(),
      // Without any balance the opening is unknown, not zero: no shortfall can be claimed.
      floor: floor.toString(), short: balances.length > 0 && r.closing < floor,
    };
  });
  // Điều 8: a shortfall inside 60 days must be reported now, so the first two months carry the alarm.
  const alarmMonths = Math.ceil(SHORTFALL_DAYS / 30);
  const firstShort = out.find((r) => r.short) ?? null;
  return {
    from, opening: opening.toString(), balances: balances.length, rows: out, scenario,
    // QT-TC-05: the 90-day forecast is what the accuracy target is measured on.
    forecast90: { inflow: out.slice(0, 3).reduce((s, r) => s + BigInt(r.inflow), 0n).toString(), outflow: out.slice(0, 3).reduce((s, r) => s + BigInt(r.outflow), 0n).toString(), closing: out[2]?.closing ?? out.at(-1)!.closing },
    shortfall: firstShort ? { month: firstShort.month, closing: firstShort.closing, floor: firstShort.floor, urgent: out.indexOf(firstShort) < alarmMonths } : null,
  };
}
