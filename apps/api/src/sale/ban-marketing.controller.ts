import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { body, lines, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { randomBytes } from 'node:crypto';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsObject, IsOptional, IsString, Length, Matches, Max, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import type { AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError, paged, pageArgs, type ListQuery, textWhere } from '../common/list';
import type { Prisma, SaleLeadSource } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { BAN_SALES, GROUPS, isBan } from './ban';
import { banRules, costlyChannels, mondayOf, type WeekCost } from './ban-rules';
import { big } from './common';
import { namesOf } from './leads';
import { SOURCES } from './leads.controller';

export const PLAN_RULE = 'SALE_MKT_PLAN_BAN';
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

class PlanLineDto {
  @IsIn(GROUPS) group!: string;
  @IsIn(SOURCES) channel!: SaleLeadSource;
  @IsInt() @Min(0) @Max(100_000_000_000) budget!: number;
  @IsInt() @Min(0) @Max(100_000) goalLeads!: number;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) note?: string;
}
class PlanDto {
  @IsString() @Length(1, 20) projectCode!: string;
  @Matches(MONTH, { message: 'Chọn tháng.' }) month!: string;
  @IsArray() @ArrayMinSize(1, { message: 'Kế hoạch cần ít nhất một dòng.' }) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => PlanLineDto) lines!: PlanLineDto[];
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}
class SpendDto {
  @IsString() @Length(1, 20) projectCode!: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) weekOf!: string;
  @IsIn(SOURCES) source!: SaleLeadSource;
  @IsInt() @Min(0) @Max(100_000_000_000) amount!: number;
}
class PortfolioDto {
  @IsObject() portfolio!: Record<string, string[]>;
}

/**
 * Step 7, every Monday: per channel and whole week, leads, qualified leads, visits, deposits, what was spent and the cost per
 * qualified lead; channels over the threshold for the weeks set are listed for stopping.
 */
export async function channelReport(prisma: PrismaService, project: string, weeksWanted: number, today = vnDay(new Date())) {
  const { crm } = await banRules(prisma, project);
  const n = Math.min(26, Math.max(crm.cplWeeks, weeksWanted));
  const thisWeek = mondayOf(today);
  const weeks = Array.from({ length: n }, (_, i) => addDays(thisWeek, -7 * (n - i)));
  const from = new Date(`${weeks[0]}T00:00:00+07:00`);
  const to = new Date(`${thisWeek}T00:00:00+07:00`);
  const [leads, spend] = await Promise.all([
    prisma.saleLead.findMany({ where: { projectCode: project, createdAt: { gte: from, lt: to } }, select: { source: true, createdAt: true, status: true, screenedAt: true, lostReason: true, assignedToId: true, interactions: { where: { kind: 'VISIT' }, select: { id: true }, take: 1 } } }),
    prisma.saleChannelSpend.findMany({ where: { projectCode: project, weekOf: { gte: new Date(weeks[0]!), lt: new Date(thisWeek) } } }),
  ]);
  const weekOf = (d: Date) => mondayOf(vnDay(d));
  const qualified = (l: (typeof leads)[number]) => (l.screenedAt ? !l.lostReason.startsWith('Không đạt chuẩn') : !!l.assignedToId);
  const sources = [...new Set<SaleLeadSource>([...leads.map((l) => l.source), ...spend.map((s) => s.source)])];
  const cells = sources.flatMap((source) => weeks.map((week) => {
    const ls = leads.filter((l) => l.source === source && weekOf(l.createdAt) === week);
    const cost = spend.filter((s) => s.source === source && s.weekOf.toISOString().slice(0, 10) === week).reduce((s, x) => s + big(x.amount), 0n);
    const q = ls.filter(qualified).length;
    return { source, week, leads: ls.length, qualified: q, visits: ls.filter((l) => l.interactions.length).length, deals: ls.filter((l) => l.status === 'CONVERTED').length, spend: cost.toString(), cpl: q ? (cost / BigInt(q)).toString() : null };
  }));
  const costly = costlyChannels(cells.map((c): WeekCost => ({ week: c.week, source: c.source, spend: BigInt(c.spend), qualified: c.qualified })), weeks, crm.cplWeeks, crm.cplFactor);
  return { weeks, cells, costly, rule: { weeks: crm.cplWeeks, factor: crm.cplFactor } };
}

