import { Body, Controller, Delete, Get, Inject, NotFoundException, Param, Patch, Post, Query, UseGuards, Req } from '@nestjs/common';
import { body, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsDateString, IsEnum, IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard } from '../auth/auth.guard';
import { boolParam, friendlyWriteError, listParam, paged, pageArgs, searchWhere, type ListQuery } from '../common/list';
import { ProjectStage } from '../generated/prisma/client';
import type { AuthedRequest } from '../auth/auth.guard';
import { allowedProjects } from '../access/project-scope.interceptor';
import { PrismaService } from '../prisma.service';
import { plantLots, plantPlan } from '../schedule/plant';
import type { TemplateLine, TemplateLot } from '../schedule/template';
import { ScheduleService } from '../schedule/schedule.service';
import { PROJECT_CODE, PROJECT_GRADES, PROJECT_KINDS } from './codes';

const STAGES = Object.values(ProjectStage);

class ProjectFields {
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) shortName?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 60) displayName?: string | null;
  @IsOptional() @IsString() investorCode?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) location?: string | null;
  @IsOptional() @IsIn(['', ...Object.keys(PROJECT_KINDS)], { message: 'Chọn loại dự án trong danh sách.' }) kind?: string | null;
  @IsOptional() @IsIn(['', ...PROJECT_GRADES], { message: 'Chọn cấp công trình trong danh sách.' }) grade?: string | null;
  // free text: a mix of sources worded per decision; the form suggests the wordings already used.
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) fundingSource?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) decisionBy?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) scale?: string | null;
  @IsOptional() @IsInt() @Min(0) totalInvestment?: number | null;
  @IsOptional() @IsDateString({ strict: true }) startsOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) endsOn?: string | null;
  @IsOptional() @IsEnum(ProjectStage) stage?: ProjectStage;
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayUnique() @IsInt({ each: true }) @Min(1, { each: true }) @Max(7, { each: true }) workWeek?: number[];
  @IsOptional() @IsBoolean() active?: boolean;
}

class CreateProject extends ProjectFields {
  @Transform(trim) @Matches(PROJECT_CODE, { message: 'Mã dự án gồm 2 chữ số, VD: 11.' }) code!: string;
  @Transform(trim) @IsString() @Length(1, 500) name!: string;
  /** DA-02 sets the plan's frame once; moving T1 later goes through the impact preview (spec 3.2). */
  @IsOptional() @IsDateString({ strict: true }) t1On?: string;
  @IsOptional() @IsInt() @Min(1) @Max(240) months?: number;
  /** Lays the template's lots and plan down at once (DA-02). */
  @IsOptional() @IsString() templateCode?: string;
}

/** The code stays fixed: every cost code starts with it. */
class UpdateProject extends ProjectFields {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 500) name?: string;
}

const day = (v?: string | null) => (v ? new Date(v.slice(0, 10)) : v);
const blank = (v?: string | null) => (v === '' ? null : v);

function data(dto: ProjectFields & { name?: string }) {
  return {
    ...dto,
    investorCode: blank(dto.investorCode),
    startsOn: day(dto.startsOn),
    endsOn: day(dto.endsOn),
  };
}

const INCLUDE = { investor: { select: { code: true, name: true } }, _count: { select: { works: true } } } as const;

@Controller('projects')
export class ProjectsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ScheduleService) private readonly plans: ScheduleService,
  ) {}

  @Get()
  @UseGuards(AccessTokenGuard)
  async list(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const mine = await allowedProjects(this.prisma, req.auth);
    const where = { ...searchWhere(q.q), active: boolParam(q.active), stage: { in: listParam(q.stage, STAGES) }, investorCode: { in: q.investor?.split(',') }, ...(mine && { code: { in: mine } }) };
    return paged(
      this.prisma.project.findMany({ where, omit: { search: true }, include: INCLUDE, ...pageArgs(q, ['code', 'name', 'stage', 'startsOn?', 'endsOn?'], 'stage:asc', 'code') }),
      this.prisma.project.count({ where }),
    );
  }

  @Post()
  @Need('catalog.projects')
  async create(@Body(body(CreateProject)) dto: CreateProject) {
    const template = dto.templateCode ? await this.prisma.projectTemplate.findUnique({ where: { code: dto.templateCode } }) : null;
    if (dto.templateCode && !template) throw new NotFoundException('Không tìm thấy khuôn dự án.');
    const created = await this.prisma.project
      .create({ data: { ...data(dto), months: dto.months ?? template?.months ?? undefined, templateCode: template?.code ?? null, t1On: day(dto.t1On), code: dto.code, name: dto.name, search: searchText(dto.code, dto.name, dto.shortName, dto.displayName) }, omit: { search: true }, include: INCLUDE })
      .catch((e) => friendlyWriteError(e, { unique: 'Mã dự án đã có.', inUse: 'Không tìm thấy pháp nhân chủ đầu tư.' }));
    if (template) {
      await plantLots(this.prisma, created.code, template.lots as unknown as TemplateLot[]);
      const lines = template.lines as unknown as TemplateLine[];
      if (lines.length) await plantPlan(this.prisma, this.plans, created.code, lines);
    }
    return created;
  }

  /** The wordings already used for funding and the deciding body, offered while typing. */
  @Get('wordings')
  @UseGuards(AccessTokenGuard)
  async wordings() {
    const rows = await this.prisma.project.findMany({ select: { fundingSource: true, decisionBy: true } });
    const used = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => !!x?.trim()))].sort((a, b) => a.localeCompare(b, 'vi'));
    return { fundingSource: used(rows.map((r) => r.fundingSource)), decisionBy: used(rows.map((r) => r.decisionBy)) };
  }

  /** The next free two-digit code, so a new project needs no lookup. */
  @Get('next-code')
  @UseGuards(AccessTokenGuard)
  async nextCode() {
    const used = new Set((await this.prisma.project.findMany({ select: { code: true } })).map((p) => p.code));
    for (let n = 1; n < 100; n++) { const c = String(n).padStart(2, '0'); if (!used.has(c)) return { code: c, after: [...used].sort().at(-1) ?? null }; }
    return { code: null, after: null };
  }

  @Patch(':code')
  @Need('catalog.projects')
  async update(@Param('code') projectCode: string, @Body(body(UpdateProject)) dto: UpdateProject) {
    const cur = await this.prisma.project.findUnique({ where: { code: projectCode } });
    if (!cur) throw new NotFoundException('Không tìm thấy dự án.');
    const search = searchText(cur.code, dto.name ?? cur.name, dto.shortName === undefined ? cur.shortName : dto.shortName, dto.displayName === undefined ? cur.displayName : dto.displayName);
    const saved = await this.prisma.project
      .update({ where: { code: projectCode }, data: { ...data(dto), search }, omit: { search: true }, include: INCLUDE })
      .catch((e) => friendlyWriteError(e, { inUse: 'Không tìm thấy pháp nhân chủ đầu tư.' }));
    // Durations count working days, so a new working week moves the plan.
    if (dto.workWeek) await this.plans.recalc(projectCode);
    return saved;
  }

  @Delete(':code')
  @Need('catalog.projects')
  async remove(@Param('code') projectCode: string) {
    await this.prisma.project.delete({ where: { code: projectCode } })
      .catch((e) => friendlyWriteError(e, { inUse: 'Dự án đã có công trình nên không xoá được. Hãy chuyển sang «Ngưng dùng».' }));
    return { ok: true };
  }
}
