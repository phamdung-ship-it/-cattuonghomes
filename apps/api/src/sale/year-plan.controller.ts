import { Controller, Get, Inject, Query } from '@nestjs/common';
import { Need } from '../access/need';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { scheduleRows } from './receipts.controller';
import { khoiScope } from './khoi-scope';

/**
 * Their «Kế hoạch dòng thu năm» as worked out from today's data: per month of the year, the contract debt still to
 * collect (late parts in the current month), the new-sale lines of the month plans, and the rent periods not yet paid.
 */
@Controller('sale/year-plan')
export class SaleYearPlanController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Need('sale.view')
  async get(@Query('year') y: string | undefined, @Query('project') project: string | undefined) {
    const today = vnDay(new Date());
    // A Khối screen: its projects and the app's contracts; the debt-workbook history is summed apart.
    const scope = await khoiScope(this.prisma, project || undefined);
    const year = /^\d{4}$/.test(y ?? '') ? y! : today.slice(0, 4);
    const months = Array.from({ length: 12 }, (_, i) => ({ month: `${year}-${String(i + 1).padStart(2, '0')}`, debt: 0, newSale: 0, lease: 0 }));
    const at = (on: string) => months.find((m) => m.month === (on < today ? today : on).slice(0, 7));
    for (const r of await scheduleRows(this.prisma, today, scope)) {
      const m = r.owed > 0n ? at(r.dueOn) : undefined;
      if (m) m.debt += Number(r.owed);
    }
    let ledgerDebt = 0;
    if (scope.legacy === false) for (const r of await scheduleRows(this.prisma, today, { ...scope, legacy: true })) if (r.owed > 0n && at(r.dueOn)) ledgerDebt += Number(r.owed);
    const plans = await this.prisma.saleCollectPlan.findMany({ where: { month: { startsWith: year }, status: { notIn: ['RETURNED', 'SUPERSEDED'] } }, orderBy: { version: 'desc' }, include: { lines: { where: { contractId: null, projectCode: scope.projectCode } } } });
    const seen = new Set<string>();
    for (const p of plans) {
      if (seen.has(`${p.month}|${p.projectCode}`)) continue;
      seen.add(`${p.month}|${p.projectCode}`);
      const m = months.find((x) => x.month === p.month);
      if (m) m.newSale += p.lines.reduce((t, l) => t + Number(l.expected), 0);
    }
    const periods = await this.prisma.saleLeasePeriod.findMany({ where: { dueOn: { lte: new Date(`${year}-12-31`) }, lease: { projectCode: scope.projectCode } }, select: { dueOn: true, amount: true, paidAmount: true } });
    for (const x of periods) {
      const m = x.amount.gt(x.paidAmount) ? at(day(x.dueOn)!) : undefined;
      if (m) m.lease += Number(x.amount.minus(x.paidAmount));
    }
    const sum = (k: 'debt' | 'newSale' | 'lease') => months.reduce((t, m) => t + m[k], 0);
    return { year, today, months, totals: { debt: sum('debt'), newSale: sum('newSale'), lease: sum('lease'), ledgerDebt } };
  }
}
