import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsInt, IsObject, IsOptional, IsString, Length, Max, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { paged, pageArgs, type ListQuery, textWhere } from '../common/list';
import type { Prisma, SaleBanReport } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { REPORT_ROWS, weekFigures, type Figure, type PlanMonths, type ReportKey } from './ban-report';
import { mondayOf } from './ban-rules';
import { holdersOf, nextCode, vnToday } from './common';
import { namesOf } from './leads';

export const PLAN_RULE = 'SALE_PLAN_BAN';
const CEO_SEAT = 'HOME-BOD-01';
export const reportLink = (id: string) => `/bao-cao-ban?id=${id}`;

class MonthPlanDto {
  @IsInt() @Min(1) @Max(12) month!: number;
  @IsObject() values!: Record<string, number>;
}
class PlanDto {
  @IsArray() @ArrayMaxSize(12) @ValidateNested({ each: true }) @Type(() => MonthPlanDto) months!: MonthPlanDto[];
  @IsOptional() @Transform(lines) @IsString() @Length(0, 3000) note?: string;
}
class RiskDto {
  @Transform(lines) @IsString() @Length(2, 500) risk!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 500) impact?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 500) action?: string;
}
class ProposalDto {
  @Transform(lines) @IsString() @Length(2, 500) text!: string;
  @IsDateString({ strict: true }) dueOn!: string;
}
class WeeklyDto {
  @IsOptional() @IsArray() @ArrayMaxSize(3) @ValidateNested({ each: true }) @Type(() => RiskDto) risks?: RiskDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(3) @ValidateNested({ each: true }) @Type(() => ProposalDto) proposals?: ProposalDto[];
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) focus?: string;
  /** QT-19 (b): figures not yet reconciled go out on time, marked provisional. */
  @IsOptional() @IsBoolean() provisional?: boolean;
}
class FlashDto {
  @Transform(lines) @IsString() @Length(5, 2000) event!: string;
  @Transform(lines) @IsString() @Length(2, 2000) impact!: string;
  @Transform(lines) @IsString() @Length(2, 2000) done!: string;
  @Transform(lines) @IsString() @Length(2, 2000) proposal!: string;
}
class LockDto {
  @IsOptional() @IsDateString({ strict: true }) weekOf?: string;
}

/** QT-19 step «hằng tuần»: locks the week's figures (Kế toán Ban, or the clock at 16:00 Friday). */
export async function lockWeek(db: PrismaService, monday: string, userId: string | null) {
  const have = await db.saleBanReport.findUnique({ where: { kind_weekOf: { kind: 'WEEKLY', weekOf: new Date(monday) } } });
  if (have) return have;
  const figures = await weekFigures(db, monday);
  return db.saleBanReport.create({ data: { code: await nextCode(db.saleBanReport, 'BCT'), kind: 'WEEKLY', weekOf: new Date(monday), lockedAt: new Date(), figures: figures as unknown as Prisma.InputJsonValue, createdById: userId } });
}

