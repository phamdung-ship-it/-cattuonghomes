import { BadRequestException } from '@nestjs/common';
import { moneyOf, remaining } from '../contracts/money';
import { periodRange } from '../contracts/ratings.controller';
import type { FinanceReportKind, PrismaClient } from '../generated/prisma/client';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { forecastOf, usageOf } from './budgets';
import { cashPlan } from './cash';
import { dueRows } from './loans.controller';
import { addMonths, ADVANCE_DEDUCT_DAYS, fiscalQuarterOf, fiscalYearOf, quarterAmounts } from './rules';

const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');
const SETTLED = ['APPROVED', 'EXPORTED', 'PAID_PART', 'PAID'] as const;
/** QT-TC-04: the month's report by the 5th, the quarter's by the 15th of the month after. */
export const REPORT_DAY = { MONTH: 5, QUARTER: 15 } as const;

/** First and last day of «2026-11» or of fiscal «2026-Q3». */
export function reportRange(kind: FinanceReportKind, period: string): [string, string] {
  if (kind === 'QUARTER') return periodRange(period);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new BadRequestException('Kỳ báo cáo tháng dạng 2026-11.');
  return [`${period}-01`, addDays(`${addMonths(period, 1)}-01`, -1)];
}

/** The day a period's report falls due. */
export const reportDue = (kind: FinanceReportKind, period: string) => `${addMonths(reportRange(kind, period)[1].slice(0, 7), 1)}-${String(REPORT_DAY[kind]).padStart(2, '0')}`;

/** The period that has just ended on `today`: last month, or the last fiscal quarter. */
export function lastPeriod(kind: FinanceReportKind, today: string): string {
  const prev = addMonths(today.slice(0, 7), -1);
  if (kind === 'MONTH') return prev;
  return `${fiscalYearOf(prev)}-Q${fiscalQuarterOf(prev)}`;
}

/**
 * BC-M-03 (and BC-Q-02 on a quarter): the seven parts of the management finance report, worked out from the books as
 * they stand. Frozen into the report when FIN-01 approves it, so a later fix does not rewrite a sent report.
 */
