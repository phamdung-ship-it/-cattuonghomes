import { BadRequestException, Controller, Get, Inject, Query } from '@nestjs/common';
import { Need } from '../access/need';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays, daysBetween } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { dueRows } from './loans.controller';
import { PAYABLE } from './spends.controller';

const DEFAULT_DAYS = 30;
const MAX_DAYS = 92;
const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');

export interface DailyItem { on: string; row: string; source: 'request' | 'approval' | 'loan'; code: string; group: string; label: string; amount: string; carried: string | null }

/** FIN-15B «Kế hoạch chi theo ngày»: what must go out each day, by project, with loan repayments on their own line. */
@Controller('finance/daily')
export class DailyController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Need('fin.view', 'fin.pay', 'fin.cash')
  async plan(@Query('from') from: string | undefined, @Query('to') to: string | undefined, @Query('project') project: string | undefined) {
    const today = vnDay(new Date());
    const start = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : today;
    const end = to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : addDays(start, DEFAULT_DAYS);
    const span = daysBetween(start, end);
    if (span < 0 || span > MAX_DAYS) throw new BadRequestException(`Chọn khoảng từ 1 đến ${MAX_DAYS} ngày.`);
    const days = Array.from({ length: span + 1 }, (_, i) => addDays(start, i));
    // Anything due before the window and still unpaid is due now: it lands on the first day.
    const place = (d: string) => (d < start ? { on: start, carried: d } : { on: d, carried: null });

    const spends = await this.prisma.spendRequest.findMany({ where: { status: { in: [...PAYABLE, 'IN_APPROVAL'] }, dueOn: { lte: new Date(end) }, ...(project && { projectCode: project }) } });
    const items: DailyItem[] = spends.flatMap((s) => {
      const left = big(s.amount) - big(s.paidAmount);
      if (left <= 0n) return [];
      return [{ ...place(day(s.dueOn)!), row: s.projectCode ?? '', source: s.status === 'IN_APPROVAL' ? 'approval' as const : 'request' as const, code: s.code, group: s.kind, label: `${s.payee} · ${s.purpose}`, amount: left.toString() }];
    });
    if (!project) {
      for (const r of await dueRows(this.prisma, today)) {
        if (r.state === 'settled' || r.dueOn > end) continue;
        const amount = BigInt(r.principal) + BigInt(r.interest);
        if (amount > 0n) items.push({ ...place(r.dueOn), row: 'LOAN', source: 'loan', code: r.contract, group: r.type, label: `${r.bank} · ${r.receipt}`, amount: amount.toString() });
      }
    }
    const keys = [...new Set(items.map((i) => i.row))].sort((a, b) => (a === 'LOAN' ? 1 : b === 'LOAN' ? -1 : a.localeCompare(b)));
    const rows = keys.map((k) => {
      const mine = items.filter((i) => i.row === k);
      const cells = Object.fromEntries(days.map((d) => [d, mine.filter((i) => i.on === d).reduce((s, i) => s + BigInt(i.amount), 0n).toString()]));
      return { key: k, cells, total: mine.reduce((s, i) => s + BigInt(i.amount), 0n).toString() };
    });
    const totals = Object.fromEntries(days.map((d) => [d, items.filter((i) => i.on === d).reduce((s, i) => s + BigInt(i.amount), 0n).toString()]));
    return { from: start, to: end, days, rows, totals, total: items.reduce((s, i) => s + BigInt(i.amount), 0n).toString(), items: items.sort((a, b) => a.on.localeCompare(b.on)) };
  }
}
