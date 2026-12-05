import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { body, code, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsInt, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard } from '../auth/auth.guard';
import { friendlyWriteError } from '../common/list';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { linksOf, ScheduleService } from '../schedule/schedule.service';
import { KHOI_CONG, lotLines } from '../schedule/template';

class LotFields {
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) scope?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) dependency?: string;
  @IsOptional() @IsInt() @Min(1) @Max(240) startMonth?: number;
  @IsOptional() @IsInt() @Min(1) @Max(240) endMonth?: number;
  @IsOptional() @IsInt() @Min(0) budget?: number | null;
  /** The approving decision when it is entered by hand; a paper read from the inbox fills it on its own. */
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) planDecisionRef?: string | null;
  @IsOptional() @IsDateString({ strict: true }) planDecidedOn?: string | null;
}

class CreateLot extends LotFields {
  @Transform(code) @Matches(/^[A-Z0-9]{1,10}$/, { message: 'Mã gói 1–10 ký tự chữ in hoa hoặc số, VD: G01.' }) code!: string;
  @Transform(trim) @IsString() @Length(1, 300) name!: string;
  @IsInt() @Min(1) @Max(240) declare startMonth: number;
  @IsInt() @Min(1) @Max(240) declare endMonth: number;
}

class UpdateLot extends LotFields {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 300) name?: string;
}

