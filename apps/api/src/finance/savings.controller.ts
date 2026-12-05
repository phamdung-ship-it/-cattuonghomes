import { BadRequestException, Body, Controller, Delete, Get, Inject, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsNumberString, IsOptional, IsString, Length, Matches } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError, pageArgs, paged, searchWhere, type ListQuery } from '../common/list';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';

class BookFields {
  @IsOptional() @IsString() @Length(1, 20) entityCode?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 80) bookNo?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 200) bank?: string;
  @IsOptional() @IsDateString({ strict: true }) depositOn?: string;
  @IsOptional() @IsDateString({ strict: true }) maturesOn?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) amount?: string;
  @IsOptional() @Matches(/^\d{1,3}(\.\d{1,3})?$/, { message: 'Lãi suất là số %/năm, VD: 5.5' }) rate?: string;
  @IsOptional() @IsDateString({ strict: true }) settledOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
}

class CreateBook extends BookFields {
  @IsString() @Length(1, 20) declare entityCode: string;
  @Transform(trim) @IsString() @Length(1, 80) declare bookNo: string;
  @Transform(trim) @IsString() @Length(1, 200) declare bank: string;
  @IsDateString({ strict: true }) declare depositOn: string;
  @IsDateString({ strict: true }) declare maturesOn: string;
  @IsNumberString({ no_symbols: true }) declare amount: string;
}

/** FIN-19 «Cập nhật sổ tiết kiệm» of the Khối's app: term deposits by legal entity, open or settled. */
@Controller('finance/savings')
export class SavingsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Need('fin.view', 'fin.cash')
  async list(@Query() q: ListQuery & { open?: string }, @Req() req: AuthedRequest) {
    const where = { ...searchWhere(q.q), ...(q.open === 'true' && { settledOn: null }) };
    const [page, sum] = await Promise.all([
      paged(this.prisma.savingsBook.findMany({ where, ...pageArgs(q, ['maturesOn', 'depositOn', 'amount', 'bank'], 'maturesOn:asc', 'bookNo') }), this.prisma.savingsBook.count({ where })),
      this.prisma.savingsBook.aggregate({ where: { ...where, settledOn: null }, _sum: { amount: true } }),
    ]);
    const names = new Map((await this.prisma.legalEntity.findMany({ select: { code: true, name: true } })).map((e) => [e.code, e.name]));
    return {
      ...page, open: sum._sum.amount?.toFixed(0) ?? '0', canEdit: can(req.auth, 'fin.cash'),
      items: page.items.map((b) => ({ ...b, amount: b.amount.toFixed(0), rate: b.rate.toString(), depositOn: day(b.depositOn), maturesOn: day(b.maturesOn), settledOn: day(b.settledOn), entityName: names.get(b.entityCode) ?? b.entityCode })),
    };
  }

  @Post()
  @Need('fin.cash')
  async create(@Body(body(CreateBook)) dto: CreateBook, @Req() req: AuthedRequest) {
    const data = await this.check(dto);
    return this.prisma.savingsBook.create({ data: { ...data, createdById: req.auth.sub } as never }).catch((e) => friendlyWriteError(e, { unique: 'Ngân hàng này đã có sổ tiết kiệm số đó.' }));
  }

  @Patch(':id')
  @Need('fin.cash')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(BookFields)) dto: BookFields) {
    const cur = await this.prisma.savingsBook.findUniqueOrThrow({ where: { id } });
    const data = await this.check({ entityCode: cur.entityCode, bookNo: cur.bookNo, bank: cur.bank, depositOn: day(cur.depositOn)!, maturesOn: day(cur.maturesOn)!, amount: cur.amount.toFixed(0), rate: cur.rate.toString(), settledOn: day(cur.settledOn), note: cur.note, ...Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)) });
    return this.prisma.savingsBook.update({ where: { id }, data }).catch((e) => friendlyWriteError(e, { unique: 'Ngân hàng này đã có sổ tiết kiệm số đó.' }));
  }

  @Delete(':id')
  @Need('fin.cash')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.savingsBook.delete({ where: { id } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  private async check(v: CreateBook) {
    if (!(await this.prisma.legalEntity.count({ where: { code: v.entityCode, active: true } }))) throw new BadRequestException('Chọn pháp nhân trong danh mục.');
    if (BigInt(v.amount) <= 0n) throw new BadRequestException('Số tiền gửi phải lớn hơn 0.');
    if (v.maturesOn < v.depositOn) throw new BadRequestException('Ngày đáo hạn không trước ngày gửi.');
    if (v.settledOn && v.settledOn < v.depositOn) throw new BadRequestException('Ngày tất toán không trước ngày gửi.');
    return {
      entityCode: v.entityCode, bookNo: v.bookNo, bank: v.bank, depositOn: new Date(v.depositOn), maturesOn: new Date(v.maturesOn), amount: v.amount, rate: v.rate ?? '0',
      settledOn: v.settledOn ? new Date(v.settledOn) : null, note: v.note ?? '', search: searchText(v.bookNo, v.bank, v.entityCode, v.note ?? ''),
    };
  }
}