export async function financeFigures(db: PrismaClient, kind: FinanceReportKind, period: string) {
  const [from, to] = reportRange(kind, period);
  const months: string[] = [];
  for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = addMonths(m, 1)) months.push(m);
  const end = new Date(`${to}T23:59:59Z`);
  const range = { gte: new Date(from), lte: new Date(to) };
  const [departments, opLines, actuals, projects, projectLines, payments, payable, advances, contracts, balances, loanRows, interestLines, interestTerms, guarantees, debts] = await Promise.all([
    db.department.findMany({ select: { code: true, name: true } }),
    db.budgetLine.findMany({ where: { scope: 'OPERATING', approvedAt: { not: null }, fiscalYear: { in: [...new Set(months.map(fiscalYearOf))] } } }),
    db.ledgerActual.groupBy({ by: ['departmentCode'], where: { month: { in: months }, departmentCode: { not: null } }, _sum: { amount: true } }),
    db.project.findMany({ where: { active: true }, select: { code: true, name: true, displayName: true }, orderBy: { code: 'asc' } }),
    db.budgetLine.findMany({ where: { scope: 'PROJECT', approvedAt: { not: null } } }),
    db.spendPayment.findMany({ where: { paidOn: range }, select: { amount: true, request: { select: { kind: true, projectCode: true } } } }),
    db.spendRequest.findMany({ where: { status: { in: ['APPROVED', 'EXPORTED', 'PAID_PART'] } }, select: { amount: true, paidAmount: true, dueOn: true } }),
    db.spendRequest.findMany({ where: { kind: 'ADVANCE', status: { in: [...SETTLED] }, settleBy: { lt: end }, settlements: { none: { status: { in: [...SETTLED] } } } }, select: { code: true, purpose: true, payee: true, amount: true, settleBy: true } }),
    db.contract.findMany({ where: { status: { in: ['ACTIVE', 'SUSPENDED'] }, number: { not: null } }, select: { number: true, status: true, value: true, appendixValue: true, settledValue: true, paid: true, contractor: true } }),
    db.cashBalance.findMany({ where: { on: { lte: end } }, orderBy: { on: 'desc' } }),
    dueRows(db, to),
    db.loanTransaction.aggregate({ where: { kind: 'REPAY', on: range }, _sum: { interest: true } }),
    db.termInstallment.aggregate({ where: { paidOn: range }, _sum: { paidInterest: true } }),
    db.guarantee.findMany({ where: { status: 'ACTIVE', expiresOn: { gte: new Date(from) } }, select: { amount: true, expiresOn: true } }),
    db.ledgerDebt.findMany({ where: { asOf: { lte: end } }, orderBy: { asOf: 'desc' }, select: { contractNumber: true, amount: true, confirmedAt: true } }),
  ]);

  // 2. Operating cost by department: the period's share of each approved line against what MISA booked.
  const share = (l: (typeof opLines)[number]) => months.reduce((s, m) => (fiscalYearOf(m) === l.fiscalYear ? s + quarterAmounts(big(l.amount), l.quarters.map(Number))[fiscalQuarterOf(m) - 1]! / 3n : s), 0n);
  const actualBy = new Map(actuals.map((a) => [a.departmentCode, big(a._sum.amount)]));
  const operating = departments.map((d) => {
    const budget = opLines.filter((l) => l.departmentCode === d.code).reduce((s, l) => s + share(l), 0n);
    const actual = actualBy.get(d.code) ?? 0n;
    return { department: d.name, budget: budget.toString(), actual: actual.toString(), variance: (budget - actual).toString() };
  }).filter((r) => r.budget !== '0' || r.actual !== '0');

  // 3. Project cost by project: budget, committed and the forecast at completion (EAC).
  const usage = await usageOf(db, projectLines);
  const forecast = await forecastOf(db, projectLines, usage);
  const projectRows = projects.map((p) => {
    const lines = projectLines.filter((l) => l.projectCode === p.code);
    const sum = (f: (id: string) => bigint) => lines.reduce((s, l) => s + f(l.id), 0n);
    return {
      project: `${p.code} · ${p.displayName ?? p.name}`, budget: lines.reduce((s, l) => s + big(l.amount), 0n).toString(),
      committed: sum((id) => usage.get(id)!.committed).toString(), spent: sum((id) => usage.get(id)!.spent).toString(), forecast: sum((id) => forecast.get(id) ?? 0n).toString(),
      paid: payments.filter((x) => x.request.projectCode === p.code).reduce((s, x) => s + big(x.amount), 0n).toString(),
    };
  }).filter((r) => r.budget !== '0' || r.paid !== '0');

  // 4. Debts: what the contract book still owes, what MISA says, requests approved and unpaid, advances overdue.
  const owed = contracts.reduce((s, c) => s + (remaining(moneyOf(c)) ?? 0n), 0n);
  const seenDebt = new Set<string>();
  const latestDebts = debts.filter((d) => !seenDebt.has(d.contractNumber) && seenDebt.add(d.contractNumber));
  const misaOwed = latestDebts.reduce((s, d) => s + big(d.amount), 0n);
  const dueOut = payable.filter((p) => day(p.dueOn)! <= to);
  const late = advances.map((a) => ({ code: a.code, purpose: a.purpose, person: a.payee, amount: a.amount.toFixed(0), settleBy: day(a.settleBy)!, days: Math.round((end.getTime() - a.settleBy!.getTime()) / 86_400_000) }));

  // 5. Cash: the newest balance of each account at the period end, money out in the period, the twelve months ahead.
  const seen = new Set<string>();
  const closing = balances.filter((b) => !seen.has(b.account) && seen.add(b.account)).reduce((s, b) => s + big(b.amount), 0n);
  const plan = await cashPlan(db, addMonths(to.slice(0, 7), 1));

  // 6. Capital: loans still owed at the period end, interest paid in it, guarantees in force.
  const open = loanRows.filter((r) => r.state !== 'settled');
  return {
    kind, period, from, to,
    summary: {
      cash: balances.length ? closing.toString() : null, paidOut: payments.reduce((s, p) => s + big(p.amount), 0n).toString(),
      operatingBudget: operating.reduce((s, r) => s + BigInt(r.budget), 0n).toString(), operatingActual: operating.reduce((s, r) => s + BigInt(r.actual), 0n).toString(),
      projectForecastOver: projectRows.filter((r) => BigInt(r.forecast) > BigInt(r.budget)).length,
      owed: owed.toString(), advancesLate: late.length, shortfall: plan.shortfall,
    },
    operating, projects: projectRows,
    debts: { owed: owed.toString(), misa: misaOwed.toString(), unconfirmed: latestDebts.filter((d) => !d.confirmedAt).length, dueOut: dueOut.reduce((s, p) => s + big(p.amount) - big(p.paidAmount), 0n).toString(), dueCount: dueOut.length, advancesLate: late, deduct: late.filter((a) => a.days >= ADVANCE_DEDUCT_DAYS).length },
    cash: { closing: balances.length ? closing.toString() : null, paidOut: payments.reduce((s, p) => s + big(p.amount), 0n).toString(), rows: plan.rows.map((r) => ({ month: r.month, inflow: r.inflow, outflow: r.outflow, closing: r.closing, floor: r.floor, short: r.short })), shortfall: plan.shortfall },
    capital: {
      loans: open.reduce((s, r) => s + BigInt(r.principal), 0n).toString(), loanCount: open.length, overdue: open.filter((r) => r.state === 'overdue').length,
      interestPaid: (big(interestLines._sum.interest) + big(interestTerms._sum.paidInterest)).toString(),
      guarantees: guarantees.reduce((s, g) => s + big(g.amount), 0n).toString(), guaranteeCount: guarantees.length,
    },
  };
}

export type FinanceFigures = Awaited<ReturnType<typeof financeFigures>>;
