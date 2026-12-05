import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseIntPipe, ParseUUIDPipe, Post, Put, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { PrismaService } from '../prisma.service';

/** Who may change any department's plan besides its own head: the BSC owner and the Khối director. */
const OVERSEE = 'ops.bsc' as const;
const DIRECTOR = 'HOME-BOD-01';

class PlanDto {
  @Transform(lines) @IsString() @Length(0, 2000) mission!: string;
  @Transform(lines) @IsString() @Length(0, 2000) resources!: string;
  @Transform(lines) @IsString() @Length(0, 2000) coordination!: string;
  @Transform(lines) @IsString() @Length(0, 2000) risks!: string;
  @Transform(lines) @IsString() @Length(0, 2000) outputs!: string;
  @IsArray() @ArrayMaxSize(40) @IsString({ each: true }) @Length(1, 300, { each: true }) targets!: string[];
}
class ActionDto {
  @Transform(trim) @IsString() @Length(2, 500) title!: string;
  /** 1–4 for a quarter's focus task; empty for a monthly action. */
  @IsOptional() @IsInt() @Min(1) @Max(4) quarter?: number | null;
  @IsOptional() @IsUUID() kpiId?: string | null;
}
class DoneDto {
  @IsBoolean() done!: boolean;
}

/**
 * Phụ lục L tầng 2: each department's year plan — the KPIs it owns, focus tasks by quarter and the monthly rhythm.
 * Heads hand its actions down into people's monthly plans; what those deliverables reach rolls back up here.
 */
