import { Body, Controller, Get, Inject, NotFoundException, Param, Patch, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body } from '@home/server-kit';
import { IsNumberString, IsOptional, Matches } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { usageOf } from './budgets';
import { allocate, irr, yearly } from './cost-of-sales';
import { COUNTED_PLAN } from './cash';
import { projectInterest } from './loans.controller';
import { addMonths } from './rules';

/** MD06: interest has its own cost group, «Lãi vay». */
const INTEREST_GROUP = 'LV';
const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');

class ProjectDto {
  @IsOptional() @Matches(/^-?\d{1,3}(\.\d{1,2})?$/, { message: 'IRR thẩm định ghi dạng số phần trăm/năm, ví dụ 14.5.' }) appraisalIrr?: string | null;
}

class WorkDto {
  @IsOptional() @Matches(/^\d{1,12}(\.\d{1,2})?$/, { message: 'Diện tích bán ghi dạng số m².' }) saleableArea?: string | null;
  @IsOptional() @IsNumberString({ no_symbols: true }) plannedRevenue?: string | null;
}

/** FI-06 «Bảng giá vốn; IRR thực tế»: actual cost by work and cost group, spread to saleable works, against revenue and the appraisal. */
@Controller('finance/cost-of-sales')
export class CostOfSalesController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get(':project')
  @Need('fin.view', 'fin.budget')
  async sheet(@Param('project') code: string, @Req() req: AuthedRequest) {
    const project = await this.prisma.project.findUnique({ where: { code }, include: { works: { where: { active: true }, orderBy: { code: 'asc' } } } });
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    const [groups, actuals, payments, interest, lines, receipts] = await Promise.all([
      this.prisma.costGroup.findMany({ orderBy: { sortOrder: 'asc' } }),
      this.prisma.ledgerActual.findMany({ where: { projectCode: code } }),
      // Requests already sent to MISA come back in its actuals; only those not yet sent are added here, so nothing counts twice.
      this.prisma.spendPayment.findMany({ where: { request: { projectCode: code, exportedAt: null } }, include: { request: { select: { budgetLine: { select: { costGroupCode: true } } } } } }),
      projectInterest(this.prisma, code),
      this.prisma.budgetLine.findMany({ where: { scope: 'PROJECT', projectCode: code } }),
      this.prisma.cashPlanLine.findMany({ where: { projectCode: code, direction: 'IN', ...COUNTED_PLAN } }),
    ]);
    const usage = await usageOf(this.prisma, lines);

    const works = new Set(project.works.map((w) => w.code));
    const direct = new Map<string, Map<string, bigint>>();
    let loose = 0n;
    const group = new Map<string, { budget: bigint; committed: bigint; misa: bigint; paid: bigint; interest: bigint }>();
    const g = (k: string | null) => {
      const key = k ?? '';
      if (!group.has(key)) group.set(key, { budget: 0n, committed: 0n, misa: 0n, paid: 0n, interest: 0n });
      return group.get(key)!;
    };
    const cash = new Map<string, { inflow: bigint; outflow: bigint }>();
    const flow = (month: string, k: 'inflow' | 'outflow', v: bigint) => {
      const c = cash.get(month) ?? { inflow: 0n, outflow: 0n };
      c[k] += v;
      cash.set(month, c);
    };

    for (const a of actuals) {
      const v = big(a.amount);
      g(a.costGroupCode).misa += v;
      flow(a.month, 'outflow', v);
      if (a.workCode && works.has(a.workCode)) {
        const m = direct.get(a.workCode) ?? new Map<string, bigint>();
        m.set(a.costGroupCode ?? '', (m.get(a.costGroupCode ?? '') ?? 0n) + v);
        direct.set(a.workCode, m);
      } else loose += v;
    }
    for (const p of payments) {
      const v = big(p.amount);
      g(p.request.budgetLine?.costGroupCode ?? null).paid += v;
      flow(day(p.paidOn)!.slice(0, 7), 'outflow', v);
      loose += v;
    }
    for (const i of interest) {
      g(INTEREST_GROUP).interest += i.amount;
      flow(i.month, 'outflow', i.amount);
      loose += i.amount;
    }
    for (const l of lines) {
      const row = g(l.costGroupCode);
      row.budget += big(l.amount);
      row.committed += usage.get(l.id)!.committed;
    }
    // shortcut: receipts are the cash plan's typed IN lines until Bán hàng records real sales; switch to sales receipts then.
    for (const r of receipts) flow(r.month, 'inflow', big(r.amount));

    const { rows, unallocated } = allocate(project.works.map((w) => ({
      code: w.code, name: w.name, area: w.saleableArea === null ? null : Number(w.saleableArea), revenue: w.plannedRevenue === null ? null : big(w.plannedRevenue),
      direct: [...(direct.get(w.code)?.values() ?? [])].reduce((s, v) => s + v, 0n),
    })), loose);

    // The IRR needs one flow per month, empty months included, or the spacing of the cash is lost.
    const months = [...cash.keys()].sort();
    const series: string[] = [];
    for (let m = months[0]; m && m <= months.at(-1)!; m = addMonths(m, 1)) series.push(m);
    const flows = series.map((m) => ({ month: m, inflow: cash.get(m)?.inflow ?? 0n, outflow: cash.get(m)?.outflow ?? 0n }));
    const monthly = irr(flows.map((f) => Number(f.inflow - f.outflow)));

    const names = new Map(groups.map((x) => [x.code, x.name]));
    const order = (k: string) => (names.has(k) ? groups.findIndex((x) => x.code === k) : groups.length);
    const totalCost = rows.reduce((s, r) => s + r.total, 0n) + unallocated;
    const revenue = rows.reduce((s, r) => s + (r.revenue ?? 0n), 0n);
    return {
      project: { code: project.code, name: project.displayName ?? project.name, appraisalIrr: project.appraisalIrr?.toString() ?? null },
      works: rows.map((r) => ({
        code: r.code, name: r.name, area: r.area, revenue: r.revenue?.toString() ?? null, direct: r.direct.toString(), shared: r.shared.toString(), total: r.total.toString(),
        perM2: r.perM2 === null ? null : Math.round(r.perM2), margin: r.margin?.toString() ?? null, marginRate: r.margin !== null && r.revenue ? Number((r.margin * 10_000n) / r.revenue) / 100 : null,
        byGroup: Object.fromEntries([...(direct.get(r.code) ?? new Map<string, bigint>())].map(([k, v]) => [k, v.toString()])),
      })),
      groups: [...group].sort(([a], [b]) => order(a) - order(b)).map(([k, v]) => ({
        code: k, name: names.get(k) ?? 'Chưa gắn nhóm', budget: v.budget.toString(), committed: v.committed.toString(), misa: v.misa.toString(), paid: v.paid.toString(), interest: v.interest.toString(),
        actual: (v.misa + v.paid + v.interest).toString(),
      })),
      totals: { cost: totalCost.toString(), unallocated: unallocated.toString(), revenue: revenue.toString(), margin: (revenue - totalCost).toString(), area: rows.reduce((s, r) => s + (r.area ?? 0), 0) },
      cash: flows.map((f) => ({ month: f.month, inflow: f.inflow.toString(), outflow: f.outflow.toString(), net: (f.inflow - f.outflow).toString() })),
      irr: monthly === null ? null : Math.round(yearly(monthly) * 10_000) / 100,
      canEdit: can(req.auth, 'fin.budget'),
    };
  }

  @Patch(':project')
  @Need('fin.budget')
  async editProject(@Param('project') code: string, @Body(body(ProjectDto)) dto: ProjectDto) {
    if (!(await this.prisma.project.findUnique({ where: { code } }))) throw new NotFoundException('Không tìm thấy dự án.');
    const saved = await this.prisma.project.update({ where: { code }, data: { appraisalIrr: dto.appraisalIrr === undefined ? undefined : dto.appraisalIrr || null } });
    return { code: saved.code, appraisalIrr: saved.appraisalIrr?.toString() ?? null };
  }

  @Patch('works/:code')
  @Need('fin.budget')
  async editWork(@Param('code') code: string, @Body(body(WorkDto)) dto: WorkDto) {
    if (!(await this.prisma.work.findUnique({ where: { code } }))) throw new NotFoundException('Không tìm thấy công trình.');
    const saved = await this.prisma.work.update({ where: { code }, data: { saleableArea: dto.saleableArea === undefined ? undefined : dto.saleableArea || null, plannedRevenue: dto.plannedRevenue === undefined ? undefined : dto.plannedRevenue || null } });
    return { code: saved.code, saleableArea: saved.saleableArea?.toString() ?? null, plannedRevenue: saved.plannedRevenue?.toString() ?? null };
  }
}
