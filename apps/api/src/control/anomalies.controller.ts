import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, IsUUID, Length, ValidateIf } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { listParam, paged, pageArgs, type ListQuery } from '../common/list';
import type { AnomalyStatus, ControlAnomaly, Prisma } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { nextCode } from '../sale/common';
import { namesOf } from '../sale/leads';
import { checkLink } from './checks.controller';
import { STALE_ALERT_DAYS } from './common';
import { tellNewAnomalies } from './reminders';
import { RULES, runRules, type Rule } from './rules';

const STATUSES: AnomalyStatus[] = ['NEW', 'CHECKING', 'CLEARED', 'VIOLATION'];
const SEVERITIES = ['LOW', 'MEDIUM', 'HIGH'] as const;

class ConcludeDto {
  @IsIn(['CLEARED', 'VIOLATION']) result!: 'CLEARED' | 'VIOLATION';
  @Transform(lines) @IsString() @Length(2, 3000) conclusion!: string;
  /** VIOLATION: the check the finding goes into; empty opens a new ad hoc check. */
  @ValidateIf((o: ConcludeDto) => o.result === 'VIOLATION') @IsOptional() @IsUUID() checkId?: string | null;
  @ValidateIf((o: ConcludeDto) => o.result === 'VIOLATION') @IsIn(SEVERITIES) severity?: (typeof SEVERITIES)[number];
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) findingTitle?: string;
}

const DAY = 86_400_000;
/** No conclusion three days after it was raised (Phụ lục F, KSNB KPI). */
export const staleSince = (now: Date) => new Date(now.getTime() - STALE_ALERT_DAYS * DAY);
export const isStale = (a: Pick<ControlAnomaly, 'status' | 'detectedAt'>, now: Date) => (a.status === 'NEW' || a.status === 'CHECKING') && a.detectedAt < staleSince(now);

/**
 * IC-02: alerts the rules raise over the subsystems' data. IC-01 checks each one and concludes it cleared, with the
 * reason, or a violation, which becomes a finding of a control check.
 */
@Controller('control/anomalies')
@Need('ic.view')
export class ControlAnomaliesController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  @Get()
  async list(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const now = new Date();
    const status = listParam(q.status, STATUSES);
    const rule = listParam(q.rule, Object.keys(RULES) as Rule[]);
    const text = q.q?.trim();
    const stale: Prisma.ControlAnomalyWhereInput = { status: { in: ['NEW', 'CHECKING'] }, detectedAt: { lt: staleSince(now) } };
    const where: Prisma.ControlAnomalyWhereInput = {
      AND: [
        status ? { status: { in: status } } : {},
        rule ? { rule: { in: rule } } : {},
        q.stale === 'true' ? stale : {},
        q.project ? { projectCode: q.project } : {},
        text ? { OR: [{ title: { contains: text, mode: 'insensitive' } }, { detail: { contains: text, mode: 'insensitive' } }] } : {},
      ],
    };
    const monthStart = new Date(`${vnDay(now).slice(0, 8)}01T00:00:00+07:00`);
    const [page, open, staleCount, violations] = await Promise.all([
      paged(this.prisma.controlAnomaly.findMany({ where, ...pageArgs(q, ['detectedAt', 'amount?'], 'detectedAt:desc', 'refKey') }), this.prisma.controlAnomaly.count({ where })),
      this.prisma.controlAnomaly.count({ where: { status: { in: ['NEW', 'CHECKING'] } } }),
      this.prisma.controlAnomaly.count({ where: stale }),
      this.prisma.controlAnomaly.count({ where: { status: 'VIOLATION', concludedAt: { gte: monthStart } } }),
    ]);
    const names = await namesOf(this.prisma, page.items.map((a) => a.concludedById));
    const findings = await this.prisma.controlFinding.findMany({ where: { anomalyId: { in: page.items.map((a) => a.id) } }, select: { anomalyId: true, check: { select: { id: true, code: true } } } });
    return {
      ...page,
      items: page.items.map((a) => {
        const f = findings.find((x) => x.anomalyId === a.id);
        return { ...a, ruleLabel: RULES[a.rule as Rule] ?? a.rule, stale: isStale(a, now), concludedBy: a.concludedById ? names.get(a.concludedById) ?? null : null, check: f ? { code: f.check.code, link: checkLink(f.check.id) } : null };
      }),
      rules: Object.entries(RULES).map(([value, label]) => ({ value, label })),
      kpi: { open, stale: staleCount, violations },
      canWork: can(req.auth, 'ic.work'),
    };
  }

  /** «Quét ngay»: the same run the hourly job makes. */
  @Post('run')
  @HttpCode(200)
  @Need('ic.work')
  async run() {
    const { found, created } = await runRules(this.prisma);
    await tellNewAnomalies(this.prisma, this.notifications, created);
    return { found, created: created.length };
  }

  @Post(':id/check')
  @HttpCode(200)
  @Need('ic.work')
  async check(@Param('id', ParseUUIDPipe) id: string) {
    const a = await this.find(id);
    if (a.status !== 'NEW') throw new ConflictException('Cảnh báo đã được nhận kiểm tra.');
    return this.prisma.controlAnomaly.update({ where: { id }, data: { status: 'CHECKING' } });
  }

  @Post(':id/conclude')
  @HttpCode(200)
  @Need('ic.work')
  async conclude(@Param('id', ParseUUIDPipe) id: string, @Body(body(ConcludeDto)) dto: ConcludeDto, @Req() req: AuthedRequest) {
    const a = await this.find(id);
    if (a.status === 'CLEARED' || a.status === 'VIOLATION') throw new ConflictException('Cảnh báo đã có kết luận.');
    const now = new Date();
    if (dto.result === 'CLEARED') {
      return this.prisma.controlAnomaly.update({ where: { id }, data: { status: 'CLEARED', conclusion: dto.conclusion, concludedAt: now, concludedById: req.auth.sub } });
    }
    let checkId = dto.checkId ?? null;
    if (checkId) {
      const c = await this.prisma.controlCheck.findUnique({ where: { id: checkId }, select: { status: true } });
      if (!c) throw new BadRequestException('Không tìm thấy cuộc kiểm tra.');
      if (c.status === 'CONCLUDED' || c.status === 'CANCELLED') throw new ConflictException('Cuộc kiểm tra đã kết thúc, hãy chọn cuộc khác hoặc mở cuộc mới.');
    } else {
      const today = vnDay(now);
      const created = await this.prisma.controlCheck.create({
        data: { code: await nextCode(this.prisma.controlCheck, 'KT', now), adHoc: true, title: `Kiểm tra đột xuất: ${a.title}`.slice(0, 300), area: RULES[a.rule as Rule] ?? '', projectCode: a.projectCode, startOn: new Date(today), endOn: new Date(today), status: 'FIELDWORK', createdById: req.auth.sub },
      });
      checkId = created.id;
    }
    const [, saved] = await this.prisma.$transaction([
      this.prisma.controlFinding.create({ data: { checkId, title: (dto.findingTitle || a.title).slice(0, 300), detail: `${a.detail}\n${dto.conclusion}`.trim(), severity: dto.severity ?? 'MEDIUM', anomalyId: a.id } }),
      this.prisma.controlAnomaly.update({ where: { id }, data: { status: 'VIOLATION', conclusion: dto.conclusion, concludedAt: now, concludedById: req.auth.sub } }),
    ]);
    return { ...saved, checkId, checkLink: checkLink(checkId) };
  }

  private async find(id: string) {
    const a = await this.prisma.controlAnomaly.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('Không tìm thấy cảnh báo.');
    return a;
  }
}
