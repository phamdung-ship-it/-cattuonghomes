import { Controller, Get, Inject } from '@nestjs/common';
import { Need } from '../access/need';
import { vnDay } from '../positions/positions';
import { addDays } from '../schedule/plan';
import { GUARANTEE_NOTICE_DAYS } from './guarantees.controller';
import { dueRows } from './loans.controller';
import { PrismaService } from '../prisma.service';
import { usageOf } from './budgets';
import { cashPlan } from './cash';
import { fiscalYearOf } from './rules';
import { PAYABLE } from './spends.controller';

const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');

/** The landing figures of «Tài chính dự án»: budget taken, requests waiting, what is due, advances late, cash ahead. */
@Controller('finance/overview')
export class FinanceOverviewController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Need('fin.view', 'fin.pay', 'fin.budget')
  async get() {
    const today = vnDay(new Date());
    const [projectLines, opLines, waiting, payable, advances, cash, debts, repayments, guarantees] = await Promise.all([
      this.prisma.budgetLine.findMany({ where: { scope: 'PROJECT', approvedAt: { not: null } } }),
      this.prisma.budgetLine.findMany({ where: { scope: 'OPERATING', fiscalYear: fiscalYearOf(today), approvedAt: { not: null } } }),
      this.prisma.spendRequest.findMany({ where: { status: 'IN_APPROVAL' }, select: { amount: true } }),
      this.prisma.spendRequest.findMany({ where: { status: { in: PAYABLE } }, select: { amount: true, paidAmount: true, dueOn: true } }),
      this.prisma.spendRequest.findMany({ where: { kind: 'ADVANCE', status: { in: ['APPROVED', 'EXPORTED', 'PAID_PART', 'PAID'] }, settleBy: { lt: new Date(today) } }, select: { id: true } }),
      cashPlan(this.prisma),
      this.prisma.ledgerDebt.count({ where: { confirmedAt: null } }),
      dueRows(this.prisma, today),
      this.prisma.guarantee.count({ where: { status: 'ACTIVE', expiresOn: { lte: new Date(addDays(today, GUARANTEE_NOTICE_DAYS)) } } }),
    ]);
    const soon = repayments.filter((r) => r.state === 'overdue' || r.state === 'd7' || r.state === 'd30');
    const sum = async (lines: typeof projectLines) => {
      const u = await usageOf(this.prisma, lines);
      return { amount: lines.reduce((s, l) => s + big(l.amount), 0n).toString(), committed: [...u.values()].reduce((s, x) => s + x.committed, 0n).toString(), spent: [...u.values()].reduce((s, x) => s + x.spent, 0n).toString(), warn: [...u.values()].filter((x) => x.state !== 'ok').length };
    };
    const [settlements, project, operating] = await Promise.all([
      this.prisma.spendRequest.findMany({ where: { advanceId: { in: advances.map((a) => a.id) }, kind: 'SETTLEMENT', status: { in: ['APPROVED', 'EXPORTED', 'PAID_PART', 'PAID'] } }, select: { advanceId: true } }),
      sum(projectLines),
      sum(opLines),
    ]);
    const settled = new Set(settlements.map((s) => s.advanceId));
    return {
      today,
      project,
      operating,
      waiting: { count: waiting.length, amount: waiting.reduce((s, w) => s + big(w.amount), 0n).toString() },
      payable: { count: payable.length, amount: payable.reduce((s, p) => s + big(p.amount) - big(p.paidAmount), 0n).toString(), late: payable.filter((p) => p.dueOn.toISOString().slice(0, 10) < today).length },
      advancesLate: advances.filter((a) => !settled.has(a.id)).length,
      cash: { opening: cash.opening, shortfall: cash.shortfall, balances: cash.balances, rows: cash.rows },
      debtsToCheck: debts,
      loans: { count: soon.length, amount: soon.reduce((s, r) => s + BigInt(r.principal) + BigInt(r.interest), 0n).toString(), overdue: soon.filter((r) => r.state === 'overdue').length },
      guaranteesExpiring: guarantees,
    };
  }
}
