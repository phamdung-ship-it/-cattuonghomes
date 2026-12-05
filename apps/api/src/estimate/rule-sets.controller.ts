import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDefined, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { paged, pageArgs, type ListQuery } from '../common/list';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { IN_MATRIX, lastSigner, RULE_SET_RULE, settle } from './matrix';
import { FIELDS, MEASURES, OPS, pattern } from './rule-engine';

class ConditionDto {
  @IsIn(FIELDS) field!: string;
  @IsIn(OPS) op!: string;
  @IsDefined() value!: unknown;
}
class TargetDto {
  @Transform(trim) @IsString() @Length(1, 80) lineKey!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) section?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 40) workCode?: string;
  @Transform(trim) @IsString() @Length(1, 500) workName!: string;
  // free text: G8 units are many (m3, 100m2, tấn, công…) and come from the norm books.
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) unit?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(1) share?: number;
}
class RuleDto {
  @Transform(trim) @IsString() @Length(1, 60) code!: string;
  @Transform(trim) @IsString() @Length(1, 300) name!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) group?: string;
  @IsIn(['DO', 'SUY', 'NHAP']) kind!: string;
  @IsOptional() @IsInt() @Min(1) @Max(999) priority?: number;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 60) exclusionGroup?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => ConditionDto) conditions?: ConditionDto[];
  @IsOptional() @IsIn(MEASURES) measure?: string | null;
  @IsOptional() @IsNumber() factor?: number;
  @IsOptional() @IsArray() @IsString({ each: true }) fromRules?: string[];
  @IsOptional() @IsString() @Length(0, 60) inputKey?: string | null;
  @IsOptional() @IsBoolean() splitByStorey?: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) basis?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => TargetDto) targets?: TargetDto[];
}
class SetDto {
  @Transform(trim) @IsString() @Length(1, 300) name!: string;
  @IsOptional() @IsIn(['SHARED', 'PROJECT']) scope?: string;
  @IsOptional() @IsString() @Length(0, 20) projectCode?: string | null;
  @IsOptional() @IsString() @Length(0, 40) discipline?: string;
  // free text: a code of the work_type catalogue, which the loader keeps in step with the Khối.
  @IsOptional() @IsString() @Length(0, 40) workType?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) description?: string;
  @IsOptional() @IsUUID() copyFrom?: string;
}

