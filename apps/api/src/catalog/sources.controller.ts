import { Body, ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import type { PrismaClient } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';

class CreateValue {
  @IsString() @Length(1, 20) projectCode!: string;
  @Transform(trim) @IsString() @Length(1, 120) field!: string;
  @Transform(trim) @IsString() @Length(1, 1000) value!: string;
  @Transform(trim) @IsString() @Length(1, 300) source!: string;
  @IsOptional() @IsDateString({ strict: true }) effectiveOn?: string | null;
  @IsOptional() @IsUUID() documentId?: string | null;
}
class ChooseDto {
  @Transform(lines) @IsString() @Length(1, 2000) basis!: string;
}

/** «3.862 tỷ», «2.700 tỷ (dự kiến)» or plain digits as whole đồng; anything else is not a sum. */
export function moneyText(v: string): string | null {
  const m = /^([\d.,]+)\s*(tỷ|triệu)?/i.exec(v.trim());
  if (!m) return null;
  const n = Number(m[1]!.replace(/\./g, '').replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return null;
  const unit = m[2]?.toLowerCase() === 'tỷ' ? 1e9 : m[2]?.toLowerCase() === 'triệu' ? 1e6 : 1;
  return BigInt(Math.round(n * unit)).toString();
}

/** Spec 13.5: where the Đại Hưng Phát papers disagree, loaded so PMO-01 settles each field once. */
export const DHP_SOURCES: [field: string, source: string, value: string][] = [
  ['Tổng mức đầu tư', 'Concept DHP (2022–2023)', '2.700 tỷ (dự kiến)'], ['Tổng mức đầu tư', 'Bảng tổng hợp thông tin dự án', '2.300 tỷ (dự tính)'], ['Tổng mức đầu tư', 'Đề xuất dự án và kế hoạch hiện tại', '3.862 tỷ'],
  ['Chủ đầu tư', 'Concept DHP (2022–2023)', 'Liên danh Đại Hưng Phát – Thành Đông'], ['Chủ đầu tư', 'Đề xuất dự án và kế hoạch hiện tại', 'CTCP Đầu tư và Xây dựng Đại Hưng Phát'],
  ['Địa điểm', 'Concept DHP (2022–2023)', 'Xã Thụy Hòa, huyện Yên Phong'], ['Địa điểm', 'Bảng tổng hợp thông tin dự án', 'Thôn Lạc Nhuế, xã Thụy Hòa'], ['Địa điểm', 'Đề xuất dự án và kế hoạch hiện tại', 'Xã Tam Đa'],
  ['Tư vấn thiết kế cơ sở', 'Concept DHP (2022–2023)', 'Ailand (liên danh Ailand – Đại Nam)'], ['Tư vấn thiết kế cơ sở', 'Đề xuất dự án và kế hoạch hiện tại', 'IBST theo biên bản 22/07/2025'],
  ['Số tầng căn hộ', 'Bảng tổng hợp thông tin dự án', 'Tầng 3–21, tức 19 tầng ở'], ['Số tầng căn hộ', 'Đề xuất dự án và kế hoạch hiện tại', '21 tầng'],
  ['Sàn thương mại', 'Bảng tổng hợp thông tin dự án', '4.012 m² trên 2.006 m² đất'], ['Sàn thương mại', 'Đề xuất dự án và kế hoạch hiện tại', 'Concept nội thất vẽ 5 tầng'],
];

export async function seedSources(prisma: Pick<PrismaClient, 'sourceValue'>, project: string, rows: typeof DHP_SOURCES): Promise<number> {
  if (await prisma.sourceValue.count({ where: { projectCode: project } })) return 0;
  return (await prisma.sourceValue.createMany({ data: rows.map(([field, source, value]) => ({ projectCode: project, field, source, value })) })).count;
}

/** BD-08: the places papers disagree on a master-data field, each value kept with its source and date until one is chosen. */
@Controller('source-values')
export class SourcesController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @UseGuards(AccessTokenGuard)
  async list(@Query('project') project: string) {
    const rows = await this.prisma.sourceValue.findMany({ where: { projectCode: project ?? '' }, orderBy: [{ field: 'asc' }, { createdAt: 'asc' }] });
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.chosenById).filter((x): x is string => !!x) } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const fields = [...new Set(rows.map((r) => r.field))].map((field) => {
      const values = rows.filter((r) => r.field === field).map((r) => ({ id: r.id, value: r.value, source: r.source, effectiveOn: day(r.effectiveOn), documentId: r.documentId, chosen: r.chosen, basis: r.basis, chosenBy: r.chosenById ? people.get(r.chosenById) ?? '' : null, chosenAt: r.chosenAt }));
      const distinct = new Set(values.map((v) => v.value.trim().toLowerCase())).size;
      return { field, values, chosen: values.find((v) => v.chosen) ?? null, conflict: distinct > 1 && !values.some((v) => v.chosen) };
    });
    return fields.sort((a, b) => Number(b.conflict) - Number(a.conflict));
  }

  @Post()
  @Need('pm.plan.edit')
  async create(@Body(body(CreateValue)) dto: CreateValue, @Req() req: AuthedRequest) {
    return this.prisma.sourceValue.create({ data: { ...dto, effectiveOn: dto.effectiveOn ? new Date(dto.effectiveOn) : null, documentId: dto.documentId || null, createdById: req.auth.sub } });
  }

  @Delete(':id')
  @Need('pm.plan.edit')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const cur = await this.find(id);
    if (cur.chosen) throw new ConflictException('Giá trị đã được chọn; chọn giá trị khác trước khi xoá.');
    await this.prisma.sourceValue.delete({ where: { id } });
    return { ok: true };
  }

  /** The value taken as true, with its basis, logged as a master-data change; a sum also becomes the project's figure. */
  @Post(':id/choose')
  @Need('pm.plan.edit')
  async choose(@Param('id', ParseUUIDPipe) id: string, @Body(body(ChooseDto)) dto: ChooseDto, @Req() req: AuthedRequest) {
    const cur = await this.find(id);
    const before = await this.prisma.sourceValue.findFirst({ where: { projectCode: cur.projectCode, field: cur.field, chosen: true } });
    return this.prisma.$transaction(async (tx) => {
      await tx.sourceValue.updateMany({ where: { projectCode: cur.projectCode, field: cur.field, chosen: true }, data: { chosen: false } });
      const saved = await tx.sourceValue.update({ where: { id }, data: { chosen: true, basis: dto.basis, chosenById: req.auth.sub, chosenAt: new Date() } });
      await tx.masterChange.create({ data: { projectCode: cur.projectCode, tableCode: 'MD-01', field: cur.field, before: before?.value ?? null, after: cur.value, reason: `${dto.basis} (nguồn: ${cur.source})`, byId: req.auth.sub } });
      const sum = cur.field === 'Tổng mức đầu tư' ? moneyText(cur.value) : null;
      if (sum) await tx.project.update({ where: { code: cur.projectCode }, data: { totalInvestment: sum } });
      return saved;
    });
  }

  private async find(id: string) {
    const cur = await this.prisma.sourceValue.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy giá trị.');
    return cur;
  }
}
