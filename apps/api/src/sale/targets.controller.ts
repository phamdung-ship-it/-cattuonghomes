import { Body, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import { can, holdsAny } from '@home/auth';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { PrismaService } from '../prisma.service';
import { namesOf } from './leads';

class TargetDto {
  @Matches(/^\d{4}-\d{2}$/) month!: string;
  @IsOptional() @IsString() @Length(0, 20) projectCode?: string | null;
  @IsOptional() @IsUUID() userId?: string | null;
  @IsInt() @Min(0) @Max(100_000) units!: number;
  @IsInt() @Min(0) @Max(1_000_000_000_000_000) signedValue!: number;
  @IsInt() @Min(0) @Max(1_000_000_000_000_000) collected!: number;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) note?: string;
}

const monthRange = (m: string) => ({ gte: new Date(`${m}-01T00:00:00Z`), lt: new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 1)) });

/** Their «Chỉ tiêu kinh doanh – KPI»: monthly targets set against the contracts signed and the money collected. */
@Controller('sale/targets')
export class SaleTargetsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Need('sale.view')
  async list(@Query('month') month: string | undefined, @Query('project') project: string | undefined, @Req() req: AuthedRequest) {
    const rows = await this.prisma.saleTarget.findMany({ where: { ...(month && { month }), ...(project && { projectCode: project }) }, orderBy: [{ month: 'desc' }, { projectCode: 'asc' }] });
    const names = await namesOf(this.prisma, rows.map((r) => r.userId));
    const items = await Promise.all(rows.map(async (t) => {
      const range = monthRange(t.month);
      const deal = { ...(t.projectCode && { projectCode: t.projectCode }), ...(t.userId && { salesUserId: t.userId }) };
      const [signed, paid] = await Promise.all([
        this.prisma.saleContract.aggregate({ where: { ...deal, signedOn: range, status: { in: ['SIGNED', 'LIQUIDATING', 'LIQUIDATED'] } }, _count: true, _sum: { total: true } }),
        this.prisma.saleReceipt.aggregate({ where: { paidOn: range, ...(Object.keys(deal).length && { contract: deal }) }, _sum: { amount: true } }),
      ]);
      return {
        id: t.id, month: t.month, projectCode: t.projectCode, userId: t.userId, user: t.userId ? names.get(t.userId) ?? null : null, note: t.note,
        units: t.units, signedValue: Number(t.signedValue), collected: Number(t.collected),
        actual: { units: signed._count, signedValue: Number(signed._sum.total ?? 0), collected: Number(paid._sum.amount ?? 0) },
      };
    }));
    return { items, canEdit: this.canEdit(req) };
  }

  @Post()
  @Need('sale.view')
  create(@Body(body(TargetDto)) dto: TargetDto, @Req() req: AuthedRequest) {
    this.guard(req);
    return this.prisma.saleTarget.create({ data: { ...this.data(dto), createdById: req.auth.sub } });
  }

  @Put(':id')
  @Need('sale.view')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(TargetDto)) dto: TargetDto, @Req() req: AuthedRequest) {
    this.guard(req);
    if (!(await this.prisma.saleTarget.findUnique({ where: { id } }))) throw new NotFoundException('Không tìm thấy chỉ tiêu.');
    return this.prisma.saleTarget.update({ where: { id }, data: this.data(dto) });
  }

  @Delete(':id')
  @Need('sale.view')
  async remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    this.guard(req);
    await this.prisma.saleTarget.delete({ where: { id } }).catch(() => { throw new NotFoundException('Không tìm thấy chỉ tiêu.'); });
    return { ok: true };
  }

  // Their head of sales, sales staff and the board set targets (their role table); the rest only read.
  private canEdit(req: AuthedRequest) {
    return req.auth.admin || can(req.auth, 'sale.deal') || holdsAny(req.auth, 'HOME-BOD-01');
  }

  private guard(req: AuthedRequest) {
    if (!this.canEdit(req)) throw new ForbiddenException('Bạn không có quyền đặt chỉ tiêu kinh doanh.');
  }

  private data(dto: TargetDto) {
    return { month: dto.month, projectCode: dto.projectCode || null, userId: dto.userId ?? null, units: dto.units, signedValue: String(dto.signedValue), collected: String(dto.collected), note: dto.note ?? '' };
  }
}
