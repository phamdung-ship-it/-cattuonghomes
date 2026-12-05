import { BadRequestException, Body, Controller, Delete, Get, Inject, NotFoundException, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { body, code, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsEnum, IsNumber, IsOptional, IsString, Length, Matches, Min } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard } from '../auth/auth.guard';
import { friendlyWriteError, listParam, paged, pageArgs, searchWhere, type ListQuery } from '../common/list';
import { PackageStatus } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { PACKAGE_SEQ, PROJECT_LABEL } from './codes';

const STATUSES = Object.values(PackageStatus);

class PackageFields {
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) budget?: number | null;
  @IsOptional() @IsEnum(PackageStatus) status?: PackageStatus;
}

class CreatePackage extends PackageFields {
  @IsString() workCode!: string;
  @IsString() itemCode!: string;
  /** The STT part; the code becomes DA.CT.HM.STT. */
  @Transform(code) @Matches(PACKAGE_SEQ, { message: 'Số thứ tự gói gồm chữ in hoa hoặc số, VD: 001.' }) @Length(1, 20) seq!: string;
  @Transform(trim) @IsString() @Length(1, 500) name!: string;
}

class UpdatePackage extends PackageFields {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 500) name?: string;
}

const INCLUDE = {
  work: { select: { code: true, name: true, projectCode: true, project: { select: PROJECT_LABEL } } },
  item: { select: { code: true, name: true } },
} as const;

@Controller('packages')
export class PackagesController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @UseGuards(AccessTokenGuard)
  list(@Query() q: ListQuery) {
    const where = {
      ...searchWhere(q.q),
      status: { in: listParam(q.status, STATUSES) },
      workCode: { in: q.work?.split(',') },
      itemCode: { in: q.item?.split(',') },
      work: q.project ? { projectCode: { in: q.project.split(',') } } : undefined,
    };
    return paged(
      this.prisma.package.findMany({ where, omit: { search: true }, include: INCLUDE, ...pageArgs(q, ['code', 'name', 'work.project.stage', 'budget?', 'status'], 'work.project.stage:asc', 'code') }),
      this.prisma.package.count({ where }),
    );
  }

  @Post()
  @Need('catalog.packages')
  async create(@Body(body(CreatePackage)) { seq, ...dto }: CreatePackage) {
    const [work, item] = await Promise.all([
      this.prisma.work.findUnique({ where: { code: dto.workCode } }),
      this.prisma.standardItem.findUnique({ where: { code: dto.itemCode } }),
    ]);
    if (!work?.active) throw new BadRequestException('Công trình không có hoặc đã ngưng dùng.');
    if (!item?.active) throw new BadRequestException('Hạng mục không có hoặc đã ngưng dùng.');
    const packageCode = `${work.code}.${item.code}.${seq}`;
    return this.prisma.package
      .create({ data: { ...dto, code: packageCode, search: searchText(packageCode, dto.name, work.name, item.name) }, omit: { search: true }, include: INCLUDE })
      .catch((e) => friendlyWriteError(e, { unique: `Mã gói thầu ${packageCode} đã có.` }));
  }

  @Patch(':code')
  @Need('catalog.packages')
  async update(@Param('code') packageCode: string, @Body(body(UpdatePackage)) dto: UpdatePackage) {
    const cur = await this.prisma.package.findUnique({ where: { code: packageCode }, include: INCLUDE });
    if (!cur) throw new NotFoundException('Không tìm thấy gói thầu.');
    return this.prisma.package.update({
      where: { code: packageCode },
      data: { ...dto, search: searchText(cur.code, dto.name ?? cur.name, cur.work.name, cur.item.name) },
      omit: { search: true },
      include: INCLUDE,
    });
  }

  @Delete(':code')
  @Need('catalog.packages')
  async remove(@Param('code') packageCode: string) {
    await this.prisma.package.delete({ where: { code: packageCode } })
      .catch((e) => friendlyWriteError(e, { inUse: 'Gói thầu đã được dùng nên không xoá được. Hãy chuyển sang «Đóng».' }));
    return { ok: true };
  }
}
