import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseIntPipe, ParseUUIDPipe, Post, Put, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateNested } from 'class-validator';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import type { Objective, Perspective } from '../generated/prisma/client';
import { DocumentReader } from '../intake/reader';
import { PrismaService } from '../prisma.service';

const PERSPECTIVES: Perspective[] = ['FINANCE', 'CUSTOMER', 'PROCESS', 'LEARNING'];
const PERSPECTIVE_LABEL: Record<Perspective, string> = { FINANCE: 'Tài chính', CUSTOMER: 'Khách hàng', PROCESS: 'Quy trình nội bộ', LEARNING: 'Học hỏi & phát triển' };
const DIRECTOR = 'HOME-BOD-01';
const sorted = (months?: number[]) => [...(months ?? [])].sort((a, b) => a - b);

class CreateObjective {
  @IsInt() @Min(2020) @Max(2100) year!: number;
  @IsOptional() @IsIn(PERSPECTIVES) perspective?: Perspective;
  @Transform(trim) @IsString() @Length(2, 500) title!: string;
  @IsOptional() @IsString() departmentCode?: string | null;
  @IsOptional() @IsUUID() parentId?: string | null;
  @IsOptional() @IsArray() @ArrayUnique() @IsInt({ each: true }) @Min(1, { each: true }) @Max(12, { each: true }) months?: number[];
  /** Company objective only: the departments that take it on. */
  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(40) @IsString({ each: true }) departments?: string[];
}
class UpdateObjective {
  @Transform(trim) @IsString() @Length(2, 500) title!: string;
  @IsOptional() @IsIn(PERSPECTIVES) perspective?: Perspective;
  @IsOptional() @IsArray() @ArrayUnique() @IsInt({ each: true }) @Min(1, { each: true }) @Max(12, { each: true }) months?: number[];
  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(40) @IsString({ each: true }) departments?: string[];
}
class KeyResult {
  @IsUUID() parentId!: string;
  @Transform(trim) @IsString() @Length(2, 500) title!: string;
}
class AcceptDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(40) @ValidateNested({ each: true }) @Type(() => KeyResult) items!: KeyResult[];
}

/**
 * L17: the Khối that runs no KPI set — company year objectives on the four BSC fronts, each cascaded into department
 * objectives (key results) that the monthly plans then pick from.
 */