/** SCR-T3-17 «Quy tắc ghép khối lượng»: rule sets KTKH drafts, QLCL checks and the GDDA approves; an approved set is locked. */
@Controller('rule-sets')
export class RuleSetsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService, @Inject(ApprovalsService) private readonly approvals: ApprovalsService) {
    approvals.onApproved(RULE_SET_RULE, async (r) => {
      const s = await this.prisma.mappingRuleSet.findFirst({ where: { requestId: r.id, status: 'PENDING' } });
      if (s) await this.lock(s, await lastSigner(this.prisma, r.id));
    });
  }

  /** An approved set is locked and replaces the version before it. */
  private async lock(s: { id: string; code: string }, by: string | null) {
    await this.prisma.$transaction([
      this.prisma.mappingRuleSet.updateMany({ where: { code: s.code, status: 'APPROVED' }, data: { status: 'REPLACED' } }),
      this.prisma.mappingRuleSet.update({ where: { id: s.id }, data: { status: 'APPROVED', decidedById: by, decidedAt: new Date(), validFrom: new Date() } }),
    ]);
  }

  @Get()
  @UseGuards(AccessTokenGuard)
  async list(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    await settle(this.prisma, 'mappingRuleSet', { rejected: 'DRAFT', cancelled: 'DRAFT' });
    const where: Prisma.MappingRuleSetWhereInput = { ...(q.q?.trim() ? { OR: [{ name: { contains: q.q.trim(), mode: 'insensitive' } }, { code: { contains: q.q.trim(), mode: 'insensitive' } }] } : {}), ...(q.status ? { status: { in: q.status.split(',') as never } } : {}), ...(q.discipline ? { discipline: { in: q.discipline.split(',') } } : {}) };
    const page = await paged(this.prisma.mappingRuleSet.findMany({ where, include: { rules: { select: { _count: { select: { targets: true } } } } }, ...pageArgs(q, ['code', 'createdAt'], 'code:asc', 'version') }), this.prisma.mappingRuleSet.count({ where }));
    const used = await this.prisma.estimate.groupBy({ by: ['ruleSetId'], _count: { _all: true } });
    const uses = new Map(used.map((u) => [u.ruleSetId, u._count._all]));
    return { ...page, items: page.items.map(({ rules, ...s }) => ({ ...s, rules: rules.length, targets: rules.reduce((n, r) => n + r._count.targets, 0), estimates: uses.get(s.id) ?? 0 })), canEdit: can(req.auth, 'pm.estimate'), canApprove: can(req.auth, 'pm.estimate.approve') };
  }

  @Get(':id')
  @UseGuards(AccessTokenGuard)
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await settle(this.prisma, 'mappingRuleSet', { rejected: 'DRAFT', cancelled: 'DRAFT' });
    const s = await this.prisma.mappingRuleSet.findUnique({ where: { id }, include: { rules: { orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }], include: { targets: { orderBy: { no: 'asc' } } } } } });
    if (!s) throw new NotFoundException('Không tìm thấy bộ quy tắc.');
    const versions = await this.prisma.mappingRuleSet.findMany({ where: { code: s.code }, orderBy: { version: 'desc' }, select: { id: true, version: true, status: true } });
    const edit = s.status === 'DRAFT' && can(req.auth, 'pm.estimate');
    return { ...s, rules: s.rules.map((r) => ({ ...r, factor: Number(r.factor), targets: r.targets.map((t) => ({ ...t, share: Number(t.share) })) })), versions, canEdit: edit, canApprove: s.status === 'PENDING' && !s.requestId && can(req.auth, 'pm.estimate.approve') && s.submittedById !== req.auth.sub && s.createdById !== req.auth.sub, canRevise: s.status === 'APPROVED' && can(req.auth, 'pm.estimate') };
  }

  @Post()
  @Need('pm.estimate')
  async create(@Body(body(SetDto)) dto: SetDto, @Req() req: AuthedRequest) {
    const n = await this.prisma.mappingRuleSet.groupBy({ by: ['code'] });
    const code = `QTG-${String(n.length + 1).padStart(4, '0')}`;
    const { copyFrom, ...data } = dto;
    const set = await this.prisma.mappingRuleSet.create({ data: { ...data, code, createdById: req.auth.sub } });
    if (copyFrom) await this.copyRules(copyFrom, set.id);
    return { id: set.id, code };
  }

  /** «Điều chỉnh»: a new draft version with the same code and rules. */
  @Post(':id/revise')
  @Need('pm.estimate')
  async revise(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const s = await this.prisma.mappingRuleSet.findUnique({ where: { id } });
    if (!s || s.status !== 'APPROVED') throw new ConflictException('Chỉ điều chỉnh bộ đã duyệt.');
    const last = await this.prisma.mappingRuleSet.aggregate({ where: { code: s.code }, _max: { version: true } });
    if (await this.prisma.mappingRuleSet.count({ where: { code: s.code, status: { in: ['DRAFT', 'PENDING'] } } })) throw new ConflictException('Bộ đã có phiên bản đang soạn.');
    const next = await this.prisma.mappingRuleSet.create({ data: { code: s.code, version: (last._max.version ?? 1) + 1, name: s.name, scope: s.scope, projectCode: s.projectCode, discipline: s.discipline, workType: s.workType, description: s.description, createdById: req.auth.sub } });
    await this.copyRules(id, next.id);
    return { id: next.id, version: next.version };
  }

  @Post(':id/rules')
  @Need('pm.estimate')
  async addRule(@Param('id', ParseUUIDPipe) id: string, @Body(body(RuleDto)) dto: RuleDto) {
    await this.draft(id);
    this.check(dto);
    const { targets, ...r } = dto;
    const rule = await this.prisma.mappingRule.create({ data: { ...this.rule(r), setId: id, targets: { create: (targets ?? []).map((t, i) => ({ ...t, no: i + 1, section: t.section ?? '', workCode: t.workCode ?? '', unit: t.unit ?? '', share: t.share ?? 1 })) } } as never }).catch((e) => { if (String(e).includes('Unique')) throw new ConflictException('Mã quy tắc đã có trong bộ.'); throw e; });
    return { id: rule.id };
  }

  @Patch('rules/:ruleId')
  @Need('pm.estimate')
  async editRule(@Param('ruleId', ParseUUIDPipe) ruleId: string, @Body(body(RuleDto)) dto: RuleDto) {
    const r = await this.prisma.mappingRule.findUnique({ where: { id: ruleId } });
    if (!r) throw new NotFoundException('Không tìm thấy quy tắc.');
    await this.draft(r.setId);
    this.check(dto);
    const { targets, ...data } = dto;
    await this.prisma.$transaction([
      this.prisma.mappingRule.update({ where: { id: ruleId }, data: this.rule(data) as never }),
      ...(targets ? [this.prisma.mappingRuleTarget.deleteMany({ where: { ruleId } }), this.prisma.mappingRuleTarget.createMany({ data: targets.map((t, i) => ({ ruleId, no: i + 1, lineKey: t.lineKey, section: t.section ?? '', workCode: t.workCode ?? '', workName: t.workName, unit: t.unit ?? '', share: t.share ?? 1 })) })] : []),
    ]);
    return { ok: true };
  }

  @Delete('rules/:ruleId')
  @Need('pm.estimate')
  async removeRule(@Param('ruleId', ParseUUIDPipe) ruleId: string) {
    const r = await this.prisma.mappingRule.findUnique({ where: { id: ruleId } });
    if (!r) throw new NotFoundException('Không tìm thấy quy tắc.');
    await this.draft(r.setId);
    if (await this.prisma.mappingRule.count({ where: { setId: r.setId, fromRules: { has: r.code } } })) throw new ConflictException('Quy tắc khác đang suy ra từ quy tắc này.');
    await this.prisma.mappingRule.delete({ where: { id: ruleId } });
    return { ok: true };
  }

  @Post(':id/submit')
  @Need('pm.estimate')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.draft(id);
    const rules = await this.prisma.mappingRule.findMany({ where: { setId: id }, include: { _count: { select: { targets: true } } } });
    if (!rules.length) throw new BadRequestException('Bộ chưa có quy tắc.');
    const bad = rules.find((r) => !r._count.targets);
    if (bad) throw new BadRequestException(`Quy tắc ${bad.code} chưa có công tác đích.`);
    const set = (await this.prisma.mappingRuleSet.findUnique({ where: { id }, select: { code: true, version: true, name: true, projectCode: true } }))!;
    const r = await this.approvals.submit({ ruleCode: RULE_SET_RULE, docRef: `${set.code}-v${set.version}`, title: `Bộ quy tắc ghép ${set.code} · ${set.name}`, amount: 0, link: `/du-toan/quy-tac-ghep/${id}`, projectCode: set.projectCode, createdById: req.auth.sub });
    await this.prisma.mappingRuleSet.update({ where: { id }, data: { status: 'PENDING', submittedById: req.auth.sub, requestId: r.id } });
    return { status: 'PENDING', requestId: r.id };
  }

  @Post(':id/approve')
  @Need('pm.estimate.approve')
  async approve(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const s = await this.prisma.mappingRuleSet.findUnique({ where: { id } });
    if (!s || s.status !== 'PENDING') throw new ConflictException('Bộ không chờ duyệt.');
    if (s.requestId) throw new ConflictException(IN_MATRIX);
    if (s.createdById === req.auth.sub || s.submittedById === req.auth.sub) throw new ForbiddenException('Người lập không tự duyệt bộ quy tắc.');
    await this.lock(s, req.auth.sub);
    return { status: 'APPROVED' };
  }

  @Post(':id/return')
  @Need('pm.estimate.approve')
  async giveBack(@Param('id', ParseUUIDPipe) id: string) {
    if ((await this.prisma.mappingRuleSet.findUnique({ where: { id }, select: { requestId: true } }))?.requestId) throw new ConflictException(IN_MATRIX);
    await this.prisma.mappingRuleSet.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'DRAFT' } });
    return { status: 'DRAFT' };
  }

  private check(d: RuleDto) {
    if (d.kind === 'DO' && !d.measure) throw new BadRequestException('Quy tắc đo cần đại lượng.');
    if (d.kind === 'SUY' && !d.fromRules?.length) throw new BadRequestException('Quy tắc suy ra cần quy tắc nguồn.');
    if (d.kind === 'NHAP' && !d.inputKey) throw new BadRequestException('Quy tắc nhập cần mã đầu vào.');
    for (const c of d.conditions ?? []) if (c.op.includes('regex')) try { pattern(String(c.value)); } catch (e) { throw new BadRequestException((e as Error).message); }
    const share = (d.targets ?? []).reduce((s, t) => s + (t.share ?? 1), 0);
    if (d.targets?.length && Math.abs(share - 1) > 1e-6) throw new BadRequestException('Tỉ trọng các công tác đích phải cộng bằng 1.');
  }
  private rule(d: Omit<RuleDto, 'targets'>) {
    return { ...d, group: d.group ?? '', exclusionGroup: d.exclusionGroup ?? '', conditions: (d.conditions ?? []) as never, fromRules: d.fromRules ?? [], measure: d.measure ?? null, inputKey: d.inputKey ?? null };
  }
  private async draft(id: string) {
    const s = await this.prisma.mappingRuleSet.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('Không tìm thấy bộ quy tắc.');
    if (s.status !== 'DRAFT') throw new ConflictException('Bộ đã gửi hoặc đã duyệt; bấm «Điều chỉnh» để lập phiên bản mới.');
    return s;
  }
  private async copyRules(from: string, to: string) {
    const rules = await this.prisma.mappingRule.findMany({ where: { setId: from }, include: { targets: true } });
    for (const { id: _i, setId: _s, sourceId: _x, targets, ...r } of rules) {
      await this.prisma.mappingRule.create({ data: { ...r, setId: to, conditions: r.conditions as never, deduct: r.deduct as never, targets: { create: targets.map(({ id: _a, ruleId: _b, sourceId: _c, ...t }) => t) } } });
    }
  }
}
