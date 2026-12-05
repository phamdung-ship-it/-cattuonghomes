import { BadRequestException, Body, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsDateString, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError } from '../common/list';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';

class SchemeDto {
  @Transform(trim) @IsString() @Length(2, 40) code!: string;
  @Transform(trim) @IsString() @Length(2, 300) name!: string;
  @IsOptional() @IsString() @Length(0, 20) projectCode?: string | null;
  @IsOptional() @IsNumber() @Min(0) @Max(100) rate?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000_000) fixedAmount?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(100) minPaidPct?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(100) advancePct?: number | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) conditions?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) referralBonus?: string;
  @IsOptional() @IsDateString({ strict: true }) fromOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) toOn?: string | null;
}

class AllocDto {
  @IsUUID() agentId!: string;
  @IsString() @Length(1, 20) projectCode!: string;
  @IsOptional() @IsArray() @ArrayMaxSize(2000) @IsUUID('all', { each: true }) unitIds?: string[];
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) scope?: string;
  @IsOptional() @IsInt() @Min(1) @Max(100_000) quantity?: number | null;
  @IsOptional() @IsDateString({ strict: true }) fromOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) toOn?: string | null;
  @IsOptional() @IsUUID() schemeId?: string | null;
}

const n = (v: { toString(): string } | null) => (v === null ? null : Number(v));

/** Their «Chính sách hoa hồng» records: rate or fixed amount per deal, the payment share that unlocks it, the period. */
@Controller('sale/commission-schemes')
export class SaleCommissionSchemesController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Need('sale.view')
  async list(@Req() req: AuthedRequest) {
    const rows = await this.prisma.saleCommissionPolicy.findMany({ orderBy: { createdAt: 'desc' } });
    return { canEdit: can(req.auth, 'sale.agents'), items: rows.map((r) => ({ ...r, rate: n(r.rate), fixedAmount: n(r.fixedAmount), minPaidPct: n(r.minPaidPct), advancePct: n(r.advancePct), fromOn: day(r.fromOn), toOn: day(r.toOn) })) };
  }

  @Post()
  @Need('sale.agents')
  create(@Body(body(SchemeDto)) dto: SchemeDto, @Req() req: AuthedRequest) {
    return this.prisma.saleCommissionPolicy.create({ data: { ...this.data(dto), createdById: req.auth.sub } }).catch((e) => friendlyWriteError(e, { unique: `Mã chính sách ${dto.code} đã dùng.` }));
  }

  @Put(':id')
  @Need('sale.agents')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(SchemeDto)) dto: SchemeDto) {
    if (!(await this.prisma.saleCommissionPolicy.findUnique({ where: { id } }))) throw new NotFoundException('Không tìm thấy chính sách hoa hồng.');
    return this.prisma.saleCommissionPolicy.update({ where: { id }, data: this.data(dto) }).catch((e) => friendlyWriteError(e, { unique: `Mã chính sách ${dto.code} đã dùng.` }));
  }

  @Delete(':id')
  @Need('sale.agents')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.saleCommissionPolicy.delete({ where: { id } }).catch(() => { throw new NotFoundException('Không tìm thấy chính sách hoa hồng.'); });
    return { ok: true };
  }

  private data(dto: SchemeDto) {
    if (dto.rate == null && dto.fixedAmount == null) throw new BadRequestException('Nhập tỷ lệ hoặc mức cố định mỗi giao dịch.');
    if (dto.fromOn && dto.toOn && dto.toOn < dto.fromOn) throw new BadRequestException('Đến ngày phải sau từ ngày.');
    return {
      code: dto.code, name: dto.name, projectCode: dto.projectCode || null, rate: dto.rate ?? null, fixedAmount: dto.fixedAmount ?? null, minPaidPct: dto.minPaidPct ?? null, advancePct: dto.advancePct ?? null,
      conditions: dto.conditions ?? '', referralBonus: dto.referralBonus ?? '', fromOn: dto.fromOn ? new Date(dto.fromOn) : null, toOn: dto.toOn ? new Date(dto.toOn) : null,
    };
  }

  /** Their «Giỏ hàng phân phối» records: what each agent may sell, for how long, on which scheme. */
  @Get('allocations')
  @Need('sale.view')
  async allocations(@Req() req: AuthedRequest) {
    const rows = await this.prisma.saleAgentAlloc.findMany({ orderBy: { createdAt: 'desc' } });
    const [agents, schemes, units] = await Promise.all([
      this.prisma.saleAgent.findMany({ where: { id: { in: rows.map((r) => r.agentId) } }, select: { id: true, code: true, name: true } }),
      this.prisma.saleCommissionPolicy.findMany({ where: { id: { in: rows.flatMap((r) => (r.schemeId ? [r.schemeId] : [])) } }, select: { id: true, code: true } }),
      this.prisma.saleUnit.findMany({ where: { id: { in: rows.flatMap((r) => r.unitIds) } }, select: { id: true, code: true } }),
    ]);
    return {
      canEdit: can(req.auth, 'sale.agents'),
      items: rows.map((r) => ({
        ...r, fromOn: day(r.fromOn), toOn: day(r.toOn), agent: agents.find((a) => a.id === r.agentId) ?? null, scheme: schemes.find((x) => x.id === r.schemeId)?.code ?? null,
        units: r.unitIds.map((id) => units.find((u) => u.id === id)?.code).filter(Boolean),
      })),
    };
  }

  @Post('allocations')
  @Need('sale.agents')
  async allocate(@Body(body(AllocDto)) dto: AllocDto, @Req() req: AuthedRequest) {
    return this.prisma.saleAgentAlloc.create({ data: { ...(await this.alloc(dto)), createdById: req.auth.sub } });
  }

  @Put('allocations/:id')
  @Need('sale.agents')
  async reallocate(@Param('id', ParseUUIDPipe) id: string, @Body(body(AllocDto)) dto: AllocDto) {
    if (!(await this.prisma.saleAgentAlloc.findUnique({ where: { id } }))) throw new NotFoundException('Không tìm thấy phân bổ.');
    return this.prisma.saleAgentAlloc.update({ where: { id }, data: await this.alloc(dto) });
  }

  @Delete('allocations/:id')
  @Need('sale.agents')
  async unallocate(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.saleAgentAlloc.delete({ where: { id } }).catch(() => { throw new NotFoundException('Không tìm thấy phân bổ.'); });
    return { ok: true };
  }

  private async alloc(dto: AllocDto) {
    if (!(await this.prisma.saleAgent.findUnique({ where: { id: dto.agentId }, select: { id: true } }))) throw new BadRequestException('Không tìm thấy đại lý.');
    const ids = dto.unitIds ?? [];
    if (ids.length && (await this.prisma.saleUnit.count({ where: { id: { in: ids }, projectCode: dto.projectCode } })) !== ids.length) throw new BadRequestException('Có căn không thuộc dự án đã chọn.');
    if (dto.fromOn && dto.toOn && dto.toOn < dto.fromOn) throw new BadRequestException('Đến ngày phải sau hiệu lực từ.');
    return { agentId: dto.agentId, projectCode: dto.projectCode, unitIds: ids, scope: dto.scope ?? '', quantity: dto.quantity ?? (ids.length || null), fromOn: dto.fromOn ? new Date(dto.fromOn) : null, toOn: dto.toOn ? new Date(dto.toOn) : null, schemeId: dto.schemeId ?? null };
  }
}