@Controller('ops/objectives')
@UseGuards(AccessTokenGuard)
export class ObjectiveController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(DocumentReader) private readonly reader: DocumentReader,
  ) {}

  @Get(':year')
  async list(@Param('year', ParseIntPipe) year: number, @Req() req: AuthedRequest) {
    const [objectives, departments, own] = await Promise.all([
      this.prisma.objective.findMany({ where: { year }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }),
      this.prisma.department.findMany({ where: { active: true, inBlock: true, code: { not: 'BOD' } }, orderBy: { sortOrder: 'asc' }, select: { code: true, name: true } }),
      this.ownDepartments(req),
    ]);
    const all = this.oversees(req);
    return {
      year, objectives, departments,
      canEditCompany: all,
      canEditDepartments: all ? departments.map((d) => d.code) : own,
      aiReady: this.reader.configured(),
    };
  }

  @Post()
  async create(@Body(body(CreateObjective)) dto: CreateObjective, @Req() req: AuthedRequest) {
    const dept = dto.departmentCode || null;
    await this.guard(dept, req);
    let perspective = dto.perspective;
    if (dept) {
      const parent = await this.companyObjective(dto.parentId, dto.year);
      perspective = parent.perspective;
    } else if (dto.parentId) throw new BadRequestException('Mục tiêu công ty không thuộc mục tiêu nào khác.');
    if (!perspective) throw new BadRequestException('Chọn mặt trận BSC.');
    if (dept && dto.departments?.length) throw new BadRequestException('Chỉ mục tiêu công ty mới chọn phòng nhận.');
    const n = await this.prisma.objective.count({ where: { year: dto.year, departmentCode: dept } });
    const created = await this.prisma.objective.create({ data: { year: dto.year, perspective, departmentCode: dept, parentId: dept ? dto.parentId! : null, title: dto.title, months: sorted(dto.months), sortOrder: n } });
    if (!dept && dto.departments) await this.handTo(created, dto.departments);
    return created;
  }

  @Put(':id')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(UpdateObjective)) dto: UpdateObjective, @Req() req: AuthedRequest) {
    const o = await this.one(id, req);
    // A department objective keeps the front of the company objective it serves.
    const perspective = o.departmentCode ? o.perspective : dto.perspective ?? o.perspective;
    if (!o.departmentCode && perspective !== o.perspective) await this.prisma.objective.updateMany({ where: { parentId: id }, data: { perspective } });
    if (o.departmentCode && dto.departments?.length) throw new BadRequestException('Chỉ mục tiêu công ty mới chọn phòng nhận.');
    // Departments that never set their own months follow the company objective's.
    if (!o.departmentCode && dto.months) await this.prisma.objective.updateMany({ where: { parentId: id, months: { equals: o.months } }, data: { months: sorted(dto.months) } });
    const saved = await this.prisma.objective.update({ where: { id }, data: { title: dto.title, perspective, ...(dto.months ? { months: sorted(dto.months) } : {}) } });
    if (!o.departmentCode && dto.departments) await this.handTo(saved, dto.departments);
    return saved;
  }

  /**
   * L63: the departments picked on a company objective receive it as a department objective with the same title and
   * months; a department taken off the list loses the objectives it held under this one.
   */
  private async handTo(parent: Objective, departments: string[]) {
    const known = new Set((await this.prisma.department.findMany({ where: { code: { in: departments }, active: true, inBlock: true }, select: { code: true } })).map((d) => d.code));
    const unknown = departments.find((d) => !known.has(d));
    if (unknown) throw new BadRequestException(`Không có phòng ${unknown}.`);
    const held = new Set((await this.prisma.objective.findMany({ where: { parentId: parent.id }, select: { departmentCode: true } })).map((k) => k.departmentCode!));
    await this.prisma.$transaction([
      this.prisma.objective.deleteMany({ where: { parentId: parent.id, departmentCode: { notIn: departments } } }),
      this.prisma.objective.createMany({ data: departments.filter((d) => !held.has(d)).map((d) => ({ year: parent.year, departmentCode: d, parentId: parent.id, perspective: parent.perspective, title: parent.title, months: parent.months, sortOrder: 0 })) }),
    ]);
  }

  @Delete(':id')
  async remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.one(id, req);
    await this.prisma.objective.delete({ where: { id } });
    return { ok: true };
  }

  /** Drafts key results for one department from the company objectives and the department's seats and duties; nothing is saved. */
  @Post(':year/:dept/ai')
  @HttpCode(200)
  async suggest(@Param('year', ParseIntPipe) year: number, @Param('dept') dept: string, @Req() req: AuthedRequest) {
    await this.guard(dept, req);
    if (!this.reader.configured()) throw new ConflictException('Chưa cấu hình dịch vụ AI.');
    const department = await this.prisma.department.findUnique({ where: { code: dept } });
    if (!department) throw new NotFoundException('Không có phòng này.');
    const [company, mine, seats, plan] = await Promise.all([
      this.prisma.objective.findMany({ where: { year, departmentCode: null }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.objective.findMany({ where: { year, departmentCode: dept }, select: { title: true } }),
      this.prisma.position.findMany({ where: { department: dept, active: true }, select: { title: true, jd: true } }),
      this.prisma.deptPlan.findUnique({ where: { departmentCode_year: { departmentCode: dept, year } }, include: { actions: { select: { title: true } } } }),
    ]);
    if (!company.length) throw new BadRequestException(`Năm ${year} chưa có mục tiêu công ty. Lập mục tiêu năm trước.`);
    // With no duties written the model can only guess, and its guesses change on every click.
    if (!seats.some((s) => String((s.jd as { duties?: unknown }).duties ?? '').trim().length > 20)) throw new BadRequestException(`${department.name} chưa có mô tả nhiệm vụ của vị trí nào. Nhập nhiệm vụ của vị trí ở Đào tạo › Khung năng lực rồi gợi ý lại.`);
    const duties = seats.map((s) => `- ${s.title}: ${String((s.jd as { duties?: unknown }).duties ?? '').replace(/\s+/g, ' ').slice(0, 600)}`);
    const facts = [
      `Phòng: ${department.name}. Năm tài chính ${year}.`,
      plan?.mission ? `Sứ mệnh phòng: ${plan.mission}` : '',
      'Danh mục công việc của phòng (vị trí: nhiệm vụ):',
      ...duties,
      ...(plan?.actions.length ? ['Việc trong kế hoạch năm của phòng:', ...plan.actions.map((a) => `- ${a.title}`)] : []),
      ...(mine.length ? ['Mục tiêu phòng đã có (không lặp lại):', ...mine.map((m) => `- ${m.title}`)] : []),
      'Mục tiêu năm của công ty:',
      ...company.map((o, i) => `o${i}. [${PERSPECTIVE_LABEL[o.perspective]}] ${o.title}`),
    ].filter(Boolean).join('\n');
    const answer = await this.reader.brief({
      sharp: true,
      job: `Propose this department's key results for the year, in Vietnamese, so the head can edit them into department objectives. The company sets no KPI weights; each key result is one short line with a target you propose and the head will adjust (a number, a percent or a deadline in the year, e.g. «Thu đủ 95% công nợ đến hạn mỗi tháng»), not a restated duty, and only where the department's duties really contribute.`,
      facts,
      sections: company.map((o, i) => ({ key: `o${i}`, ask: `0 to 3 key results of the department for company objective o${i}, one per line, no numbering; empty if the department's duties do not contribute or its existing objectives already cover it.`, list: true })),
    });
    return {
      items: company.flatMap((o, i) => (answer[`o${i}`] ?? '').split('\n').map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()).filter((t) => t.length >= 2).map((title) => ({ parentId: o.id, title: title.slice(0, 500) }))),
    };
  }

  /** The head keeps the key results worth keeping; they become the department's objectives for the year. */
  @Post(':year/:dept/accept')
  async accept(@Param('year', ParseIntPipe) year: number, @Param('dept') dept: string, @Body(body(AcceptDto)) dto: AcceptDto, @Req() req: AuthedRequest) {
    await this.guard(dept, req);
    if (!(await this.prisma.department.findUnique({ where: { code: dept } }))) throw new NotFoundException('Không có phòng này.');
    const parents = new Map((await this.prisma.objective.findMany({ where: { id: { in: dto.items.map((i) => i.parentId) }, year, departmentCode: null } })).map((p) => [p.id, p]));
    if (dto.items.some((i) => !parents.has(i.parentId))) throw new BadRequestException('Kết quả then chốt phải thuộc một mục tiêu công ty của năm.');
    const n = await this.prisma.objective.count({ where: { year, departmentCode: dept } });
    await this.prisma.objective.createMany({ data: dto.items.map((i, k) => ({ year, departmentCode: dept, parentId: i.parentId, perspective: parents.get(i.parentId)!.perspective, title: i.title, sortOrder: n + k })) });
    return { created: dto.items.length };
  }

  private async companyObjective(id: string | null | undefined, year: number) {
    const parent = id ? await this.prisma.objective.findFirst({ where: { id, year, departmentCode: null } }) : null;
    if (!parent) throw new BadRequestException('Mục tiêu phòng phải thuộc một mục tiêu công ty của năm.');
    return parent;
  }

  private async one(id: string, req: AuthedRequest) {
    const o = await this.prisma.objective.findUnique({ where: { id } });
    if (!o) throw new NotFoundException('Không có mục tiêu này.');
    await this.guard(o.departmentCode, req);
    return o;
  }

  private oversees(req: AuthedRequest) {
    return can(req.auth, 'ops.bsc') || req.auth.positions.includes(DIRECTOR);
  }

  /** Company objectives: the BSC owner and the Khối director; a department's: those two and its head. */
  private async guard(dept: string | null, req: AuthedRequest) {
    if (this.oversees(req)) return;
    if (dept && (await this.ownDepartments(req)).includes(dept)) return;
    throw new ForbiddenException(dept ? 'Chỉ trưởng phòng sửa mục tiêu của phòng.' : 'Chỉ người phụ trách BSC lập mục tiêu công ty.');
  }

  private async ownDepartments(req: AuthedRequest) {
    if (!req.auth.positions.length) return [];
    return (await this.prisma.position.findMany({ where: { code: { in: req.auth.positions }, level: 'L2' }, select: { department: true } })).map((p) => p.department);
  }
}
