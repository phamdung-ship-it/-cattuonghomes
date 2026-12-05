import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { body, code, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, Length, Matches } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard } from '../auth/auth.guard';
import { boolParam, friendlyWriteError, paged, pageArgs, type ListQuery, textWhere } from '../common/list';
import { PrismaService } from '../prisma.service';

class CreateCostGroup {
  @Transform(code) @Matches(/^[A-Z]{2,4}$/, { message: 'Mã nhóm chi phí 2–4 chữ in hoa, VD: XD.' }) code!: string;
  @Transform(trim) @IsString() @Length(1, 200) name!: string;
  @IsOptional() @IsInt() sortOrder?: number;
  @IsOptional() @IsBoolean() active?: boolean;
}

class UpdateCostGroup {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 200) name?: string;
  @IsOptional() @IsInt() sortOrder?: number;
  @IsOptional() @IsBoolean() active?: boolean;
}

@Controller('cost-groups')
export class CostGroupsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @UseGuards(AccessTokenGuard)
  list(@Query() q: ListQuery) {
    const where = { active: boolParam(q.active), ...textWhere(q.q, ['code', 'name']) };
    return paged(
      this.prisma.costGroup.findMany({ where, ...pageArgs(q, ['sortOrder', 'code', 'name'], 'sortOrder:asc', 'code') }),
      this.prisma.costGroup.count({ where }),
    );
  }

  @Post()
  @Need('catalog.costGroups')
  create(@Body(body(CreateCostGroup)) dto: CreateCostGroup) {
    return this.prisma.costGroup.create({ data: dto }).catch((e) => friendlyWriteError(e, { unique: 'Mã nhóm chi phí đã có.' }));
  }

  @Patch(':code')
  @Need('catalog.costGroups')
  update(@Param('code') groupCode: string, @Body(body(UpdateCostGroup)) dto: UpdateCostGroup) {
    return this.prisma.costGroup.update({ where: { code: groupCode }, data: dto }).catch((e) => friendlyWriteError(e));
  }

  @Delete(':code')
  @Need('catalog.costGroups')
  async remove(@Param('code') groupCode: string) {
    await this.prisma.costGroup.delete({ where: { code: groupCode } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }
}
