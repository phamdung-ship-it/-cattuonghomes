import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { body, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, Length, Matches } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard } from '../auth/auth.guard';
import { boolParam, friendlyWriteError, paged, pageArgs, searchWhere, type ListQuery } from '../common/list';
import { PrismaService } from '../prisma.service';

class UpdateCostCode {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 300) name?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) shortName?: string;
  @IsOptional() @IsString() @Length(0, 20) parentCode?: string | null;
  @IsOptional() @IsBoolean() inTmdt?: boolean;
  @IsOptional() @IsInt() sortOrder?: number;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
}

class CreateCostCode extends UpdateCostCode {
  @Transform(trim) @Matches(/^CP\d(\.\d{2})?$/, { message: 'Mã chi phí dạng CP1 hoặc CP1.01.' }) code!: string;
  @Transform(trim) @IsString() @Length(1, 300) declare name: string;
}

/** MD-09: the cost codes of the Khối, two levels; the child code starts with its parent's. */
@Controller('cost-codes')
export class CostCodesController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @UseGuards(AccessTokenGuard)
  list(@Query() q: ListQuery) {
    const where = { active: boolParam(q.active), ...(q.level && { level: Number(q.level) }), ...(q.parent && { parentCode: q.parent }), ...searchWhere(q.q) };
    return paged(this.prisma.costCode.findMany({ where, ...pageArgs(q, ['sortOrder', 'code', 'name'], 'sortOrder:asc', 'code') }), this.prisma.costCode.count({ where }));
  }

  @Post()
  @Need('catalog.costGroups')
  async create(@Body(body(CreateCostCode)) dto: CreateCostCode) {
    const parentCode = dto.code.includes('.') ? dto.code.split('.')[0]! : null;
    if (parentCode && !(await this.prisma.costCode.findUnique({ where: { code: parentCode } }))) throw new BadRequestException(`Chưa có mã cha ${parentCode}.`);
    return this.prisma.costCode.create({ data: { ...dto, parentCode, level: parentCode ? 2 : 1, search: searchText(dto.code, dto.name, dto.shortName) } })
      .catch((e) => friendlyWriteError(e, { unique: 'Mã chi phí đã có.' }));
  }

  @Patch(':code')
  @Need('catalog.costGroups')
  async update(@Param('code') code: string, @Body(body(UpdateCostCode)) dto: UpdateCostCode) {
    const cur = await this.prisma.costCode.findUnique({ where: { code } });
    if (!cur) throw new BadRequestException('Không tìm thấy mã chi phí.');
    const { parentCode: _ignored, ...rest } = dto;
    return this.prisma.costCode.update({ where: { code }, data: { ...rest, search: searchText(code, dto.name ?? cur.name, dto.shortName ?? cur.shortName) } }).catch((e) => friendlyWriteError(e));
  }

  @Delete(':code')
  @Need('catalog.costGroups')
  async remove(@Param('code') code: string) {
    const used = await this.prisma.contract.count({ where: { costCode: code } }) + await this.prisma.costCode.count({ where: { parentCode: code } });
    if (used) throw new ConflictException('Mã chi phí đang được hợp đồng hoặc mã con dùng; chuyển sang «Ngưng dùng».');
    await this.prisma.costCode.delete({ where: { code } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }
}
