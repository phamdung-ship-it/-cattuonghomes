import { Body, Controller, Delete, Get, Inject, NotFoundException, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { body, code, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsOptional, IsString, Length, Matches } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard } from '../auth/auth.guard';
import { boolParam, friendlyWriteError, paged, pageArgs, searchWhere, type ListQuery } from '../common/list';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { linksOf, ScheduleService } from '../schedule/schedule.service';
import { CONSTRUCTION_OWNER, KHOI_CONG, NGHIEM_THU } from '../schedule/template';
import { PROJECT_CODE, PROJECT_LABEL, WORK_KINDS, WORK_PART } from './codes';

const KINDS = Object.keys(WORK_KINDS);

class WorkFields {
  @IsOptional() @IsIn([...KINDS, null], { message: 'Loại công trình không có trong danh sách.' }) kind?: string | null;
  @IsOptional() @IsDateString({ strict: true }) startsOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) endsOn?: string | null;
  @IsOptional() @IsBoolean() active?: boolean;
}

class CreateWork extends WorkFields {
  @Matches(PROJECT_CODE) projectCode!: string;
  /** The CT part; the code becomes DA.CT. */
  @Transform(code) @Matches(WORK_PART, { message: 'Mã công trình 1–6 ký tự chữ in hoa hoặc số, VD: 03 hoặc TV.' }) part!: string;
  @Transform(trim) @IsString() @Length(1, 500) name!: string;
}

class UpdateWork extends WorkFields {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 500) name?: string;
}

const day = (v?: string | null) => (v ? new Date(v.slice(0, 10)) : v);
const INCLUDE = { project: { select: PROJECT_LABEL }, _count: { select: { packages: true } } } as const;

@Controller('works')
export class WorksController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ScheduleService) private readonly plans: ScheduleService,
  ) {}

  @Get()
  @UseGuards(AccessTokenGuard)
  list(@Query() q: ListQuery) {
    const where = { ...searchWhere(q.q), active: boolParam(q.active), projectCode: { in: q.project?.split(',') }, kind: { in: q.kind?.split(',') } };
    return paged(
      this.prisma.work.findMany({ where, omit: { search: true }, include: INCLUDE, ...pageArgs(q, ['code', 'name', 'project.stage', 'startsOn?'], 'project.stage:asc', 'code') }),
      this.prisma.work.count({ where }),
    );
  }

  @Post()
  @Need('catalog.projects')
  async create(@Body(body(CreateWork)) { part, ...dto }: CreateWork) {
    const workCode = `${dto.projectCode}.${part}`;
    const made = await this.prisma.work
      .create({ data: { ...dto, code: workCode, startsOn: day(dto.startsOn), endsOn: day(dto.endsOn), search: searchText(workCode, dto.name) }, omit: { search: true }, include: INCLUDE })
      .catch((e) => friendlyWriteError(e, { unique: `Mã công trình ${workCode} đã có.`, inUse: 'Không tìm thấy dự án.' }));
    await this.addToPlan(made.projectCode, made.code, made.name);
    return made;
  }

  /**
   * A building added once the plan is laid down from the delivered template gets its construction line, after
   * «Khởi công», and handover waits for it too, as if it had been there when the plan was made.
   */
  private async addToPlan(project: string, workCode: string, name: string) {
    const tasks = await this.prisma.scheduleTask.findMany({ where: { projectCode: project } });
    const start = tasks.find((t) => t.name === KHOI_CONG && !t.lotCode && !t.parentId);
    if (!start) return;
    const line = await this.prisma.scheduleTask.create({ data: { projectCode: project, track: 'CONSTRUCTION', name, workCode, ownerPosition: CONSTRUCTION_OWNER, sortOrder: Math.max(...tasks.map((t) => t.sortOrder)) + 1 } });
    const handover = tasks.find((t) => t.name === NGHIEM_THU && !t.parentId);
    if (handover && linksOf(handover).length) await this.prisma.scheduleTask.update({ where: { id: handover.id }, data: { links: [...linksOf(handover), { id: line.id, type: 'FS', lag: 0 }] as unknown as Prisma.InputJsonValue } });
    await this.plans.fillStandard(project, null);
  }

  @Patch(':code')
  @Need('catalog.projects')
  async update(@Param('code') workCode: string, @Body(body(UpdateWork)) dto: UpdateWork) {
    const cur = await this.prisma.work.findUnique({ where: { code: workCode } });
    if (!cur) throw new NotFoundException('Không tìm thấy công trình.');
    return this.prisma.work.update({
      where: { code: workCode },
      data: { ...dto, startsOn: day(dto.startsOn), endsOn: day(dto.endsOn), search: searchText(cur.code, dto.name ?? cur.name) },
      omit: { search: true },
      include: INCLUDE,
    });
  }

  @Delete(':code')
  @Need('catalog.projects')
  async remove(@Param('code') workCode: string) {
    await this.prisma.work.delete({ where: { code: workCode } })
      .catch((e) => friendlyWriteError(e, { inUse: 'Công trình đã có gói thầu nên không xoá được. Hãy chuyển sang «Ngưng dùng».' }));
    return { ok: true };
  }
}
