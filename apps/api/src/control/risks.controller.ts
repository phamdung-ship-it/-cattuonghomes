import { Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError, listParam, paged, pageArgs, type ListQuery } from '../common/list';
import type { Prisma, Risk, RiskStatus } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { BOD_SEAT, CATEGORIES, departmentsOf, flagHigh, isHigh, levelOfScore, reportDue, scoreOf, seatTitles } from './common';

const STATUSES: RiskStatus[] = ['OPEN', 'CLOSED'];

class RiskDto {
  @Transform(trim) @IsString() @Length(2, 500) title!: string;
  @IsOptional() @IsString() @Length(1, 20) projectCode?: string | null;
  @IsIn(CATEGORIES) category!: (typeof CATEGORIES)[number];
  @IsOptional() @IsString() @Length(1, 20) department?: string | null;
  @IsOptional() @IsString() @Length(1, 30) ownerPosition?: string | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) impact?: string;
  @IsInt() @Min(1) @Max(5) likelihood!: number;
  @IsInt() @Min(1) @Max(5) severity!: number;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) measure?: string;
  @IsOptional() @IsDateString({ strict: true }) dueOn?: string | null;
  @IsOptional() @IsIn(STATUSES) status?: RiskStatus;
}

class ReviewDto {
  @IsInt() @Min(1) @Max(5) likelihood!: number;
  @IsInt() @Min(1) @Max(5) severity!: number;
}

/**
 * IC-01 / QT-KS-02: the Khối risk register. Department heads enter and score their own risks; IC-01 sees the whole
 * register with the project risks, reviews each one independently and ranks it. A risk of 16 points or more goes
 * to BOD-01 at once and stays flagged until the group has been told.
 */
