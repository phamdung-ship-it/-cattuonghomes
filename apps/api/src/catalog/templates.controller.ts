import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { body, fold, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Length, Max, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard } from '../auth/auth.guard';
import type { Prisma, PrismaClient, ScheduleTrack } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { snapshot } from '../schedule/plant';
import { DEFAULT_TEMPLATE, defaultLines, seedTemplates, TRACKS, type TemplateLine, type TemplateLot } from '../schedule/template';

class LineDto {
  @Transform(trim) @IsString() @Length(1, 40) key!: string;
  @Transform(trim) @IsString() @Length(1, 300) name!: string;
  @IsIn(TRACKS) track!: ScheduleTrack;
  @IsOptional() @IsString() owner!: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(5000) days!: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(240) startMonth!: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(240) endMonth!: number | null;
  @IsArray() @IsString({ each: true }) after!: string[];
  @IsBoolean() milestone!: boolean;
  @IsOptional() @IsString() lot!: string | null;
  @IsOptional() @IsString() parent!: string | null;
  @IsOptional() @IsString() @Length(0, 500) condition!: string | null;
}
class LotDto {
  @Transform(trim) @IsString() @Length(1, 10) code!: string;
  @Transform(trim) @IsString() @Length(1, 300) name!: string;
  @IsOptional() @IsString() @Length(0, 500) scope!: string;
  @IsInt() @Min(1) @Max(240) startMonth!: number;
  @IsInt() @Min(1) @Max(240) endMonth!: number;
}
class TemplateFields {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 200) name?: string;
  @IsOptional() @IsInt() @Min(1) @Max(240) months?: number | null;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(2000) @ValidateNested({ each: true }) @Type(() => LineDto) lines?: LineDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => LotDto) lots?: LotDto[];
}
class CreateTemplate extends TemplateFields {
  @Transform(trim) @IsString() @Length(1, 200) declare name: string;
  /** Start from a copy of this template; empty starts blank. */
  @IsOptional() @IsString() copyOf?: string;
  /** Or from the plan of this project. */
  @IsOptional() @IsString() fromProject?: string;
}

/** The delivered template exists as a row, so it is listed and edited like any other. */
export { seedTemplates };

/** Keys unique, links and parents pointing at lines that exist, no line inside itself, lots named once. */
function check(lines: TemplateLine[], lots: TemplateLot[]) {
  const keys = new Set<string>();
  for (const l of lines) {
    if (keys.has(l.key)) throw new BadRequestException(`Mã dòng «${l.key}» bị trùng.`);
    keys.add(l.key);
  }
  const codes = new Set(lots.map((l) => l.code));
  if (codes.size !== lots.length) throw new BadRequestException('Mã gói trong khuôn bị trùng.');
  for (const l of lots) if (l.endMonth < l.startMonth) throw new BadRequestException(`Gói ${l.code}: tháng kết thúc phải sau tháng bắt đầu.`);
  const byKey = new Map(lines.map((l) => [l.key, l]));
  for (const l of lines) {
    const missing = l.after.find((k) => !keys.has(k));
    if (missing) throw new BadRequestException(`Dòng «${l.name}» chờ dòng «${missing}» không có trong khuôn.`);
    if (l.parent && !keys.has(l.parent)) throw new BadRequestException(`Dòng «${l.name}» nằm dưới dòng «${l.parent}» không có trong khuôn.`);
    if (l.lot && !codes.has(l.lot)) throw new BadRequestException(`Dòng «${l.name}» thuộc gói ${l.lot} không có trong khuôn.`);
    if (l.startMonth && l.endMonth && l.endMonth < l.startMonth) throw new BadRequestException(`Dòng «${l.name}»: tháng kết thúc phải sau tháng bắt đầu.`);
    for (let p = l.parent, n = 0; p; p = byKey.get(p)?.parent ?? null, n++) if (p === l.key || n > lines.length) throw new BadRequestException(`Dòng «${l.name}» không thể nằm trong chính nó.`);
  }
}

const norm = (l: LineDto): TemplateLine => ({ ...l, owner: l.owner || null, days: l.days ?? null, startMonth: l.startMonth ?? null, endMonth: l.endMonth ?? null, lot: l.lot || null, parent: l.parent || null, condition: l.condition || null });