/** QT-18 step 1–2 and QT-19: the Ban's year plan, the weekly BM-23 with locked figures, and the same-day report. */
@Controller('sale')
@UseGuards(AccessTokenGuard)
export class SaleBanReportController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {
    approvals.onApproved(PLAN_RULE, async (r) => {
      await this.prisma.saleBanPlan.updateMany({ where: { approvalRequestId: r.id, status: 'IN_APPROVAL' }, data: { status: 'APPROVED', approvedAt: new Date() } });
    });
  }

  @Get('ban-plan/:year')
  @Need('sale.view')
  async plan(@Param('year', ParseIntPipe) year: number, @Req() req: AuthedRequest) {
    const p = await this.prisma.saleBanPlan.findUnique({ where: { year } });
    if (p?.status === 'IN_APPROVAL' && p.approvalRequestId && (await lapsed(this.prisma, [p.approvalRequestId])).has(p.approvalRequestId)) await this.prisma.saleBanPlan.update({ where: { year }, data: { status: 'DRAFT', approvalRequestId: null } });
    const now = await this.prisma.saleBanPlan.findUnique({ where: { year } });
    return { year, months: (now?.months ?? []) as unknown as PlanMonths, note: now?.note ?? '', status: now?.status ?? 'DRAFT', approvedAt: now?.approvedAt ?? null, rows: REPORT_ROWS, canEdit: can(req.auth, 'sale.ban') && now?.status !== 'IN_APPROVAL' };
  }

  /** The plan is updated each quarter; a change of an approved plan goes back to the CEO. */
  @Put('ban-plan/:year')
  @Need('sale.ban')
  async savePlan(@Param('year', ParseIntPipe) year: number, @Body(body(PlanDto)) dto: PlanDto, @Req() req: AuthedRequest) {
    if (year < 2020 || year > 2100) throw new BadRequestException('Năm không hợp lệ.');
    const cur = await this.prisma.saleBanPlan.findUnique({ where: { year } });
    if (cur?.status === 'IN_APPROVAL') throw new ConflictException('Kế hoạch đang chờ Tổng giám đốc duyệt.');
    const keys = new Set<string>(REPORT_ROWS.map((r) => r.key));
    const months = dto.months.map((m) => {
      for (const [k, v] of Object.entries(m.values)) if (!keys.has(k) || typeof v !== 'number' || v < 0) throw new BadRequestException(`Chỉ tiêu «${k}» không hợp lệ.`);
      return { month: m.month, values: m.values };
    });
    const data = { months: months as unknown as Prisma.InputJsonValue, note: dto.note ?? '', status: 'DRAFT', approvedAt: null, updatedById: req.auth.sub };
    await this.prisma.saleBanPlan.upsert({ where: { year }, create: { year, ...data }, update: data });
    return this.plan(year, req);
  }

  @Post('ban-plan/:year/submit')
  @HttpCode(200)
  @Need('sale.ban')
  async submitPlan(@Param('year', ParseIntPipe) year: number, @Req() req: AuthedRequest) {
    const p = await this.prisma.saleBanPlan.findUnique({ where: { year } });
    if (!p || p.status !== 'DRAFT' || !(p.months as unknown[]).length) throw new ConflictException('Lập kế hoạch các tháng trước khi trình.');
    const request = await this.approvals.submit({ ruleCode: PLAN_RULE, docRef: `SALE_PLAN_BAN/${year}/${Date.now()}`, title: `Kế hoạch năm ${year} của Ban Dự án Kinh doanh`, link: `/bao-cao-ban?tab=plan&year=${year}`, amount: 0, createdById: req.auth.sub });
    await this.prisma.saleBanPlan.update({ where: { year }, data: { status: 'IN_APPROVAL', approvalRequestId: request.id } });
    return this.plan(year, req);
  }

  @Get('ban-reports')
  @Need('sale.view')
  async list(@Query() q: ListQuery) {
    const kind = q.kind === 'FLASH' ? 'FLASH' : q.kind === 'WEEKLY' ? 'WEEKLY' : undefined;
    const where: Prisma.SaleBanReportWhereInput = { ...(kind && { kind }), ...textWhere(q.q, ['code', 'focus', 'event', 'proposal']) };
    const page = await paged(this.prisma.saleBanReport.findMany({ where, ...pageArgs(q, ['createdAt', 'weekOf'], 'createdAt:desc') }), this.prisma.saleBanReport.count({ where }));
    const names = await namesOf(this.prisma, page.items.map((r) => r.sentById));
    return { ...page, items: page.items.map((r) => ({ id: r.id, code: r.code, kind: r.kind, weekOf: day(r.weekOf), lockedAt: r.lockedAt, status: r.status, sentAt: r.sentAt, sentBy: r.sentById ? names.get(r.sentById) ?? '' : '', provisional: r.provisional, event: r.event, createdAt: r.createdAt })) };
  }

  /** A week's report: the locked figures, and what the data says now beside them, so later changes show as differences. */
  @Get('ban-reports/:id')
  @Need('sale.view')
  async one(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const r = await this.find(id);
    const locked = r.figures as unknown as Record<ReportKey, Figure>;
    const live = r.kind === 'WEEKLY' && r.weekOf ? await weekFigures(this.prisma, day(r.weekOf)!) : null;
    const rows = REPORT_ROWS.map((row) => {
      const f = locked[row.key];
      const now = live?.[row.key];
      return { ...row, ...f, diff: now && f ? { week: now.week - f.week, month: now.month - f.month, year: now.year - f.year } : null };
    });
    const names = await namesOf(this.prisma, [r.sentById]);
    return { ...this.view(r), rows, sentBy: r.sentById ? names.get(r.sentById) ?? '' : '', can: { edit: can(req.auth, 'sale.ban') && r.status === 'DRAFT', send: can(req.auth, 'sale.ban') && r.status === 'DRAFT' } };
  }

  /** Kế toán Ban locks the week by hand (the clock locks it at 16:00 Friday anyway). */
  @Post('ban-reports/lock')
  @HttpCode(200)
  @Need('sale.confirm')
  async lock(@Body(body(LockDto)) dto: LockDto, @Req() req: AuthedRequest) {
    const monday = mondayOf(dto.weekOf ?? vnToday());
    if (monday > vnToday()) throw new BadRequestException('Tuần này chưa bắt đầu.');
    return this.view(await lockWeek(this.prisma, monday, req.auth.sub));
  }

  @Patch('ban-reports/:id')
  @Need('sale.ban')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(WeeklyDto)) dto: WeeklyDto) {
    const r = await this.find(id);
    if (r.status !== 'DRAFT') throw new ConflictException('Báo cáo đã gửi không sửa được.');
    return this.view(await this.prisma.saleBanReport.update({
      where: { id },
      data: { ...(dto.risks && { risks: dto.risks as unknown as Prisma.InputJsonValue }), ...(dto.proposals && { proposals: dto.proposals as unknown as Prisma.InputJsonValue }), ...(dto.focus !== undefined && { focus: dto.focus }), ...(dto.provisional !== undefined && { provisional: dto.provisional }) },
    }));
  }

  /** An unsent week may be dropped and locked again; a sent report is a record and stays. */
  @Delete('ban-reports/:id')
  @Need('sale.confirm')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const r = await this.find(id);
    if (r.status !== 'DRAFT') throw new ConflictException('Báo cáo đã gửi Tổng giám đốc là hồ sơ lưu, không xoá được.');
    await this.prisma.saleBanReport.delete({ where: { id } });
    return { ok: true };
  }

  /** Every proposal names the decision wanted and by when (QT-19 control point); the CEO hears. */
  @Post('ban-reports/:id/send')
  @HttpCode(200)
  @Need('sale.ban')
  async send(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const r = await this.find(id);
    if (r.status !== 'DRAFT') throw new ConflictException('Báo cáo đã gửi.');
    const proposals = r.proposals as unknown as { text: string; dueOn: string }[];
    if (proposals.some((p) => !p.dueOn)) throw new BadRequestException('Mỗi kiến nghị cần hạn Tổng giám đốc quyết định.');
    const saved = await this.prisma.saleBanReport.update({ where: { id }, data: { status: 'SENT', sentAt: new Date(), sentById: req.auth.sub } });
    await this.notifications.notify(await holdersOf(this.prisma, CEO_SEAT), { title: `Báo cáo tuần ${day(r.weekOf)!.split('-').reverse().join('/')} của Ban Dự án Kinh doanh${r.provisional ? ' (số tạm tính)' : ''}`, body: proposals.length ? `${proposals.length} kiến nghị cần quyết định` : undefined, link: reportLink(id) });
    return this.view(saved);
  }

  /** QT-19 «đột xuất»: written and sent the same day, figures marked provisional. */
  @Post('ban-reports/flash')
  @Need('sale.ban')
  async flash(@Body(body(FlashDto)) dto: FlashDto, @Req() req: AuthedRequest) {
    const r = await this.prisma.saleBanReport.create({
      data: { code: await nextCode(this.prisma.saleBanReport, 'BCN'), kind: 'FLASH', ...dto, provisional: true, status: 'SENT', sentAt: new Date(), sentById: req.auth.sub, createdById: req.auth.sub },
    });
    await this.notifications.notify(await holdersOf(this.prisma, CEO_SEAT), { title: 'Báo cáo nhanh của Ban Dự án Kinh doanh (số tạm tính)', body: dto.event.slice(0, 200), link: reportLink(r.id) });
    return this.view(r);
  }

  private view(r: SaleBanReport) {
    return { ...r, weekOf: day(r.weekOf) };
  }

  private async find(id: string) {
    const r = await this.prisma.saleBanReport.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Không tìm thấy báo cáo.');
    return r;
  }
}

