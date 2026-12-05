import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { listParam, paged, pageArgs, searchWhere, type ListQuery } from '../common/list';
import type { AlertLevel, AlertStatus, Prisma } from '../generated/prisma/client';
import { IC_SEAT } from '../control/common';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { AlertGenerator, OPEN } from './generator';

const LEVELS: AlertLevel[] = ['RED', 'YELLOW', 'INFO'];
const STATUSES: AlertStatus[] = ['NEW', 'ACKNOWLEDGED', 'WORKING', 'RESOLVED', 'IGNORED', 'AUTO_CLOSED'];
/** The life cycle: Nhận → Đang xử lý → Đã xử lý, or Bỏ qua with a reason. */
const NEXT: Record<string, AlertStatus[]> = { NEW: ['ACKNOWLEDGED', 'WORKING', 'RESOLVED', 'IGNORED'], ACKNOWLEDGED: ['WORKING', 'RESOLVED', 'IGNORED'], WORKING: ['RESOLVED', 'IGNORED'] };

class ActDto {
  @IsIn(['ACKNOWLEDGED', 'WORKING', 'RESOLVED', 'IGNORED']) status!: AlertStatus;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) note?: string;
}
class AssignDto {
  @IsOptional() @IsUUID() userId?: string | null;
}
class RuleDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsIn(LEVELS) level?: AlertLevel;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) seats?: string[];
}
class ParamDto {
  // free text: a parameter's value is typed against its value type, which the screen shows.
  @Transform(trim) @IsString() @Length(1, 2000) value!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) note?: string;
}
class RunDto {
  @IsOptional() @IsString() @Length(1, 20) project?: string;
}