/** DA-02 / spec 15.3: templates the Khối keeps itself; «tạo dự án từ khuôn» lays one down. */
@Controller('templates')
export class TemplatesController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @UseGuards(AccessTokenGuard)
  async list() {
    await seedTemplates(this.prisma);
    const [rows, used] = await Promise.all([
      this.prisma.projectTemplate.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }),
      this.prisma.project.findMany({ where: { templateCode: { not: null } }, select: { code: true, templateCode: true }, orderBy: { code: 'asc' } }),
    ]);
    const usedBy = (code: string) => used.filter((u) => u.templateCode === code).map((u) => u.code);
    return rows.map((t) => {
      const lines = t.lines as unknown as TemplateLine[];
      const lots = t.lots as unknown as TemplateLot[];
      return {
        code: t.code, name: t.name, months: t.months, source: t.source, active: t.active, projects: usedBy(t.code).length, projectCodes: usedBy(t.code),
        lines: lines.length, milestones: lines.filter((l) => l.milestone).length, lots: lots.map((l) => ({ code: l.code, name: l.name })),
        tracks: Object.fromEntries(TRACKS.map((tr) => [tr, lines.filter((l) => l.track === tr).length]).filter(([, n]) => n)),
      };
    });
  }

  @Get(':code')
  @UseGuards(AccessTokenGuard)
  async one(@Param('code') code: string) {
    const t = await this.prisma.projectTemplate.findUnique({ where: { code } });
    if (!t) throw new NotFoundException('Không tìm thấy khuôn.');
    return { ...t, projects: await this.prisma.project.count({ where: { templateCode: code } }) };
  }

  @Post()
  @Need('catalog.projects')
  async create(@Body(body(CreateTemplate)) dto: CreateTemplate) {
    let lines = (dto.lines ?? []).map(norm), lots: TemplateLot[] = dto.lots ?? [], months = dto.months ?? null, source = '';
    if (dto.copyOf) {
      const from = await this.prisma.projectTemplate.findUnique({ where: { code: dto.copyOf } });
      if (!from) throw new NotFoundException('Không tìm thấy khuôn để sao chép.');
      ({ months } = from);
      lines = from.lines as unknown as TemplateLine[];
      lots = from.lots as unknown as TemplateLot[];
      source = `Sao chép từ khuôn «${from.name}»`;
    } else if (dto.fromProject) {
      const p = await this.prisma.project.findUnique({ where: { code: dto.fromProject }, select: { code: true, name: true, displayName: true } });
      if (!p) throw new NotFoundException('Không tìm thấy dự án.');
      const s = await snapshot(this.prisma, p.code);
      if (!s.lines.length) throw new BadRequestException('Dự án này chưa có kế hoạch để làm khuôn.');
      ({ lines, lots, months } = s);
      source = `Kế hoạch dự án ${p.code} ${p.displayName ?? p.name}`;
    }
    check(lines, lots);
    const base = fold(dto.name).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'khuon';
    let code = base;
    for (let n = 2; await this.prisma.projectTemplate.findUnique({ where: { code } }); n++) code = `${base}-${n}`;
    const last = await this.prisma.projectTemplate.aggregate({ _max: { sortOrder: true } });
    await this.prisma.projectTemplate.create({ data: { code, name: dto.name, months, source, lines: lines as unknown as Prisma.InputJsonValue, lots: lots as unknown as Prisma.InputJsonValue, sortOrder: (last._max.sortOrder ?? 0) + 1 } });
    return { code };
  }

  @Patch(':code')
  @Need('catalog.projects')
  async update(@Param('code') code: string, @Body(body(TemplateFields)) dto: TemplateFields) {
    const t = await this.prisma.projectTemplate.findUnique({ where: { code } });
    if (!t) throw new NotFoundException('Không tìm thấy khuôn.');
    const lines = dto.lines ? dto.lines.map(norm) : (t.lines as unknown as TemplateLine[]);
    const lots = dto.lots ?? (t.lots as unknown as TemplateLot[]);
    check(lines, lots);
    await this.prisma.projectTemplate.update({
      where: { code },
      data: { ...(dto.name && { name: dto.name }), ...(dto.months !== undefined && { months: dto.months }), ...(dto.active !== undefined && { active: dto.active }), lines: lines as unknown as Prisma.InputJsonValue, lots: lots as unknown as Prisma.InputJsonValue },
    });
    return { ok: true };
  }

  @Delete(':code')
  @Need('catalog.projects')
  async remove(@Param('code') code: string) {
    if (code === DEFAULT_TEMPLATE.code) throw new ConflictException('Khuôn giao kèm đặc tả không xoá được; có thể ngưng dùng.');
    const used = await this.prisma.project.count({ where: { templateCode: code } });
    if (used) throw new ConflictException(`Khuôn đã dùng cho ${used} dự án; hãy ngưng dùng thay vì xoá.`);
    await this.prisma.projectTemplate.delete({ where: { code } }).catch(() => { throw new NotFoundException('Không tìm thấy khuôn.'); });
    return { ok: true };
  }
}