@Controller('dept-plans')
@UseGuards(AccessTokenGuard)
export class DeptPlanController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** The five department plans of a year, each with how far its actions are. */
  @Get(':year')
  async list(@Param('year', ParseIntPipe) year: number, @Req() req: AuthedRequest) {
    const [departments, plans, heads] = await Promise.all([
      this.prisma.department.findMany({ where: { active: true, inBlock: true, code: { not: 'BOD' } }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.deptPlan.findMany({ where: { year }, include: { actions: { select: { done: true, kpiId: true, items: { select: { state: true } } } } } }),
      this.prisma.position.findMany({ where: { level: 'L2' }, select: { department: true, title: true } }),
    ]);
    const mine = await this.ownDepartments(req);
    const own = (await this.prisma.position.findMany({ where: { code: { in: req.auth.positions } }, select: { department: true } })).map((p) => p.department);
    return departments.map((d) => {
      const p = plans.find((x) => x.departmentCode === d.code);
      const items = p?.actions.flatMap((a) => a.items).filter((i) => i.state !== 'MOVED' && i.state !== 'CANCELLED') ?? [];
      return {
        code: d.code, name: d.name, head: heads.find((h) => h.department === d.code)?.title ?? null, mine: mine.includes(d.code), own: own.includes(d.code),
        plan: p ? { actions: p.actions.length, done: p.actions.filter((a) => a.done).length, linked: p.actions.filter((a) => a.kpiId).length, items: items.length, itemsDone: items.filter((i) => i.state === 'DONE').length } : null,
      };
    });
  }

  @Get(':dept/:year')
  async one(@Param('dept') dept: string, @Param('year', ParseIntPipe) year: number, @Req() req: AuthedRequest) {
    const department = await this.prisma.department.findUnique({ where: { code: dept } });
    if (!department) throw new NotFoundException('Không có phòng này.');
    const plan = await this.prisma.deptPlan.findUnique({
      where: { departmentCode_year: { departmentCode: dept, year } },
      include: { actions: { orderBy: [{ sortOrder: 'asc' }], include: { items: { select: { id: true, title: true, state: true, dueOn: true, plan: { select: { userId: true, month: true } } } } } } },
    });
    const kpis = await this.prisma.kpi.findMany({ where: { year, level: 'DEPARTMENT', departmentCode: dept }, orderBy: { sortOrder: 'asc' }, select: { id: true, name: true, target: true, unit: true, perspective: true } });
    const users = [...new Set(plan?.actions.flatMap((a) => a.items.map((i) => i.plan.userId)) ?? [])];
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: users } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const actions = (plan?.actions ?? []).map((a) => {
      const live = a.items.filter((i) => i.state !== 'MOVED' && i.state !== 'CANCELLED');
      return {
        id: a.id, title: a.title, quarter: a.quarter, kpiId: a.kpiId, done: a.done,
        items: live.length, itemsDone: live.filter((i) => i.state === 'DONE').length,
        people: [...new Set(live.map((i) => names.get(i.plan.userId) ?? '—'))],
        work: live.map((i) => ({ id: i.id, title: i.title, state: i.state, month: i.plan.month, owner: names.get(i.plan.userId) ?? '—' })),
      };
    });
    return {
      department: { code: department.code, name: department.name },
      year,
      exists: !!plan,
      mission: plan?.mission ?? '', resources: plan?.resources ?? '', coordination: plan?.coordination ?? '', risks: plan?.risks ?? '', outputs: plan?.outputs ?? '', targets: plan?.targets ?? [],
      kpis: kpis.map((k) => {
        const mine = actions.filter((a) => a.kpiId === k.id);
        return { id: k.id, name: k.name, target: `${Number(k.target)}${k.unit === '%' ? '%' : ` ${k.unit}`}`, perspective: k.perspective, actions: mine.length, done: mine.filter((a) => a.done).length };
      }),
      actions,
      canEdit: await this.mayEdit(dept, req),
    };
  }

  @Post(':dept/:year/actions')
  async addAction(@Param('dept') dept: string, @Param('year', ParseIntPipe) year: number, @Body(body(ActionDto)) dto: ActionDto, @Req() req: AuthedRequest) {
    await this.guard(dept, req);
    await this.kpiOf(dept, year, dto.kpiId);
    const plan = await this.prisma.deptPlan.upsert({ where: { departmentCode_year: { departmentCode: dept, year } }, create: { departmentCode: dept, year }, update: {} });
    const n = await this.prisma.deptAction.count({ where: { planId: plan.id } });
    const a = await this.prisma.deptAction.create({ data: { planId: plan.id, title: dto.title, quarter: dto.quarter ?? null, kpiId: dto.kpiId ?? null, sortOrder: n } });
    return { id: a.id };
  }

  @Put('actions/:id')
  async updateAction(@Param('id', ParseUUIDPipe) id: string, @Body(body(ActionDto)) dto: ActionDto, @Req() req: AuthedRequest) {
    const a = await this.action(id, req);
    await this.kpiOf(a.plan.departmentCode, a.plan.year, dto.kpiId);
    await this.prisma.deptAction.update({ where: { id }, data: { title: dto.title, quarter: dto.quarter ?? null, kpiId: dto.kpiId ?? null } });
    return { ok: true };
  }

  @Post('actions/:id/done')
  @HttpCode(200)
  async done(@Param('id', ParseUUIDPipe) id: string, @Body(body(DoneDto)) dto: DoneDto, @Req() req: AuthedRequest) {
    await this.action(id, req);
    await this.prisma.deptAction.update({ where: { id }, data: { done: dto.done } });
    return { ok: true };
  }

  @Delete('actions/:id')
  async remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.action(id, req);
    if (await this.prisma.workItem.count({ where: { actionId: id } })) throw new ConflictException('Hành động đã có việc giao xuống; đánh dấu xong thay vì xoá.');
    await this.prisma.deptAction.delete({ where: { id } });
    return { ok: true };
  }

  // Declared after the «actions/:id» routes, which it would otherwise swallow.
  @Put(':dept/:year')
  async update(@Param('dept') dept: string, @Param('year', ParseIntPipe) year: number, @Body(body(PlanDto)) dto: PlanDto, @Req() req: AuthedRequest) {
    await this.guard(dept, req);
    await this.prisma.deptPlan.upsert({ where: { departmentCode_year: { departmentCode: dept, year } }, create: { departmentCode: dept, year, ...dto }, update: dto });
    return { ok: true };
  }

  private async action(id: string, req: AuthedRequest) {
    const a = await this.prisma.deptAction.findUnique({ where: { id }, include: { plan: true } });
    if (!a) throw new NotFoundException('Không có hành động này.');
    await this.guard(a.plan.departmentCode, req);
    return a;
  }

  private async kpiOf(dept: string, year: number, kpiId: string | null | undefined) {
    if (kpiId && !(await this.prisma.kpi.findFirst({ where: { id: kpiId, year, level: 'DEPARTMENT', departmentCode: dept } }))) throw new BadRequestException('KPI không thuộc bộ KPI năm của phòng.');
  }

  private async guard(dept: string, req: AuthedRequest) {
    if (!(await this.mayEdit(dept, req))) throw new ForbiddenException('Chỉ trưởng phòng sửa kế hoạch năm của phòng.');
  }

  private async mayEdit(dept: string, req: AuthedRequest) {
    return can(req.auth, OVERSEE) || req.auth.positions.includes(DIRECTOR) || (await this.ownDepartments(req)).includes(dept);
  }

  /** The departments whose head seat (L2) this person holds. */
  private async ownDepartments(req: AuthedRequest) {
    if (!req.auth.positions.length) return [];
    return (await this.prisma.position.findMany({ where: { code: { in: req.auth.positions }, level: 'L2' }, select: { department: true } })).map((p) => p.department);
  }
}
