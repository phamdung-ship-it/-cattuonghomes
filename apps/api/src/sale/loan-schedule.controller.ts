import { Body, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { loanPlan, type LoanTerms } from './loan-plan';

class PlanDto {
  @IsUUID() contractId!: string;
  @IsDateString({ strict: true }) effOn!: string;
  @IsOptional() @IsDateString({ strict: true }) expOn?: string | null;
  @IsInt() @Min(1) @Max(600) termMonths!: number;
  @IsInt() @Min(0) @Max(600) intPeriod!: number;
  @IsIn(['RENT', 'RATE']) intMode!: 'RENT' | 'RATE';
  @IsOptional() @IsNumber() @Min(0) @Max(100) rate?: number;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000_000_000) rent?: number;
  @IsIn(['PER_PERIOD', 'AT_MATURITY', 'NONE']) principal!: LoanTerms['principal'];
}

class PayDto {
  @IsOptional() @IsDateString({ strict: true }) paidOn?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000_000_000_000) paidAmount?: number;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) note?: string;
}

const date = (s: string) => new Date(`${s}T00:00:00Z`);

/** Their «Lịch trả lãi & gốc HĐ vay»: the loan agreements (HĐV) carry no terms in the ledger, so the schedule is drawn once the terms are entered. */
@Controller('sale/loan-schedule')
export class SaleLoanScheduleController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Need('sale.view')
  async list(@Query('contractId') contractId?: string) {
    const rows = await this.prisma.saleLoanPay.findMany({
      where: { ...(contractId && { contractId }) },
      include: { contract: { select: { code: true, contractNo: true, unit: { select: { code: true } }, customer: { select: { name: true } } } } },
      orderBy: [{ contractId: 'asc' }, { dueOn: 'asc' }, { kind: 'asc' }, { seq: 'asc' }], take: 2000,
    });
    return rows.map((r) => ({
      id: r.id, contractId: r.contractId, contract: r.contract.contractNo ?? r.contract.code, unit: r.contract.unit.code, customer: r.contract.customer.name,
      seq: r.seq, kind: r.kind, periodFrom: day(r.periodFrom), periodTo: day(r.periodTo), dueOn: day(r.dueOn), amount: Number(r.amount),
      paidOn: day(r.paidOn), paidAmount: Number(r.paidAmount), note: r.note,
    }));
  }

  /** Loan agreements to draw a schedule for, with the terms already entered. */
  @Get('contracts')
  @Need('sale.view')
  async contracts() {
    const ks = await this.prisma.saleContract.findMany({
      where: { contractNo: { contains: 'HĐV' }, status: { notIn: ['CANCELLED', 'LIQUIDATED'] } },
      select: { id: true, code: true, contractNo: true, total: true, terms: true, unit: { select: { code: true } }, customer: { select: { name: true } } }, orderBy: { contractNo: 'asc' }, take: 1000,
    });
    return ks.map((k) => ({ id: k.id, number: k.contractNo ?? k.code, unit: k.unit.code, customer: k.customer.name, value: Number(k.total), loan: (k.terms as { loan?: unknown }).loan ?? null }));
  }

  /** Draws the schedule again; a period that has a payment or a note stays as it is. */
  @Post('plan')
  @Need('sale.deal')
  async plan(@Body(body(PlanDto)) dto: PlanDto) {
    const k = await this.prisma.saleContract.findUnique({ where: { id: dto.contractId }, select: { total: true, terms: true } });
    if (!k) throw new NotFoundException('Không tìm thấy hợp đồng vay.');
    const lines = loanPlan({ ...dto, value: Number(k.total) });
    const kept = await this.prisma.saleLoanPay.findMany({ where: { contractId: dto.contractId, OR: [{ paidAmount: { gt: 0 } }, { paidOn: { not: null } }, { note: { not: '' } }] }, select: { kind: true, seq: true } });
    const keep = new Set(kept.map((x) => `${x.kind}${x.seq}`));
    await this.prisma.$transaction([
      this.prisma.saleLoanPay.deleteMany({ where: { contractId: dto.contractId, paidAmount: 0, paidOn: null, note: '' } }),
      this.prisma.saleLoanPay.createMany({ data: lines.filter((l) => !keep.has(`${l.kind}${l.seq}`)).map((l) => ({ contractId: dto.contractId, seq: l.seq, kind: l.kind, periodFrom: date(l.periodFrom), periodTo: date(l.periodTo), dueOn: date(l.dueOn), amount: l.amount })) }),
      this.prisma.saleContract.update({ where: { id: dto.contractId }, data: { terms: { ...(k.terms as object), loan: { effOn: dto.effOn, expOn: dto.expOn ?? null, termMonths: dto.termMonths, intPeriod: dto.intPeriod, intMode: dto.intMode, rate: dto.rate ?? null, rent: dto.rent ?? null, principal: dto.principal } } } }),
    ]);
    return { lines: lines.length };
  }

  @Put(':id')
  @Need('sale.deal')
  async pay(@Param('id', ParseUUIDPipe) id: string, @Body(body(PayDto)) dto: PayDto) {
    if (!(await this.prisma.saleLoanPay.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy kỳ trả.');
    await this.prisma.saleLoanPay.update({ where: { id }, data: { ...(dto.paidOn !== undefined && { paidOn: dto.paidOn ? date(dto.paidOn) : null }), ...(dto.paidAmount !== undefined && { paidAmount: dto.paidAmount }), ...(dto.note !== undefined && { note: dto.note }) } });
    return { ok: true };
  }
}
