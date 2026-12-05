import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Length } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import type { RiskLevel, RiskStatus } from '../generated/prisma/client';
import { flagHigh } from '../control/common';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { ScheduleService } from '../schedule/schedule.service';
import { signalsOf, SIGNALS } from './risk-signals';

const LEVELS: RiskLevel[] = ['HIGH', 'MEDIUM', 'LOW'];
const STATUSES: RiskStatus[] = ['OPEN', 'CLOSED'];

class RiskFields {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 500) title?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) impact?: string;
  @IsOptional() @IsIn(LEVELS) level?: RiskLevel;
  @IsOptional() @IsString() @Length(0, 30) ownerPosition?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) measure?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) signal?: string;
  @IsOptional() @IsIn(STATUSES) status?: RiskStatus;
  @IsOptional() @IsIn([...Object.keys(SIGNALS), null]) indicator?: string | null;
}

class CreateRisk extends RiskFields {
  @IsString() @Length(1, 20) projectCode!: string;
  @Transform(trim) @IsString() @Length(1, 500) declare title: string;
}

/** DH-04: the project's risk register. Everyone signed in reads it; PMO-01 keeps it. */
@Controller('risks')
export class RisksController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ScheduleService) private readonly plans: ScheduleService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  /**
   * The register with each risk's level set by its live signal when it has one (the stored level follows, so
   * reports read the same), the signals themselves, and those running hot with no risk watching them.
   */
  @Get()
  @UseGuards(AccessTokenGuard)
  async list(@Query('project') project: string) {
    const code = project ?? '';
    const [risks, signals] = await Promise.all([
      this.prisma.risk.findMany({ where: { projectCode: code }, orderBy: [{ status: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }] }),
      signalsOf(this.prisma, this.plans, code),
    ]);
    const byKey = new Map(signals.map((s) => [s.key, s]));
    const moved = risks.filter((r) => r.status === 'OPEN' && r.indicator && byKey.get(r.indicator) && byKey.get(r.indicator)!.level !== r.level);
    if (moved.length) await this.prisma.$transaction(moved.map((r) => this.prisma.risk.update({ where: { id: r.id }, data: { level: byKey.get(r.indicator!)!.level } })));
    const watched = new Set(risks.filter((r) => r.status === 'OPEN' && r.indicator).map((r) => r.indicator));
    return {
      risks: risks.map((r) => {
        const s = r.indicator ? byKey.get(r.indicator) : undefined;
        return { ...r, level: r.status === 'OPEN' && s ? s.level : r.level, live: s ? { label: s.label, note: s.note } : null };
      }),
      signals,
      suggestions: signals.filter((s) => s.level !== 'LOW' && !watched.has(s.key)),
    };
  }

  /** «Xác nhận biện pháp»: the risk's owner seat, or PMO-01, confirms the measure is in place. */
  @Post(':id/confirm')
  @HttpCode(200)
  @UseGuards(AccessTokenGuard)
  async confirm(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const r = await this.prisma.risk.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Không tìm thấy rủi ro.');
    if (!can(req.auth, 'pm.risks') && !(r.ownerPosition && req.auth.positions.includes(r.ownerPosition))) throw new ForbiddenException('Chỉ vị trí chủ rủi ro xác nhận biện pháp.');
    return this.prisma.risk.update({ where: { id }, data: { measureConfirmedAt: new Date(), measureConfirmedById: req.auth.sub } });
  }

  @Post()
  @Need('pm.risks')
  async create(@Body(body(CreateRisk)) dto: CreateRisk) {
    if (!(await this.prisma.project.findUnique({ where: { code: dto.projectCode } }))) throw new NotFoundException('Không tìm thấy dự án.');
    const last = await this.prisma.risk.aggregate({ where: { projectCode: dto.projectCode }, _max: { sortOrder: true } });
    // IC-01: a project risk entered as high reaches BOD-01 the same way a Khối risk does.
    return flagHigh(this.prisma, this.notifications, null, await this.prisma.risk.create({ data: { ...dto, sortOrder: (last._max.sortOrder ?? 0) + 1 } }));
  }

  @Patch(':id')
  @Need('pm.risks')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(RiskFields)) dto: RiskFields) {
    const cur = await this.prisma.risk.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy rủi ro.');
    return flagHigh(this.prisma, this.notifications, cur, await this.prisma.risk.update({ where: { id }, data: dto }));
  }

  @Delete(':id')
  @Need('pm.risks')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.risk.deleteMany({ where: { id } });
    return { ok: true };
  }
}