/** The project's lots (G01, G02…): what one main contract builds, the unit of tendering, start order and contracts. */
@Controller('projects/:project/lots')
export class LotsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ScheduleService) private readonly plans: ScheduleService,
  ) {}

  @Get()
  @UseGuards(AccessTokenGuard)
  async list(@Param('project') project: string) {
    const [lots, contracts] = await Promise.all([
      this.prisma.lot.findMany({ where: { projectCode: project }, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] }),
      this.prisma.contract.findMany({ where: { projectCode: project, kind: 'CONSTRUCTION', status: 'ACTIVE' }, select: { lotCode: true, contractor: true } }),
    ]);
    const contractor = new Map(contracts.map((c) => [c.lotCode, c.contractor]));
    const steps = await this.prisma.lotStep.groupBy({ by: ['lotCode'], where: { projectCode: project }, _count: true });
    const done = new Map(steps.map((s) => [s.lotCode, s._count]));
    return lots.map((l) => ({
      code: l.code, name: l.name, scope: l.scope, dependency: l.dependency, startMonth: l.startMonth, endMonth: l.endMonth, budget: l.budget?.toString() ?? null,
      contractor: contractor.get(l.code) ?? null, startOrderedOn: l.startOrderedOn?.toISOString().slice(0, 10) ?? null,
      planDecisionRef: l.planDecisionRef, planDecidedOn: l.planDecidedOn?.toISOString().slice(0, 10) ?? null,
      stepsDone: done.get(l.code) ?? 0,
    }));
  }

  /** A lot added to a project that already has a plan brings its tender and start lines with it. */
  @Post()
  @Need('catalog.packages')
  async create(@Param('project') project: string, @Body(body(CreateLot)) dto: CreateLot) {
    if (dto.endMonth < dto.startMonth) throw new BadRequestException('Tháng kết thúc phải sau tháng bắt đầu.');
    if (!(await this.prisma.project.findUnique({ where: { code: project } }))) throw new NotFoundException('Không tìm thấy dự án.');
    const last = await this.prisma.lot.aggregate({ where: { projectCode: project }, _max: { sortOrder: true } });
    const tasks = await this.prisma.scheduleTask.findMany({ where: { projectCode: project }, select: { sortOrder: true } });
    await this.prisma.$transaction(async (tx) => {
      await tx.lot.create({ data: { projectCode: project, code: dto.code, name: dto.name, scope: dto.scope ?? '', dependency: dto.dependency ?? '', startMonth: dto.startMonth, endMonth: dto.endMonth, budget: dto.budget ?? null, sortOrder: (last._max.sortOrder ?? -1) + 1 } });
      if (tasks.length) {
        const after = Math.max(...tasks.map((t) => t.sortOrder));
        const made = [];
        for (const [i, l] of lotLines(dto).entries()) made.push(await tx.scheduleTask.create({ data: { ...l, projectCode: project, sortOrder: after + 1 + i } }));
        const tender = made[0];
        // The project's own start already has its links, which the template fill leaves alone; it waits on this tender too.
        const start = await tx.scheduleTask.findFirst({ where: { projectCode: project, name: KHOI_CONG, lotCode: null, parentId: null } });
        if (start && linksOf(start).length) await tx.scheduleTask.update({ where: { id: start.id }, data: { links: [...linksOf(start), { id: tender!.id, type: 'FS', lag: 0 }] as unknown as Prisma.InputJsonValue } });
      }
    }).catch((e) => friendlyWriteError(e, { unique: `Dự án đã có gói ${dto.code}.` }));
    if (tasks.length) await this.plans.fillStandard(project, null);
    return { code: dto.code };
  }

  @Patch(':code')
  @Need('catalog.packages')
  async update(@Param('project') project: string, @Param('code') lotCode: string, @Body(body(UpdateLot)) dto: UpdateLot) {
    const cur = await this.one(project, lotCode);
    if ((dto.endMonth ?? cur.endMonth) < (dto.startMonth ?? cur.startMonth)) throw new BadRequestException('Tháng kết thúc phải sau tháng bắt đầu.');
    const { planDecidedOn, planDecisionRef, ...rest } = dto;
    if (planDecisionRef && !(planDecidedOn ?? cur.planDecidedOn)) throw new BadRequestException('Ghi ngày của quyết định phê duyệt kế hoạch lựa chọn nhà thầu.');
    await this.prisma.lot.update({
      where: { projectCode_code: { projectCode: project, code: lotCode } },
      data: { ...rest, ...(planDecisionRef !== undefined && { planDecisionRef: planDecisionRef || null }), ...(planDecidedOn !== undefined && { planDecidedOn: planDecidedOn ? new Date(planDecidedOn) : null }) },
    });
    return { ok: true };
  }

  /** Only a lot nothing has happened on yet: no contract, no start order, no figures on its plan lines. */
  @Delete(':code')
  @Need('catalog.packages')
  async remove(@Param('project') project: string, @Param('code') lotCode: string) {
    const cur = await this.one(project, lotCode);
    if (cur.startOrderedOn) throw new ConflictException('Gói đã có lệnh khởi công nên không xoá được.');
    if (await this.prisma.contract.count({ where: { projectCode: project, lotCode } })) throw new ConflictException('Gói đã có hợp đồng nên không xoá được.');
    const all = await this.prisma.scheduleTask.findMany({ where: { projectCode: project } });
    const gone = new Set(all.filter((t) => t.lotCode === lotCode && !all.some((c) => c.parentId === t.id)).map((t) => t.id));
    if (await this.prisma.progressUpdate.count({ where: { taskId: { in: [...gone] } } })) throw new ConflictException('Các việc của gói đã có số liệu tiến độ nên không xoá được.');
    const touched = all.filter((t) => !gone.has(t.id) && linksOf(t).some((k) => gone.has(k.id)));
    await this.prisma.$transaction([
      ...touched.map((t) => this.prisma.scheduleTask.update({ where: { id: t.id }, data: { links: linksOf(t).filter((k) => !gone.has(k.id)) as unknown as Prisma.InputJsonValue } })),
      this.prisma.scheduleTask.deleteMany({ where: { id: { in: [...gone] } } }),
      this.prisma.lot.delete({ where: { projectCode_code: { projectCode: project, code: lotCode } } }),
    ]);
    if (gone.size) await this.plans.recalc(project);
    return { ok: true };
  }

  private async one(project: string, lotCode: string) {
    const lot = await this.prisma.lot.findUnique({ where: { projectCode_code: { projectCode: project, code: lotCode } } });
    if (!lot) throw new NotFoundException('Không tìm thấy gói.');
    return lot;
  }
}