const planLink = (id: string) => `/marketing-ban?id=${id}`;
/** The day the plan for `month` is due: `day` of the month before. */
const dueOn = (month: string, day: number) => `${addDays(`${month}-01`, -1).slice(0, 8)}${String(day).padStart(2, '0')}`;

/** QT-03 for Ban projects: the monthly plan by product group, channel spend and the Monday report, the web-form key and the consultants' product lists. */
@Controller('sale/ban')
export class SaleBanMarketingController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {
    approvals.onApproved(PLAN_RULE, async (r) => {
      await this.prisma.saleMarketingPlan.updateMany({ where: { approvalRequestId: r.id, status: 'IN_APPROVAL' }, data: { status: 'APPROVED' } });
    });
  }

  @Get('plans')
  @Need('sale.view')
  async plans(@Query() q: ListQuery) {
    await this.release();
    const where: Prisma.SaleMarketingPlanWhereInput = { ...textWhere(q.q, ['projectCode', 'month', 'note']), ...(q.project && { projectCode: q.project }), ...(q.status && { status: { in: q.status.split(',') } }) };
    const page = await paged(this.prisma.saleMarketingPlan.findMany({ where, ...pageArgs(q, ['month', 'projectCode'], 'month:desc', 'projectCode') }), this.prisma.saleMarketingPlan.count({ where }));
    return {
      ...page,
      items: page.items.map((p) => {
        const ls = p.lines as unknown as PlanLineDto[];
        return { ...p, budget: ls.reduce((s, l) => s + l.budget, 0), goalLeads: ls.reduce((s, l) => s + l.goalLeads, 0) };
      }),
    };
  }

  @Post('plans')
  @Need('sale.marketing')
  async createPlan(@Body(body(PlanDto)) dto: PlanDto, @Req() req: AuthedRequest) {
    await this.banProject(dto.projectCode);
    return this.prisma.saleMarketingPlan.create({ data: { projectCode: dto.projectCode, month: dto.month, lines: dto.lines as unknown as Prisma.InputJsonValue, note: dto.note ?? '', createdById: req.auth.sub } })
      .catch((e) => friendlyWriteError(e, { unique: `Dự án đã có kế hoạch tháng ${dto.month}.` }));
  }

  @Patch('plans/:id')
  @Need('sale.marketing')
  async updatePlan(@Param('id', ParseUUIDPipe) id: string, @Body(body(PlanDto)) dto: PlanDto) {
    const p = await this.plan(id);
    if (p.status !== 'DRAFT') throw new ConflictException('Kế hoạch đã trình duyệt, không sửa được.');
    return this.prisma.saleMarketingPlan.update({ where: { id }, data: { month: dto.month, lines: dto.lines as unknown as Prisma.InputJsonValue, note: dto.note ?? '' } }).catch((e) => friendlyWriteError(e, { unique: `Dự án đã có kế hoạch tháng ${dto.month}.` }));
  }

  @Delete('plans/:id')
  @Need('sale.marketing')
  async removePlan(@Param('id', ParseUUIDPipe) id: string) {
    const p = await this.plan(id);
    if (p.status !== 'DRAFT') throw new ConflictException('Kế hoạch đã trình duyệt nên không xoá được.');
    await this.prisma.saleMarketingPlan.delete({ where: { id } });
    return { ok: true };
  }

  /** Step 2: the Giám đốc Ban approves; a plan sent after the due day goes anyway, marked late. */
  @Post('plans/:id/submit')
  @HttpCode(200)
  @Need('sale.marketing')
  async submitPlan(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const p = await this.plan(id);
    if (p.status !== 'DRAFT') throw new ConflictException('Kế hoạch đã trình duyệt.');
    const { crm } = await banRules(this.prisma, p.projectCode);
    const late = vnDay(new Date()) >= dueOn(p.month, crm.planDueDay);
    const ls = p.lines as unknown as PlanLineDto[];
    const budget = ls.reduce((s, l) => s + l.budget, 0);
    const request = await this.approvals.submit({
      ruleCode: PLAN_RULE, docRef: `SALE_MKT_PLAN/${p.projectCode}/${p.month}`, link: planLink(id), amount: budget, projectCode: p.projectCode, createdById: req.auth.sub,
      title: `Kế hoạch marketing tháng ${p.month.slice(5)}/${p.month.slice(0, 4)} dự án ${p.projectCode} · ${ls.reduce((s, l) => s + l.goalLeads, 0)} khách đạt chuẩn mục tiêu${late ? ' · nộp sau hạn' : ''}`.slice(0, 300),
    });
    return this.prisma.saleMarketingPlan.update({ where: { id }, data: { status: 'IN_APPROVAL', approvalRequestId: request.id, submittedAt: new Date(), late } });
  }

  /**
   * Step 7, every Monday: per channel and week, leads, qualified leads, visits, deposits, what was spent and the cost per
   * qualified lead; channels over the threshold for the weeks set are listed for stopping.
   */
  @Get('channels')
  @Need('sale.view')
  async channels(@Query('project') project: string, @Query('weeks') weeksParam?: string) {
    await this.banProject(project);
    return channelReport(this.prisma, project, Number(weeksParam) || 8);
  }

  @Put('channels/spend')
  @Need('sale.marketing')
  async spend(@Body(body(SpendDto)) dto: SpendDto) {
    await this.banProject(dto.projectCode);
    if (mondayOf(dto.weekOf) !== dto.weekOf) throw new BadRequestException('Chọn ngày thứ Hai đầu tuần.');
    const weekOf = new Date(dto.weekOf);
    await this.prisma.saleChannelSpend.upsert({ where: { projectCode_weekOf_source: { projectCode: dto.projectCode, weekOf, source: dto.source } }, create: { projectCode: dto.projectCode, weekOf, source: dto.source, amount: dto.amount }, update: { amount: dto.amount } });
    return { ok: true };
  }

  /** Step 4: the key a web form sends; a new one stops the old forms at once. */
  @Get('intake/:project')
  @Need('sale.marketing', 'sale.ban')
  async intakeKey(@Param('project') project: string) {
    await this.banProject(project);
    return { key: (await this.prisma.saleSetting.findUnique({ where: { projectCode: project }, select: { intakeKey: true } }))?.intakeKey ?? null, path: '/api/sale/intake' };
  }

  @Post('intake/:project')
  @HttpCode(200)
  @Need('sale.marketing', 'sale.ban')
  async newIntakeKey(@Param('project') project: string) {
    await this.banProject(project);
    await this.prisma.saleSetting.update({ where: { projectCode: project }, data: { intakeKey: randomBytes(24).toString('hex') } });
    return this.intakeKey(project);
  }

  /** Step 6: the product groups each consultant answers for. */
  @Get('portfolio/:project')
  @Need('sale.view')
  async portfolio(@Param('project') project: string) {
    await this.banProject(project);
    const holders = await this.notifications.holdersOf(BAN_SALES);
    const names = await namesOf(this.prisma, holders);
    const p = ((await this.prisma.saleSetting.findUnique({ where: { projectCode: project }, select: { portfolio: true } }))?.portfolio ?? {}) as Record<string, string[]>;
    return holders.map((userId) => ({ userId, name: names.get(userId) ?? '', groups: p[userId] ?? [] })).sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  }

  @Put('portfolio/:project')
  @Need('sale.ban')
  async savePortfolio(@Param('project') project: string, @Body(body(PortfolioDto)) dto: PortfolioDto) {
    await this.banProject(project);
    const clean: Record<string, string[]> = {};
    for (const [userId, groups] of Object.entries(dto.portfolio)) {
      if (!Array.isArray(groups) || groups.some((g) => !(GROUPS as readonly string[]).includes(g))) throw new BadRequestException('Nhóm hàng không hợp lệ.');
      if (groups.length) clean[userId] = [...new Set(groups)].sort();
    }
    await this.prisma.saleSetting.update({ where: { projectCode: project }, data: { portfolio: clean } });
    return this.portfolio(project);
  }

  private async banProject(project: string) {
    if (!project || !(await isBan(this.prisma, project))) throw new BadRequestException('Chọn dự án do Ban Dự án Kinh doanh phụ trách.');
  }

  private async plan(id: string) {
    const p = await this.prisma.saleMarketingPlan.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('Không tìm thấy kế hoạch.');
    return p;
  }

  private async release() {
    const held = await this.prisma.saleMarketingPlan.findMany({ where: { status: 'IN_APPROVAL' }, select: { approvalRequestId: true } });
    for (const [id] of await lapsed(this.prisma, held.map((h) => h.approvalRequestId))) {
      await this.prisma.saleMarketingPlan.updateMany({ where: { approvalRequestId: id, status: 'IN_APPROVAL' }, data: { status: 'DRAFT', approvalRequestId: null } });
    }
  }
}

