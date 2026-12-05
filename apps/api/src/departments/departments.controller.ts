import { Body, Controller, Delete, Get, Inject, NotFoundException, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { body, code, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString, Length, Matches } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard } from '../auth/auth.guard';
import { boolParam, friendlyWriteError, paged, pageArgs, searchWhere, type ListQuery } from '../common/list';
import { PrismaService } from '../prisma.service';

class CreateDepartment {
  @Transform(code) @Matches(/^[A-Z0-9_-]{1,20}$/, { message: 'Mã phòng ban 1–20 ký tự: chữ in hoa, số, gạch.' }) code!: string;
  @Transform(trim) @IsString() @Length(1, 200) name!: string;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsBoolean() inBlock?: boolean;
}

/** The code stays fixed: seat codes such as HOME-PMO-01 carry it. */
class UpdateDepartment {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 200) name?: string;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsBoolean() inBlock?: boolean;
}

@Controller('departments')
export class DepartmentsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @UseGuards(AccessTokenGuard)
  list(@Query() q: ListQuery) {
    const where = { ...searchWhere(q.q), active: boolParam(q.active) };
    return paged(
      this.prisma.department
        .findMany({ where, omit: { search: true }, include: { _count: { select: { positions: true } } }, ...pageArgs(q, ['sortOrder', 'code', 'name'], 'sortOrder:asc', 'code') })
        .then((rows) => rows.map(({ _count, ...d }) => ({ ...d, positions: _count.positions }))),
      this.prisma.department.count({ where }),
    );
  }

  /** For pickers: a handful of departments. */
  @Get('options')
  @UseGuards(AccessTokenGuard)
  options() {
    return this.prisma.department.findMany({ where: { active: true }, select: { code: true, name: true }, orderBy: { sortOrder: 'asc' } });
  }

  @Post()
  @Need('system.positions')
  async create(@Body(body(CreateDepartment)) dto: CreateDepartment) {
    const last = await this.prisma.department.aggregate({ _max: { sortOrder: true } });
    return this.prisma.department
      .create({ data: { ...dto, sortOrder: (last._max.sortOrder ?? 0) + 1, search: searchText(dto.code, dto.name) }, omit: { search: true } })
      .catch((e) => friendlyWriteError(e, { unique: 'Mã phòng ban đã có.' }));
  }

  @Patch(':code')
  @Need('system.positions')
  async update(@Param('code') dept: string, @Body(body(UpdateDepartment)) dto: UpdateDepartment) {
    const cur = await this.prisma.department.findUnique({ where: { code: dept } });
    if (!cur) throw new NotFoundException('Không tìm thấy phòng ban.');
    return this.prisma.department.update({ where: { code: dept }, data: { ...dto, search: searchText(dept, dto.name ?? cur.name) }, omit: { search: true } });
  }

  @Delete(':code')
  @Need('system.positions')
  async remove(@Param('code') dept: string) {
    await this.prisma.department
      .delete({ where: { code: dept } })
      .catch((e) => friendlyWriteError(e, { inUse: 'Phòng ban còn vị trí nên không xoá được. Hãy chuyển các vị trí sang phòng ban khác, hoặc chuyển sang «Ngưng dùng».' }));
    return { ok: true };
  }
}
