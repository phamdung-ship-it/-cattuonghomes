import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { body, code, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, Length, Matches } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard } from '../auth/auth.guard';
import { boolParam, friendlyWriteError, paged, pageArgs, type ListQuery, textWhere } from '../common/list';
import { PrismaService } from '../prisma.service';

class UpdateSiteMachine {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 200) name?: string;
  // free text: picked from the screen's unit list, which offers «Khác…» for a rare one.
  @IsOptional() @Transform(trim) @IsString() @Length(1, 20) unit?: string;
  @IsOptional() @IsInt() sortOrder?: number;
  @IsOptional() @IsBoolean() active?: boolean;
}

class CreateSiteMachine {
  @Transform(code) @Matches(/^[A-Z0-9]{1,10}$/, { message: 'Mã máy 1–10 chữ in hoa hoặc số, VD: MX.' }) code!: string;
  @Transform(trim) @IsString() @Length(1, 200) name!: string;
  // free text: picked from the screen's unit list, which offers «Khác…» for a rare one.
  @IsOptional() @Transform(trim) @IsString() @Length(1, 20) unit?: string;
  @IsOptional() @IsInt() sortOrder?: number;
  @IsOptional() @IsBoolean() active?: boolean;
}

/** «Máy thi công»: the list the site log's 2.2 table picks from. */
@Controller('site-machines')
export class SiteMachinesController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @UseGuards(AccessTokenGuard)
  list(@Query() q: ListQuery) {
    const where = { active: boolParam(q.active), ...textWhere(q.q, ['code', 'name']) };
    return paged(
      this.prisma.siteMachine.findMany({ where, ...pageArgs(q, ['sortOrder', 'code', 'name'], 'sortOrder:asc', 'code') }),
      this.prisma.siteMachine.count({ where }),
    );
  }

  @Post()
  @Need('catalog.machines')
  create(@Body(body(CreateSiteMachine)) dto: CreateSiteMachine) {
    return this.prisma.siteMachine.create({ data: dto }).catch((e) => friendlyWriteError(e, { unique: 'Mã máy đã có.' }));
  }

  @Patch(':code')
  @Need('catalog.machines')
  update(@Param('code') machineCode: string, @Body(body(UpdateSiteMachine)) dto: UpdateSiteMachine) {
    return this.prisma.siteMachine.update({ where: { code: machineCode }, data: dto }).catch((e) => friendlyWriteError(e));
  }

  @Delete(':code')
  @Need('catalog.machines')
  async remove(@Param('code') machineCode: string) {
    await this.prisma.siteMachine.delete({ where: { code: machineCode } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }
}