@Controller('control/risks')
@Need('ic.view', 'ic.risks')
export class ControlRisksController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  @Get()
  async list(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const base = await this.visible(req);
    const text = q.q?.trim();
    const status = listParam(q.status, STATUSES);
    const category = listParam(q.category, CATEGORIES);
    const scope = listParam(q.scope, ['KHOI', 'PROJECT'] as const);
    const where: Prisma.RiskWhereInput = {
      AND: [
        base,
        text ? { OR: [{ title: { contains: text, mode: 'insensitive' } }, { measure: { contains: text, mode: 'insensitive' } }] } : {},
        status ? { status: { in: status } } : {},
        category ? { category: { in: category } } : {},
        scope?.length === 1 ? { projectCode: scope[0] === 'KHOI' ? null : { not: null } } : {},
        q.project ? { projectCode: q.project } : {},
        q.department ? { department: { in: q.department.split(',') } } : {},
        q.high === 'true' ? { level: 'HIGH' } : {},
        q.unreported === 'true' ? { highSince: { not: null }, reportedAt: null } : {},
        q.unreviewed === 'true' ? { reviewedAt: null } : {},
      ],
    };
    const open: Prisma.RiskWhereInput = { AND: [base, { status: 'OPEN' }] };
    const [page, all, titles, departments] = await Promise.all([
      paged(this.prisma.risk.findMany({ where, include: { project: { select: { name: true, displayName: true } } }, ...pageArgs(q, ['level', 'title', 'dueOn?', 'createdAt'], 'level:asc', 'createdAt') }), this.prisma.risk.count({ where })),
      this.prisma.risk.findMany({ where: open, select: { likelihood: true, severity: true, level: true, measure: true, highSince: true, reportedAt: true, reviewedAt: true, status: true } }),
      seatTitles(this.prisma),
      this.prisma.department.findMany({ select: { code: true, name: true } }),
    ]);
    const deptName = new Map(departments.map((d) => [d.code, d.name]));
    const high = all.filter(isHigh);
    const linked = await this.prisma.controlItem.findMany({ where: { riskId: { in: page.items.map((r) => r.id) } }, select: { id: true, year: true, title: true, riskId: true } });
    const items = page.items.map((r) => ({ ...this.view(r, titles), departmentName: r.department ? deptName.get(r.department) ?? r.department : null, items: linked.filter((i) => i.riskId === r.id) }));
    return {
      ...page,
      items,
      kpi: {
        open: all.length,
        high: high.length,
        highNoMeasure: high.filter((r) => !r.measure.trim()).length,
        unreported: all.filter((r) => r.highSince && !r.reportedAt).length,
        unreviewed: all.filter((r) => !r.reviewedAt).length,
      },
      canWork: can(req.auth, 'ic.work'),
      canReport: can(req.auth, 'ic.work') || req.auth.positions.includes(BOD_SEAT),
    };
  }

  @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const r = await this.prisma.risk.findFirst({ where: { AND: [{ id }, await this.visible(req)] } });
    if (!r) throw new NotFoundException('Không tìm thấy rủi ro.');
    const items = await this.prisma.controlItem.findMany({ where: { riskId: id }, select: { id: true, year: true, title: true } });
    return { ...this.view(r, await seatTitles(this.prisma)), items };
  }

  @Post()
  @Need('ic.risks', 'ic.work')
  async create(@Body(body(RiskDto)) dto: RiskDto, @Req() req: AuthedRequest) {
    const department = await this.departmentFor(dto, req);
    const r = await this.prisma.risk
      .create({ data: { ...this.data(dto), department, createdById: req.auth.sub } })
      .catch((e) => friendlyWriteError(e, { inUse: 'Không tìm thấy dự án.' }));
    return this.view(await flagHigh(this.prisma, this.notifications, null, r), await seatTitles(this.prisma));
  }

  @Patch(':id')
  @Need('ic.risks', 'ic.work')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(RiskDto)) dto: RiskDto, @Req() req: AuthedRequest) {
    const cur = await this.editable(id, req);
    const department = await this.departmentFor(dto, req);
    const r = await this.prisma.risk.update({ where: { id }, data: { ...this.data(dto), department } }).catch((e) => friendlyWriteError(e, { inUse: 'Không tìm thấy dự án.' }));
    return this.view(await flagHigh(this.prisma, this.notifications, cur, r), await seatTitles(this.prisma));
  }

  @Delete(':id')
  @Need('ic.risks', 'ic.work')
  async remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.editable(id, req);
    if (await this.prisma.controlItem.count({ where: { riskId: id } })) throw new ConflictException('Rủi ro đã gắn vào kế hoạch kiểm soát nên không xoá được, hãy chuyển sang «Đã đóng».');
    await this.prisma.risk.delete({ where: { id } });
    return { ok: true };
  }

  /** «Đánh giá độc lập»: IC-01 sets its own likelihood and impact; the score it gives is the one the register ranks by. */
  @Post(':id/review')
  @HttpCode(200)
  @Need('ic.work')
  async review(@Param('id', ParseUUIDPipe) id: string, @Body(body(ReviewDto)) dto: ReviewDto) {
    const cur = await this.find(id);
    const r = await this.prisma.risk.update({ where: { id }, data: { likelihood: dto.likelihood, severity: dto.severity, level: levelOfScore(dto.likelihood * dto.severity), reviewedAt: new Date() } });
    return this.view(await flagHigh(this.prisma, this.notifications, cur, r), await seatTitles(this.prisma));
  }

  /** BOD-01 has reported the risk to the group (QT-KS-02 step 4); IC-01 may record it for them. */
  @Post(':id/reported')
  @HttpCode(200)
  @Need('ic.view', 'ic.risks')
  async reported(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    if (!can(req.auth, 'ic.work') && !req.auth.positions.includes(BOD_SEAT)) throw new ForbiddenException('Chỉ Giám đốc Khối hoặc kiểm soát nội bộ ghi nhận đã báo cáo Tập đoàn.');
    const r = await this.find(id);
    if (!r.highSince) throw new ConflictException('Rủi ro này không ở mức cao.');
    return this.view(await this.prisma.risk.update({ where: { id }, data: { reportedAt: new Date() } }), await seatTitles(this.prisma));
  }

  private view(r: Risk, titles: Map<string, string>) {
    const score = scoreOf(r);
    return { ...r, score, level: score === null ? r.level : levelOfScore(score), high: isHigh(r), reportDue: reportDue(r), reportLate: !!reportDue(r) && reportDue(r)! < vnDay(new Date()), ownerTitle: r.ownerPosition ? titles.get(r.ownerPosition) ?? r.ownerPosition : null };
  }

  private data(dto: RiskDto) {
    const score = dto.likelihood * dto.severity;
    return {
      title: dto.title, projectCode: dto.projectCode || null, category: dto.category, ownerPosition: dto.ownerPosition || null, impact: dto.impact ?? '', likelihood: dto.likelihood, severity: dto.severity,
      level: levelOfScore(score), measure: dto.measure ?? '', dueOn: dto.dueOn ? new Date(dto.dueOn) : null, status: dto.status ?? 'OPEN',
    };
  }

  /** A department head files under their own department; IC-01 may file under any. */
  private async departmentFor(dto: RiskDto, req: AuthedRequest): Promise<string | null> {
    if (can(req.auth, 'ic.work')) return dto.department || null;
    const mine = await departmentsOf(this.prisma, req.auth.positions);
    if (dto.department && !mine.includes(dto.department)) throw new ForbiddenException('Chỉ nhập rủi ro của phòng mình.');
    return dto.department || mine[0] || null;
  }

  private async visible(req: AuthedRequest): Promise<Prisma.RiskWhereInput> {
    if (can(req.auth, 'ic.view')) return {};
    return { OR: [{ department: { in: await departmentsOf(this.prisma, req.auth.positions) } }, { ownerPosition: { in: req.auth.positions } }, { createdById: req.auth.sub }] };
  }

  private async find(id: string) {
    const r = await this.prisma.risk.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Không tìm thấy rủi ro.');
    return r;
  }

  private async editable(id: string, req: AuthedRequest) {
    const r = await this.find(id);
    if (can(req.auth, 'ic.work')) return r;
    const mine = await departmentsOf(this.prisma, req.auth.positions);
    if (r.createdById !== req.auth.sub && !(r.department && mine.includes(r.department))) throw new ForbiddenException('Chỉ sửa rủi ro của phòng mình.');
    return r;
  }
}

