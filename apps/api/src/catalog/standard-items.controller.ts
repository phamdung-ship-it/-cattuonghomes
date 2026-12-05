import { Body, Controller, Delete, Get, Inject, NotFoundException, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { body, code, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString, Length, Matches } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard } from '../auth/auth.guard';
import { boolParam, friendlyWriteError, paged, pageArgs, searchWhere, type ListQuery } from '../common/list';
import { PrismaService } from '../prisma.service';
import { ITEM_CODE, PROJECT_LABEL } from './codes';

class CreateItem {
  @Transform(code) @Matches(ITEM_CODE, { message: 'Mã hạng mục 1–6 ký tự chữ in hoa hoặc số, VD: PC.' }) code!: string;
  @Transform(trim) @IsString() @Length(1, 500) name!: string;
  @IsOptional() @IsBoolean() active?: boolean;
}

class UpdateItem {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 500) name?: string;
  @IsOptional() @IsBoolean() active?: boolean;
}

@Controller('standard-items')
export class StandardItemsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @UseGuards(AccessTokenGuard)
  list(@Query() q: ListQuery) {
    const project = q.project?.split(',');
    const where = { ...searchWhere(q.q), active: boolParam(q.active), packages: project ? { some: { work: { projectCode: { in: project } } } } : undefined };
    const rows = this.prisma.standardItem
      .findMany({ where, omit: { search: true }, include: { _count: { select: { packages: true } }, packages: { select: { work: { select: { project: { select: PROJECT_LABEL } } } } } }, ...pageArgs(q, ['code', 'name'], 'code:asc', 'code') })
      // The library is shared; which projects already use an item is told by its packages.
      .then((items) => items.map(({ packages, ...i }) => ({ ...i, projects: [...new Map(packages.map((p) => [p.work.project.code, p.work.project])).values()].sort((a, b) => a.code.localeCompare(b.code)) })));
    return paged(rows, this.prisma.standardItem.count({ where }));
  }

  @Post()
  @Need('catalog.items')
  create(@Body(body(CreateItem)) dto: CreateItem) {
    return this.prisma.standardItem
      .create({ data: { ...dto, search: searchText(dto.code, dto.name) }, omit: { search: true } })
      .catch((e) => friendlyWriteError(e, { unique: 'Mã hạng mục đã có.' }));
  }

  @Patch(':code')
  @Need('catalog.items')
  async update(@Param('code') itemCode: string, @Body(body(UpdateItem)) dto: UpdateItem) {
    const cur = await this.prisma.standardItem.findUnique({ where: { code: itemCode } });
    if (!cur) throw new NotFoundException('Không tìm thấy hạng mục.');
    return this.prisma.standardItem.update({ where: { code: itemCode }, data: { ...dto, search: searchText(cur.code, dto.name ?? cur.name) }, omit: { search: true } });
  }

  @Delete(':code')
  @Need('catalog.items')
  async remove(@Param('code') itemCode: string) {
    await this.prisma.standardItem.delete({ where: { code: itemCode } })
      .catch((e) => friendlyWriteError(e, { inUse: 'Hạng mục đã có gói thầu nên không xoá được. Hãy chuyển sang «Ngưng dùng».' }));
    return { ok: true };
  }
}