/** SCR-CM-06 «Rủi ro và cảnh báo», its generator tab, and SCR-CM-10 «Tham số và quy tắc cảnh báo». */
@Controller()
export class AlertsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService, @Inject(AlertGenerator) private readonly generator: AlertGenerator) {}

  @Get('projects/:project/alerts')
  @UseGuards(AccessTokenGuard)
  async list(@Param('project') project: string, @Query() q: ListQuery, @Req() req: AuthedRequest) {
    const open = q.state !== 'closed';
    const base: Prisma.AlertWhereInput = { projectCode: project };
    const where: Prisma.AlertWhereInput = {
      ...base,
      ...(q.q?.trim() ? { OR: [{ code: { contains: q.q.trim(), mode: 'insensitive' } }, { content: { contains: q.q.trim(), mode: 'insensitive' } }, { objectLabel: { contains: q.q.trim(), mode: 'insensitive' } }] } : {}),
      status: listParam(q.status, STATUSES) ? { in: listParam(q.status, STATUSES) } : open ? { in: [...OPEN] } : { notIn: [...OPEN] },
      ...(listParam(q.level, LEVELS) ? { level: { in: listParam(q.level, LEVELS) } } : {}),
      ...(q.module ? { rule: { module: { in: q.module.split(',') } } } : {}),
      ...(q.kind === 'reminder' ? { ruleCode: 'NV-THU-CONG' } : q.kind === 'rule' ? { ruleCode: { not: 'NV-THU-CONG' } } : {}),
      ...(q.segment === 'mine' ? { assigneeId: req.auth.sub } : q.segment === 'unassigned' ? { assigneeId: null } : {}),
    };
    const [page, counts, unassigned] = await Promise.all([
      paged(this.prisma.alert.findMany({ where, include: { rule: { select: { name: true, module: true } } }, ...pageArgs(q, ['raisedAt', 'dueOn?', 'level'], 'raisedAt:desc', 'code') }), this.prisma.alert.count({ where })),
      this.prisma.alert.groupBy({ by: ['level'], where: { ...base, status: { in: [...OPEN] } }, _count: { _all: true } }),
      this.prisma.alert.count({ where: { ...base, status: { in: [...OPEN] }, assigneeId: null } }),
    ]);
    const people = await this.names(page.items.map((a) => a.assigneeId));
    return {
      ...page,
      items: page.items.map((a) => ({ id: a.id, code: a.code, ruleCode: a.ruleCode, rule: a.rule.name, module: a.rule.module, level: a.level, content: a.content, objectKind: a.objectKind, objectLabel: a.objectLabel, link: a.link, compareValue: a.compareValue, dueOn: day(a.dueOn), status: a.status, assignee: a.assigneeId ? people.get(a.assigneeId) ?? null : null, mine: a.assigneeId === req.auth.sub, raisedAt: a.raisedAt })),
      chips: { RED: 0, YELLOW: 0, INFO: 0, ...Object.fromEntries(counts.map((c) => [c.level, c._count._all])), closed: await this.prisma.alert.count({ where: { ...base, status: { notIn: [...OPEN] } } }) },
      unassigned,
      canHandle: this.handler(req),
    };
  }

  @Get('alerts/:id')
  @UseGuards(AccessTokenGuard)
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const a = await this.prisma.alert.findUnique({ where: { id }, include: { rule: true } });
    if (!a) throw new NotFoundException('Không tìm thấy cảnh báo.');
    const params = await this.prisma.parameter.findMany({ where: { code: { in: a.rule.params } } });
    const history = a.history as { at: string; status: string; by?: string; note?: string }[];
    const people = await this.names([a.assigneeId, ...history.map((h) => h.by ?? null)]);
    return {
      id: a.id, code: a.code, projectCode: a.projectCode, level: a.level, ruleCode: a.ruleCode, rule: a.rule.name, condition: a.rule.condition, content: a.content, compareValue: a.compareValue,
      params: params.map((p) => ({ code: p.code, name: p.name, value: p.value, unit: p.unit, validFrom: day(p.validFrom) })),
      objectKind: a.objectKind, objectLabel: a.objectLabel, link: a.link, raisedAt: a.raisedAt, dueOn: day(a.dueOn), status: a.status, note: a.note, closedAt: a.closedAt,
      assigneeId: a.assigneeId, assignee: a.assigneeId ? people.get(a.assigneeId) ?? null : null,
      history: history.map((h) => ({ ...h, by: h.by ? people.get(h.by) ?? null : null })),
      next: this.watchOnly(req) ? [] : NEXT[a.status] ?? [], canHandle: !this.watchOnly(req) && (this.handler(req) || a.assigneeId === req.auth.sub),
    };
  }

  @Post('alerts/:id/act')
  @UseGuards(AccessTokenGuard)
  async act(@Param('id', ParseUUIDPipe) id: string, @Body(body(ActDto)) dto: ActDto, @Req() req: AuthedRequest) {
    const a = await this.prisma.alert.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('Không tìm thấy cảnh báo.');
    if (this.watchOnly(req)) throw new ForbiddenException('Kiểm soát nội bộ chỉ xem cảnh báo, không xử lý.');
    if (!this.handler(req) && a.assigneeId !== req.auth.sub && !(a.assigneeId === null && dto.status === 'ACKNOWLEDGED')) throw new ForbiddenException('Cảnh báo này giao cho người khác.');
    if (!(NEXT[a.status] ?? []).includes(dto.status)) throw new ConflictException('Cảnh báo đã đóng hoặc không chuyển được sang bước này.');
    if (dto.status === 'IGNORED' && (dto.note ?? '').trim().length < 10) throw new BadRequestException('Ghi lý do bỏ qua (ít nhất 10 ký tự).');
    const at = new Date();
    const closing = dto.status === 'RESOLVED' || dto.status === 'IGNORED';
    await this.prisma.alert.update({
      where: { id },
      data: { status: dto.status, note: dto.note ?? a.note, ...(a.assigneeId ? {} : { assigneeId: req.auth.sub }), ...(closing ? { closedAt: at } : {}), history: [...(a.history as object[]), { at, status: dto.status, by: req.auth.sub, note: dto.note ?? '' }] },
    });
    return { status: dto.status };
  }

  @Post('alerts/:id/assign')
  @UseGuards(AccessTokenGuard)
  async assign(@Param('id', ParseUUIDPipe) id: string, @Body(body(AssignDto)) dto: AssignDto, @Req() req: AuthedRequest) {
    if (!this.handler(req)) throw new ForbiddenException('Bạn không giao được cảnh báo.');
    const a = await this.prisma.alert.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('Không tìm thấy cảnh báo.');
    await this.prisma.alert.update({ where: { id }, data: { assigneeId: dto.userId ?? null, history: [...(a.history as object[]), { at: new Date(), status: a.status, by: req.auth.sub, note: dto.userId ? 'Giao cảnh báo' : 'Bỏ giao' }] } });
    return { ok: true };
  }

  @Get('alert-rules')
  @UseGuards(AccessTokenGuard)
  async rules(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const where: Prisma.AlertRuleWhereInput = { ...(q.q?.trim() ? { OR: [{ code: { contains: q.q.trim(), mode: 'insensitive' } }, { name: { contains: q.q.trim(), mode: 'insensitive' } }] } : {}), ...(q.module ? { module: { in: q.module.split(',') } } : {}) };
    const page = await paged(this.prisma.alertRule.findMany({ where, ...pageArgs(q, ['code', 'module'], 'code:asc', 'code') }), this.prisma.alertRule.count({ where }));
    return { ...page, items: page.items.map((r) => ({ ...r, runnable: !!this.generator.evaluators[r.code] })), canEdit: can(req.auth, 'system.alerts') };
  }

  @Patch('alert-rules/:code')
  @Need('system.alerts')
  async editRule(@Param('code') code: string, @Body(body(RuleDto)) dto: RuleDto) {
    await this.prisma.alertRule.update({ where: { code }, data: dto }).catch(() => { throw new NotFoundException('Không tìm thấy quy tắc.'); });
    return { ok: true };
  }

  @Get('alert-runs')
  @UseGuards(AccessTokenGuard)
  async runs(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const page = await paged(this.prisma.alertRun.findMany({ ...pageArgs(q, ['startedAt'], 'startedAt:desc') }), this.prisma.alertRun.count());
    const people = await this.names(page.items.map((r) => r.byId));
    const hour = (await this.prisma.parameter.findUnique({ where: { code: 'TS-CANH-BAO-GIO-CHAY' } }))?.value ?? '06:00';
    return { ...page, items: page.items.map((r) => ({ ...r, by: r.byId ? people.get(r.byId) ?? null : null })), hour, busy: this.generator.busy, canRun: can(req.auth, 'system.alerts') };
  }

  @Post('alert-runs')
  @Need('system.alerts')
  async run(@Body(body(RunDto)) dto: RunDto, @Req() req: AuthedRequest) {
    const r = await this.generator.run('MANUAL', req.auth.sub, dto.project ?? null);
    if (!r) throw new ConflictException('Bộ sinh cảnh báo đang chạy.');
    return r;
  }

  @Get('parameters')
  @UseGuards(AccessTokenGuard)
  async parameters(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const where: Prisma.ParameterWhereInput = { ...searchWhere(q.q), ...(q.module ? { module: { in: q.module.split(',') } } : {}), ...(q.internal ? { internal: q.internal === 'true' } : {}) };
    const page = await paged(this.prisma.parameter.findMany({ where, ...pageArgs(q, ['code', 'module', 'updatedAt'], 'code:asc', 'code') }), this.prisma.parameter.count({ where }));
    return { ...page, items: page.items.map((p) => ({ ...p, validFrom: day(p.validFrom), validTo: day(p.validTo) })), modules: (await this.prisma.parameter.groupBy({ by: ['module'] })).map((m) => m.module).sort(), canEdit: can(req.auth, 'system.alerts') };
  }

  @Patch('parameters/:code')
  @Need('system.alerts')
  async editParameter(@Param('code') code: string, @Body(body(ParamDto)) dto: ParamDto) {
    const p = await this.prisma.parameter.findUnique({ where: { code } });
    if (!p) throw new NotFoundException('Không tìm thấy tham số.');
    const ok = { SO_NGUYEN: /^-?\d+$/, TY_LE: /^\d+([.,]\d+)?$/, SO_TIEN: /^\d+$/, SO_THAP_PHAN: /^-?\d+([.,]\d+)?$/, GIO_PHUT: /^([01]\d|2[0-3]):[0-5]\d$/, CO_KHONG: /^(true|false|Có|Không)$/ }[p.valueType as 'SO_NGUYEN'];
    if (ok && !ok.test(dto.value)) throw new BadRequestException('Giá trị không đúng kiểu của tham số.');
    await this.prisma.parameter.update({ where: { code }, data: { value: dto.value, note: dto.note ?? p.note, search: searchText(p.code, p.name, dto.value) } });
    return { ok: true };
  }

  /** Seats that run the project's work may take or give out any of its alerts. */
  /** Internal control reads every alert but must not act on one (Phụ lục H: IC-01 is read-only). */
  private watchOnly(req: AuthedRequest) {
    return req.auth.positions.includes(IC_SEAT) && !this.handler(req);
  }

  private handler(req: AuthedRequest) {
    return can(req.auth, 'pm.plan.edit', 'pm.report.approve', 'pm.legal.approve', 'system.alerts');
  }

  private async names(ids: (string | null)[]) {
    const list = [...new Set(ids.filter((i): i is string => !!i))];
    const users = list.length ? await this.prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, fullName: true } }) : [];
    return new Map(users.map((u) => [u.id, u.fullName]));
  }
}
