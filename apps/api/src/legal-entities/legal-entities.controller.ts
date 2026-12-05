import { Body, Controller, Delete, Get, Inject, NotFoundException, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { body, code, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString, Length, Matches, ValidateIf } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard } from '../auth/auth.guard';
import { boolParam, friendlyWriteError, paged, pageArgs, searchWhere, type ListQuery } from '../common/list';
import { PrismaService } from '../prisma.service';

// 10 digits, or 13 for a branch, written either 0301234567001 or 0301234567-001.
const TAX_CODE = /^\d{10}(-?\d{3})?$/;
const TAX_MESSAGE = 'Mã số thuế phải có 10 hoặc 13 chữ số.';

class CreateEntity {
  @Transform(code) @Matches(/^[A-Z0-9_-]{1,20}$/, { message: 'Mã pháp nhân 1–20 ký tự: chữ in hoa, số, gạch.' }) code!: string;
  @Transform(trim) @IsString() @Length(1, 300) name!: string;
  @IsOptional() @Transform(trim) @ValidateIf((o: CreateEntity) => !!o.taxCode) @Matches(TAX_CODE, { message: TAX_MESSAGE }) taxCode?: string;
  @IsOptional() @IsBoolean() active?: boolean;
}

/** The code stays fixed: projects and documents point at it. */
class UpdateEntity {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 300) name?: string;
  @IsOptional() @Transform(trim) @ValidateIf((o: UpdateEntity) => !!o.taxCode) @Matches(TAX_CODE, { message: TAX_MESSAGE }) taxCode?: string;
  @IsOptional() @IsBoolean() active?: boolean;
}

@Controller('legal-entities')
export class LegalEntitiesController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @UseGuards(AccessTokenGuard)
  list(@Query() q: ListQuery) {
    const where = { ...searchWhere(q.q), active: boolParam(q.active) };
    return paged(
      this.prisma.legalEntity.findMany({ where, omit: { search: true }, ...pageArgs(q, ['code', 'name', 'updatedAt'], 'code:asc', 'code') }),
      this.prisma.legalEntity.count({ where }),
    );
  }

  @Post()
  @Need('system.entities', 'legal.entities')
  create(@Body(body(CreateEntity)) dto: CreateEntity) {
    return this.prisma.legalEntity
      .create({ data: { ...dto, taxCode: dto.taxCode || null, search: searchText(dto.code, dto.name, dto.taxCode) }, omit: { search: true } })
      .catch((e) => friendlyWriteError(e, { unique: 'Mã pháp nhân hoặc mã số thuế đã có.' }));
  }

  @Patch(':code')
  @Need('system.entities', 'legal.entities')
  async update(@Param('code') entityCode: string, @Body(body(UpdateEntity)) dto: UpdateEntity) {
    const cur = await this.prisma.legalEntity.findUnique({ where: { code: entityCode } });
    if (!cur) throw new NotFoundException('Không tìm thấy pháp nhân.');
    const taxCode = dto.taxCode === undefined ? cur.taxCode : dto.taxCode || null;
    return this.prisma.legalEntity
      .update({ where: { code: entityCode }, data: { ...dto, taxCode, search: searchText(cur.code, dto.name ?? cur.name, taxCode) }, omit: { search: true } })
      .catch((e) => friendlyWriteError(e, { unique: 'Mã số thuế đã có.' }));
  }

  @Delete(':code')
  @Need('system.entities', 'legal.entities')
  async remove(@Param('code') entityCode: string) {
    await this.prisma.legalEntity.delete({ where: { code: entityCode } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }
}
