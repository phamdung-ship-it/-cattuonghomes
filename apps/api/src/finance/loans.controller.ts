import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsNumber, IsNumberString, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import type { Prisma, PrismaClient } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { addMonths } from './rules';
import { dueState, outstandingOf, receiptsOf, sharesProblem, splitByShares, type DueState, type LoanTx, type Share } from './loans';

const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');
const money = (v: { toFixed(n: number): string } | null | undefined) => (v == null ? null : v.toFixed(0));
const date = (v?: string | null) => (v ? new Date(v) : null);
const RATE = /^\d{1,3}(\.\d{1,3})?$/;

class ShareDto {
  @IsString() @Length(1, 20) projectCode!: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) percent!: number;
}

class LimitFields {
  @IsOptional() @IsString() @Length(0, 20) entityCode?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 200) bank?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 80) number?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) total?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) eligible?: string | null;
  @IsOptional() @IsNumberString({ no_symbols: true }) initialDrawn?: string;
  @IsOptional() @IsDateString({ strict: true }) asOf?: string | null;
  @IsOptional() @IsDateString({ strict: true }) expiresOn?: string | null;
  @IsOptional() @IsIn(['ACTIVE', 'RENEWED', 'CLOSED']) status?: 'ACTIVE' | 'RENEWED' | 'CLOSED';
  @IsOptional() @IsUUID() renewedToId?: string | null;
  @IsOptional() @IsDateString({ strict: true }) renewedOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => ShareDto) projectShares?: ShareDto[];
}
class CreateLimit extends LimitFields {
  @Transform(trim) @IsString() @Length(1, 200) declare bank: string;
  @Transform(trim) @IsString() @Length(1, 80) declare number: string;
  @IsNumberString({ no_symbols: true }) declare total: string;
}

class TxDto {
  @IsUUID() limitId!: string;
  @IsIn(['DRAW', 'REPAY']) kind!: 'DRAW' | 'REPAY';
  @IsDateString({ strict: true }) on!: string;
  @Transform(trim) @IsString() @Length(1, 80) receiptNo!: string;
  @IsNumberString({ no_symbols: true }) amount!: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) interest?: string;
  @IsOptional() @IsDateString({ strict: true }) dueOn?: string | null;
  @IsOptional() @IsString() rate?: string | null;
  @IsOptional() @IsString() @Length(0, 20) projectCode?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
}

class InstallmentDto {
  @IsInt() @Min(1) no!: number;
  @IsDateString({ strict: true }) dueOn!: string;
  @IsNumberString({ no_symbols: true }) principal!: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) interest?: string;
}

class TermFields {
  @IsOptional() @IsString() @Length(0, 20) entityCode?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 200) bank?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 80) number?: string;
  @IsOptional() @IsDateString({ strict: true }) signedOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) drawnOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) maturesOn?: string | null;
  @IsOptional() @IsNumberString({ no_symbols: true }) credit?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) principal?: string;
  @IsOptional() @IsString() rate?: string | null;
  @IsOptional() @IsString() @Length(0, 20) projectCode?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => InstallmentDto) installments?: InstallmentDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => ShareDto) projectShares?: ShareDto[];
}
class CreateTerm extends TermFields {
  @Transform(trim) @IsString() @Length(1, 200) declare bank: string;
  @Transform(trim) @IsString() @Length(1, 80) declare number: string;
  @IsNumberString({ no_symbols: true }) declare credit: string;
  @IsNumberString({ no_symbols: true }) declare principal: string;
  @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => InstallmentDto) declare installments: InstallmentDto[];
}

class InstallmentPatch {
  @IsOptional() @IsDateString({ strict: true }) dueOn?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) principal?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) interest?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) paidPrincipal?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) paidInterest?: string;
  @IsOptional() @IsDateString({ strict: true }) paidOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) note?: string;
}

class ConditionFields {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 500) text?: string;
  @IsOptional() @IsDateString({ strict: true }) dueOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) metOn?: string | null;
}
class CreateCondition extends ConditionFields {
  @IsOptional() @IsUUID() limitId?: string;
  @IsOptional() @IsUUID() termLoanId?: string;
  @Transform(trim) @IsString() @Length(1, 500) declare text: string;
}

function checkRate(rate?: string | null) {
  if (rate && !RATE.test(rate)) throw new BadRequestException('Lãi suất ghi dạng số phần trăm/năm, ví dụ 8.5.');
}

/** A schedule the bank can actually hold: every period dated and paying something, principal within the credit. */
function checkSchedule(credit: bigint, principal: bigint, rows: InstallmentDto[]) {
  if (credit <= 0n) throw new BadRequestException('Số tiền cấp tín dụng phải lớn hơn 0.');
  if (principal > credit) throw new BadRequestException('Số tiền vay không được vượt số tín dụng được cấp.');
  if (new Set(rows.map((r) => r.no)).size !== rows.length) throw new BadRequestException('Số kỳ trả bị trùng.');
  if (rows.some((r) => BigInt(r.principal) + BigInt(r.interest ?? '0') <= 0n)) throw new BadRequestException('Mỗi kỳ trả phải có gốc hoặc lãi.');
}

export interface DueRow {
  type: 'SHORT' | 'TERM'; key: string; entityCode: string | null; bank: string; contract: string; receipt: string; note: string;
  drawnOn: string | null; dueOn: string; principal: string; rate: string | null; interest: string; state: DueState; days: number;
}

/** FI-05 «Vay – bảo lãnh – giải ngân»: credit lines and their receipts, term loans and their schedules, what falls due. */
@Controller('finance/loans')
export class LoansController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get('limits')
  @Need('fin.view', 'fin.cash')
  async limits(@Req() req: AuthedRequest) {
    const rows = await this.prisma.creditLimit.findMany({ include: { loans: true, conditions: { orderBy: [{ dueOn: 'asc' }, { createdAt: 'asc' }] } }, orderBy: [{ status: 'asc' }, { bank: 'asc' }] });
    const names = new Map(rows.map((r) => [r.id, r.number]));
    const items = rows.map((r) => {
      const drawn = outstandingOf(big(r.initialDrawn), r.loans.map((t) => ({ kind: t.kind, amount: big(t.amount) })));
      return {
        id: r.id, entityCode: r.entityCode, bank: r.bank, number: r.number, total: money(r.total)!, eligible: money(r.eligible), initialDrawn: money(r.initialDrawn)!,
        drawn: drawn.toString(), left: (big(r.total) - drawn).toString(), asOf: day(r.asOf), expiresOn: day(r.expiresOn), status: r.status,
        renewedToId: r.renewedToId, renewedTo: r.renewedToId ? names.get(r.renewedToId) ?? null : null, renewedOn: day(r.renewedOn), note: r.note,
        projectShares: r.projectShares as unknown as Share[], conditions: r.conditions.map(conditionRow),
      };
    });
    const sum = (k: 'total' | 'drawn' | 'left') => items.filter((i) => i.status === 'ACTIVE').reduce((s, i) => s + BigInt(i[k]), 0n).toString();
    return { items, totals: { total: sum('total'), drawn: sum('drawn'), left: sum('left') }, canEdit: can(req.auth, 'fin.cash') };
  }

  @Post('limits')
  @Need('fin.cash')
  async addLimit(@Body(body(CreateLimit)) dto: CreateLimit) {
    await this.uniqueLimit(dto.number);
    await this.checkShares(dto.projectShares);
    return this.prisma.creditLimit.create({ data: this.limitData(dto) as Prisma.CreditLimitCreateInput });
  }

  @Patch('limits/:id')
  @Need('fin.cash')
  async editLimit(@Param('id', ParseUUIDPipe) id: string, @Body(body(LimitFields)) dto: LimitFields) {
    await this.limit(id);
    if (dto.number) await this.uniqueLimit(dto.number, id);
    if (dto.status === 'RENEWED' && !dto.renewedToId) throw new BadRequestException('Chọn hợp đồng hạn mức tái tục kế tiếp.');
    if (dto.renewedToId === id) throw new BadRequestException('Hợp đồng không tái tục sang chính nó.');
    await this.checkShares(dto.projectShares);
    return this.prisma.creditLimit.update({ where: { id }, data: this.limitData(dto) });
  }

  @Delete('limits/:id')
  @Need('fin.cash')
  async removeLimit(@Param('id', ParseUUIDPipe) id: string) {
    await this.limit(id);
    if (await this.prisma.loanTransaction.count({ where: { limitId: id } })) throw new ConflictException('Hạn mức đã có giao dịch vay; đóng hạn mức thay vì xoá.');
    await this.prisma.creditLimit.delete({ where: { id } });
    return { ok: true };
  }

  /** FIN-20 «Theo dõi nợ vay» with FIN-22's opening and closing balances for the same days. */
  @Get('transactions')
  @Need('fin.view', 'fin.cash')
  async transactions(@Query('from') from: string | undefined, @Query('to') to: string | undefined, @Req() req: AuthedRequest) {
    const today = vnDay(new Date());
    const start = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : `${today.slice(0, 8)}01`;
    const end = to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : today;
    const [limits, all] = await Promise.all([
      this.prisma.creditLimit.findMany({ select: { id: true, bank: true, number: true, initialDrawn: true, entityCode: true, status: true } }),
      this.prisma.loanTransaction.findMany({ orderBy: [{ on: 'desc' }, { createdAt: 'desc' }] }),
    ]);
    const initial = limits.reduce((s, l) => s + big(l.initialDrawn), 0n);
    const owedBy = (d: string, strict: boolean) => outstandingOf(initial, all.filter((t) => (strict ? day(t.on)! < d : day(t.on)! <= d)).map((t) => ({ kind: t.kind, amount: big(t.amount) })));
    const inside = all.filter((t) => day(t.on)! >= start && day(t.on)! <= end);
    const sum = (k: 'DRAW' | 'REPAY') => inside.filter((t) => t.kind === k).reduce((s, t) => s + big(t.amount), 0n).toString();
    const byId = new Map(limits.map((l) => [l.id, l]));
    return {
      from: start, to: end,
      totals: { opening: owedBy(start, true).toString(), drawn: sum('DRAW'), repaid: sum('REPAY'), closing: owedBy(end, false).toString() },
      items: inside.map((t) => ({ ...t, on: day(t.on), dueOn: day(t.dueOn), amount: money(t.amount)!, interest: money(t.interest)!, rate: t.rate?.toString() ?? null, bank: byId.get(t.limitId)?.bank ?? '', limit: byId.get(t.limitId)?.number ?? '', entityCode: byId.get(t.limitId)?.entityCode ?? null })),
      limits: limits.filter((l) => l.status === 'ACTIVE').map((l) => ({ id: l.id, label: `${l.bank} · ${l.number}` })),
      receipts: receiptsOf(all.map(this.tx)).filter((r) => r.left > 0n).map((r) => ({ limitId: r.limitId, receiptNo: r.receiptNo, left: r.left.toString() })),
      canEdit: can(req.auth, 'fin.cash'),
    };
  }

  /** FIN-22 «Báo cáo tổng hợp nợ vay»: per bank, owed at the start, drawn, repaid and owed at the end, short and term loans together. */
  @Get('debt-summary')
  @Need('fin.view', 'fin.cash')
  async debtSummary(@Query('from') from: string | undefined, @Query('to') to: string | undefined, @Query('entity') entity: string | undefined) {
    const today = vnDay(new Date());
    const start = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : `${today.slice(0, 8)}01`;
    const end = to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : today;
    const [limits, terms] = await Promise.all([
      this.prisma.creditLimit.findMany({ where: entity ? { entityCode: entity } : {}, include: { loans: true } }),
      this.prisma.termLoan.findMany({ where: entity ? { entityCode: entity } : {}, include: { installments: true } }),
    ]);
    const banks = new Map<string, { opening: bigint; borrowed: bigint; repaid: bigint; closing: bigint }>();
    const add = (bank: string, v: { opening: bigint; borrowed: bigint; repaid: bigint; closing: bigint }) => {
      const b = banks.get(bank) ?? { opening: 0n, borrowed: 0n, repaid: 0n, closing: 0n };
      banks.set(bank, { opening: b.opening + v.opening, borrowed: b.borrowed + v.borrowed, repaid: b.repaid + v.repaid, closing: b.closing + v.closing });
    };
    for (const l of limits) {
      const txs = l.loans.map((t) => ({ kind: t.kind, amount: big(t.amount), on: day(t.on)! }));
      const inside = (k: 'DRAW' | 'REPAY') => txs.filter((t) => t.kind === k && t.on >= start && t.on <= end).reduce((s, t) => s + t.amount, 0n);
      add(l.bank, { opening: outstandingOf(big(l.initialDrawn), txs.filter((t) => t.on < start)), borrowed: inside('DRAW'), repaid: inside('REPAY'), closing: outstandingOf(big(l.initialDrawn), txs.filter((t) => t.on <= end)) });
    }
    for (const t of terms) {
      const drawnOn = day(t.drawnOn);
      const paid = (test: (d: string) => boolean) => t.installments.filter((i) => i.paidOn && test(day(i.paidOn)!)).reduce((s, i) => s + big(i.paidPrincipal), 0n);
      const opening = (!drawnOn || drawnOn < start ? big(t.principal) : 0n) - paid((d) => d < start);
      const borrowed = drawnOn && drawnOn >= start && drawnOn <= end ? big(t.principal) : 0n;
      const repaid = paid((d) => d >= start && d <= end);
      add(t.bank, { opening, borrowed, repaid, closing: opening + borrowed - repaid });
    }
    const rows = [...banks].filter(([, v]) => v.opening || v.borrowed || v.repaid || v.closing).sort(([a], [b]) => a.localeCompare(b, 'vi'))
      .map(([bank, v]) => ({ bank, opening: v.opening.toString(), borrowed: v.borrowed.toString(), repaid: v.repaid.toString(), closing: v.closing.toString() }));
    const sum = (k: 'opening' | 'borrowed' | 'repaid' | 'closing') => rows.reduce((s, r) => s + BigInt(r[k]), 0n).toString();
    return { from: start, to: end, rows, totals: { opening: sum('opening'), borrowed: sum('borrowed'), repaid: sum('repaid'), closing: sum('closing') } };
  }

  @Post('transactions')
  @Need('fin.cash')
  async addTransaction(@Body(body(TxDto)) dto: TxDto) {
    checkRate(dto.rate);
    const limit = await this.limit(dto.limitId);
    if (limit.status !== 'ACTIVE') throw new ConflictException('Hạn mức đã đóng hoặc đã tái tục.');
    const amount = BigInt(dto.amount);
    if (amount <= 0n) throw new BadRequestException('Số tiền phải lớn hơn 0.');
    const txs = await this.prisma.loanTransaction.findMany({ where: { limitId: limit.id } });
    if (dto.kind === 'DRAW') {
      if (!dto.dueOn || dto.dueOn < dto.on) throw new BadRequestException('Khế ước giải ngân cần ngày đáo hạn, không trước ngày vay.');
      if (txs.some((t) => t.kind === 'DRAW' && t.receiptNo === dto.receiptNo)) throw new ConflictException(`Khế ước ${dto.receiptNo} đã có trong hạn mức này.`);
      // QT-TC-05: the bank pays out only once its conditions are met; a condition past its date blocks the drawdown.
      const unmet = await this.prisma.loanCondition.findFirst({ where: { limitId: limit.id, metOn: null, dueOn: { lt: new Date(dto.on) } }, orderBy: { dueOn: 'asc' } });
      if (unmet) throw new ConflictException(`Chưa đáp ứng điều kiện giải ngân «${unmet.text}» (hạn ${day(unmet.dueOn)!.split('-').reverse().join('/')}). Ghi ngày đáp ứng trước khi giải ngân.`);
      const owed = outstandingOf(big(limit.initialDrawn), txs.map((t) => ({ kind: t.kind, amount: big(t.amount) })));
      if (owed + amount > big(limit.total)) throw new ConflictException(`Vượt hạn mức: đang nợ ${owed.toLocaleString('vi-VN')} đ, hạn mức ${big(limit.total).toLocaleString('vi-VN')} đ.`);
    } else {
      const receipt = receiptsOf(txs.map(this.tx)).find((r) => r.receiptNo === dto.receiptNo);
      if (!receipt) throw new BadRequestException(`Không có khế ước ${dto.receiptNo} trong hạn mức này.`);
      if (amount > receipt.left) throw new BadRequestException(`Khế ước ${dto.receiptNo} chỉ còn nợ ${receipt.left.toLocaleString('vi-VN')} đ.`);
    }
    return this.prisma.loanTransaction.create({
      data: {
        limitId: limit.id, kind: dto.kind, on: new Date(dto.on), receiptNo: dto.receiptNo, amount: dto.amount, interest: dto.kind === 'REPAY' ? dto.interest ?? '0' : '0',
        dueOn: dto.kind === 'DRAW' ? date(dto.dueOn) : null, rate: dto.kind === 'DRAW' ? dto.rate || null : null, projectCode: dto.projectCode || null, note: dto.note ?? '',
      },
    });
  }

  @Delete('transactions/:id')
  @Need('fin.cash')
  async removeTransaction(@Param('id', ParseUUIDPipe) id: string) {
    const t = await this.prisma.loanTransaction.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Không tìm thấy giao dịch.');
    if (t.kind === 'DRAW' && (await this.prisma.loanTransaction.count({ where: { limitId: t.limitId, receiptNo: t.receiptNo, kind: 'REPAY' } }))) throw new ConflictException('Khế ước đã có lần trả nợ; xoá các lần trả trước.');
    await this.prisma.loanTransaction.delete({ where: { id } });
    return { ok: true };
  }

  /** FIN-27 «Hợp đồng vay trung dài hạn». */
  @Get('terms')
  @Need('fin.view', 'fin.cash')
  async terms(@Req() req: AuthedRequest) {
    const rows = await this.prisma.termLoan.findMany({ include: { installments: { orderBy: { no: 'asc' } }, conditions: { orderBy: [{ dueOn: 'asc' }, { createdAt: 'asc' }] } }, orderBy: [{ bank: 'asc' }, { number: 'asc' }] });
    const items = rows.map((r) => {
      const scheduled = r.installments.reduce((s, i) => s + big(i.principal), 0n);
      const left = r.installments.reduce((s, i) => s + (big(i.principal) > big(i.paidPrincipal) ? big(i.principal) - big(i.paidPrincipal) : 0n), 0n);
      return {
        id: r.id, entityCode: r.entityCode, bank: r.bank, number: r.number, signedOn: day(r.signedOn), drawnOn: day(r.drawnOn), maturesOn: day(r.maturesOn),
        credit: money(r.credit)!, principal: money(r.principal)!, rate: r.rate?.toString() ?? null, projectCode: r.projectCode, note: r.note,
        scheduled: scheduled.toString(), left: left.toString(), periods: r.installments.length,
        projectShares: r.projectShares as unknown as Share[], conditions: r.conditions.map(conditionRow),
        installments: r.installments.map((i) => ({ id: i.id, no: i.no, dueOn: day(i.dueOn)!, principal: money(i.principal)!, interest: money(i.interest)!, paidPrincipal: money(i.paidPrincipal)!, paidInterest: money(i.paidInterest)!, paidOn: day(i.paidOn), note: i.note })),
      };
    });
    const sum = (k: 'credit' | 'principal' | 'scheduled' | 'left') => items.reduce((s, i) => s + BigInt(i[k]), 0n).toString();
    return { items, totals: { credit: sum('credit'), principal: sum('principal'), scheduled: sum('scheduled'), left: sum('left') }, canEdit: can(req.auth, 'fin.cash') };
  }

  @Post('terms')
  @Need('fin.cash')
  async addTerm(@Body(body(CreateTerm)) dto: CreateTerm) {
    checkRate(dto.rate);
    checkSchedule(BigInt(dto.credit), BigInt(dto.principal), dto.installments);
    await this.checkShares(dto.projectShares);
    if (await this.prisma.termLoan.findUnique({ where: { number: dto.number } })) throw new ConflictException(`Hợp đồng vay ${dto.number} đã có.`);
    const { installments, ...rest } = dto;
    return this.prisma.termLoan.create({ data: { ...this.termData(rest), bank: dto.bank, number: dto.number, credit: dto.credit, principal: dto.principal, installments: { create: installments.map((i) => ({ no: i.no, dueOn: new Date(i.dueOn), principal: i.principal, interest: i.interest ?? '0' })) } } });
  }

  /** The schedule is replaced only while nothing on it has been paid; after that each period is edited on its own. */
  @Patch('terms/:id')
  @Need('fin.cash')
  async editTerm(@Param('id', ParseUUIDPipe) id: string, @Body(body(TermFields)) dto: TermFields) {
    checkRate(dto.rate);
    const cur = await this.prisma.termLoan.findUnique({ where: { id }, include: { installments: true } });
    if (!cur) throw new NotFoundException('Không tìm thấy hợp đồng vay.');
    if (dto.number && dto.number !== cur.number && (await this.prisma.termLoan.findUnique({ where: { number: dto.number } }))) throw new ConflictException(`Hợp đồng vay ${dto.number} đã có.`);
    const { installments, ...rest } = dto;
    if (installments) {
      if (!installments.length) throw new BadRequestException('Lịch trả cần ít nhất một kỳ.');
      if (cur.installments.some((i) => big(i.paidPrincipal) + big(i.paidInterest) > 0n)) throw new ConflictException('Lịch trả đã có kỳ đã trả; sửa từng kỳ trong lịch trả.');
    }
    checkSchedule(BigInt(dto.credit ?? cur.credit.toFixed(0)), BigInt(dto.principal ?? cur.principal.toFixed(0)), installments ?? []);
    await this.checkShares(dto.projectShares);
    return this.prisma.$transaction(async (tx) => {
      if (installments) {
        await tx.termInstallment.deleteMany({ where: { loanId: id } });
        await tx.termInstallment.createMany({ data: installments.map((i) => ({ loanId: id, no: i.no, dueOn: new Date(i.dueOn), principal: i.principal, interest: i.interest ?? '0' })) });
      }
      return tx.termLoan.update({ where: { id }, data: this.termData(rest) });
    });
  }

  @Delete('terms/:id')
  @Need('fin.cash')
  async removeTerm(@Param('id', ParseUUIDPipe) id: string) {
    const paid = await this.prisma.termInstallment.count({ where: { loanId: id, OR: [{ paidPrincipal: { gt: 0 } }, { paidInterest: { gt: 0 } }] } });
    if (paid) throw new ConflictException('Hợp đồng đã có kỳ đã trả, không xoá được.');
    await this.prisma.termLoan.delete({ where: { id } }).catch(() => { throw new NotFoundException('Không tìm thấy hợp đồng vay.'); });
    return { ok: true };
  }

  @Patch('installments/:id')
  @Need('fin.cash')
  async editInstallment(@Param('id', ParseUUIDPipe) id: string, @Body(body(InstallmentPatch)) dto: InstallmentPatch) {
    if (!(await this.prisma.termInstallment.findUnique({ where: { id } }))) throw new NotFoundException('Không tìm thấy kỳ trả.');
    return this.prisma.termInstallment.update({ where: { id }, data: { ...dto, dueOn: dto.dueOn ? new Date(dto.dueOn) : undefined, paidOn: dto.paidOn === undefined ? undefined : date(dto.paidOn) } });
  }

  /** «Đánh dấu đã trả»: the period paid in full today. */
  @Post('installments/:id/paid')
  @Need('fin.cash')
  async markPaid(@Param('id', ParseUUIDPipe) id: string) {
    const i = await this.prisma.termInstallment.findUnique({ where: { id } });
    if (!i) throw new NotFoundException('Không tìm thấy kỳ trả.');
    return this.prisma.termInstallment.update({ where: { id }, data: { paidPrincipal: i.principal, paidInterest: i.interest, paidOn: new Date(vnDay(new Date())) } });
  }

  /** FIN-28 «Báo cáo lịch trả nợ»: receipts under credit lines and term-loan periods falling due in the window, plus all overdue. */
  @Get('schedule')
  @Need('fin.view', 'fin.cash')
  async schedule(@Query('from') from: string | undefined, @Query('to') to: string | undefined) {
    const today = vnDay(new Date());
    const start = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : `${today.slice(0, 8)}01`;
    const end = to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : addDays(`${addMonths(today.slice(0, 7), 1)}-01`, -1);
    const rows = (await dueRows(this.prisma, today)).filter((r) => (r.dueOn >= start && r.dueOn <= end) || r.state === 'overdue');
    const inWindow = rows.filter((r) => r.dueOn >= start && r.dueOn <= end);
    const sum = (xs: DueRow[], k: 'principal' | 'interest') => xs.reduce((s, r) => s + BigInt(r[k]), 0n).toString();
    return {
      from: start, to: end, today, rows,
      totals: { principal: sum(inWindow.filter((r) => r.state !== 'settled'), 'principal'), interest: sum(inWindow, 'interest'), count: inWindow.filter((r) => r.state !== 'settled').length, overdue: sum(rows.filter((r) => r.state === 'overdue'), 'principal') },
      banks: [...new Set(rows.map((r) => r.bank))].sort(),
    };
  }

  /** FI-05 «Điều kiện giải ngân»: the bank's checklist for a credit line or a term loan. */
  @Post('conditions')
  @Need('fin.cash')
  async addCondition(@Body(body(CreateCondition)) dto: CreateCondition) {
    if (!dto.limitId === !dto.termLoanId) throw new BadRequestException('Chọn một hạn mức hoặc một hợp đồng vay.');
    if (dto.limitId) await this.limit(dto.limitId);
    else if (!(await this.prisma.termLoan.findUnique({ where: { id: dto.termLoanId } }))) throw new NotFoundException('Không tìm thấy hợp đồng vay.');
    return conditionRow(await this.prisma.loanCondition.create({ data: { limitId: dto.limitId ?? null, termLoanId: dto.termLoanId ?? null, text: dto.text, dueOn: date(dto.dueOn), metOn: date(dto.metOn) } }));
  }

  @Patch('conditions/:id')
  @Need('fin.cash')
  async editCondition(@Param('id', ParseUUIDPipe) id: string, @Body(body(ConditionFields)) dto: ConditionFields) {
    if (!(await this.prisma.loanCondition.findUnique({ where: { id } }))) throw new NotFoundException('Không tìm thấy điều kiện giải ngân.');
    return conditionRow(await this.prisma.loanCondition.update({ where: { id }, data: { text: dto.text, dueOn: dto.dueOn === undefined ? undefined : date(dto.dueOn), metOn: dto.metOn === undefined ? undefined : date(dto.metOn) } }));
  }

  @Delete('conditions/:id')
  @Need('fin.cash')
  async removeCondition(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.loanCondition.delete({ where: { id } }).catch(() => { throw new NotFoundException('Không tìm thấy điều kiện giải ngân.'); });
    return { ok: true };
  }

  /** FI-05 «lãi vay phân bổ dự án»: interest paid so far, charged to each project by the loans' shares. */
  @Get('interest')
  @Need('fin.view', 'fin.cash')
  async interest() {
    const totals = new Map<string, bigint>();
    for (const r of await projectInterest(this.prisma)) totals.set(r.projectCode, (totals.get(r.projectCode) ?? 0n) + r.amount);
    return [...totals].sort(([a], [b]) => a.localeCompare(b)).map(([projectCode, amount]) => ({ projectCode, amount: amount.toString() }));
  }

  private async checkShares(shares?: ShareDto[]) {
    if (!shares) return;
    const problem = sharesProblem(shares);
    if (problem) throw new BadRequestException(problem);
    const known = await this.prisma.project.count({ where: { code: { in: shares.map((s) => s.projectCode) } } });
    if (known !== shares.length) throw new BadRequestException('Có dự án trong phân bổ lãi vay không tồn tại.');
  }

  private tx = (t: { limitId: string; kind: 'DRAW' | 'REPAY'; receiptNo: string; amount: Prisma.Decimal; on: Date; dueOn: Date | null }): LoanTx => ({ limitId: t.limitId, kind: t.kind, receiptNo: t.receiptNo, amount: big(t.amount), on: day(t.on)!, dueOn: day(t.dueOn) });

  private async limit(id: string) {
    const l = await this.prisma.creditLimit.findUnique({ where: { id } });
    if (!l) throw new NotFoundException('Không tìm thấy hạn mức.');
    return l;
  }

  private async uniqueLimit(number: string, except?: string) {
    const other = await this.prisma.creditLimit.findUnique({ where: { number } });
    if (other && other.id !== except) throw new ConflictException(`Hợp đồng hạn mức ${number} đã có.`);
  }

  private limitData(d: LimitFields) {
    return {
      ...d, projectShares: plainShares(d.projectShares), entityCode: d.entityCode === undefined ? undefined : d.entityCode || null, eligible: d.eligible === undefined ? undefined : d.eligible || null,
      asOf: d.asOf === undefined ? undefined : date(d.asOf), expiresOn: d.expiresOn === undefined ? undefined : date(d.expiresOn), renewedOn: d.renewedOn === undefined ? undefined : date(d.renewedOn),
      renewedToId: d.status && d.status !== 'RENEWED' ? null : d.renewedToId,
    };
  }

  private termData(d: Omit<TermFields, 'installments'>) {
    return {
      ...d, projectShares: plainShares(d.projectShares), entityCode: d.entityCode === undefined ? undefined : d.entityCode || null, projectCode: d.projectCode === undefined ? undefined : d.projectCode || null, rate: d.rate === undefined ? undefined : d.rate || null,
      signedOn: d.signedOn === undefined ? undefined : date(d.signedOn), drawnOn: d.drawnOn === undefined ? undefined : date(d.drawnOn), maturesOn: d.maturesOn === undefined ? undefined : date(d.maturesOn),
    };
  }
}

/** Every repayment still to make or made: open receipts by their due day, term periods by theirs. Shared by the report, the daily plan, cash and reminders. */
export async function dueRows(db: PrismaClient, today: string): Promise<DueRow[]> {
  const [limits, txs, terms] = await Promise.all([
    db.creditLimit.findMany({ select: { id: true, bank: true, number: true, entityCode: true } }),
    db.loanTransaction.findMany(),
    db.termLoan.findMany({ include: { installments: true } }),
  ]);
  const byId = new Map(limits.map((l) => [l.id, l]));
  const draws = new Map(txs.filter((t) => t.kind === 'DRAW').map((t) => [`${t.limitId}/${t.receiptNo}`, t]));
  const short: DueRow[] = receiptsOf(txs.map((t) => ({ limitId: t.limitId, kind: t.kind, receiptNo: t.receiptNo, amount: big(t.amount), on: day(t.on)!, dueOn: day(t.dueOn) })))
    .filter((r) => r.dueOn)
    .map((r) => {
      const l = byId.get(r.limitId)!, d = draws.get(`${r.limitId}/${r.receiptNo}`)!;
      const rate = d.rate ? Number(d.rate) : 0;
      const days = Math.max(0, (new Date(r.dueOn!).getTime() - new Date(r.drawnOn).getTime()) / 86_400_000);
      // Simple interest on what is still owed to the due day: an estimate, the bank's notice is the figure paid.
      const interest = r.left > 0n && rate ? BigInt(Math.round((Number(r.left) * rate * days) / 36500)) : 0n;
      return {
        type: 'SHORT', key: `${r.limitId}/${r.receiptNo}`, entityCode: l.entityCode, bank: l.bank, contract: l.number, receipt: r.receiptNo, note: d.note,
        drawnOn: r.drawnOn, dueOn: r.dueOn!, principal: (r.left > 0n ? r.left : r.drawn).toString(), rate: d.rate?.toString() ?? null, interest: interest.toString(),
        state: dueState(r.dueOn!, today, r.left), days: Math.round((new Date(r.dueOn!).getTime() - new Date(today).getTime()) / 86_400_000),
      };
    });
  const term: DueRow[] = terms.flatMap((t) => t.installments.map((i) => {
    const left = big(i.principal) + big(i.interest) - big(i.paidPrincipal) - big(i.paidInterest);
    return {
      type: 'TERM' as const, key: i.id, entityCode: t.entityCode, bank: t.bank, contract: t.number, receipt: `Kỳ trả số ${i.no}`, note: i.note,
      drawnOn: day(t.drawnOn), dueOn: day(i.dueOn)!, principal: (left > 0n ? big(i.principal) - big(i.paidPrincipal) : big(i.principal)).toString(), rate: t.rate?.toString() ?? null,
      interest: (left > 0n ? big(i.interest) - big(i.paidInterest) : big(i.interest)).toString(), state: dueState(day(i.dueOn)!, today, left),
      days: Math.round((i.dueOn.getTime() - new Date(today).getTime()) / 86_400_000),
    };
  }));
  return [...short, ...term].sort((a, b) => a.dueOn.localeCompare(b.dueOn));
}

const plainShares = (s?: ShareDto[]) => s?.map((x) => ({ projectCode: x.projectCode, percent: x.percent }));
const conditionRow = (c: { id: string; text: string; dueOn: Date | null; metOn: Date | null }) => ({ id: c.id, text: c.text, dueOn: day(c.dueOn), metOn: day(c.metOn) });

/**
 * Interest paid, by project and month. A credit line's interest is paid with each repayment, a term loan's with each
 * period. Shares on the loan decide the split; without shares the repayment's (or the term loan's) own project takes it all,
 * and interest with no project at all is left out.
 */
export async function projectInterest(db: Pick<PrismaClient, 'creditLimit' | 'termLoan'>, project?: string): Promise<{ projectCode: string; month: string; amount: bigint }[]> {
  const [limits, terms] = await Promise.all([
    db.creditLimit.findMany({ select: { projectShares: true, loans: { where: { kind: 'REPAY', interest: { gt: 0 } }, select: { on: true, interest: true, projectCode: true } } } }),
    db.termLoan.findMany({ select: { projectCode: true, projectShares: true, installments: { where: { paidInterest: { gt: 0 } }, select: { paidOn: true, dueOn: true, paidInterest: true } } } }),
  ]);
  const out: { projectCode: string; month: string; amount: bigint }[] = [];
  const add = (shares: Share[], own: string | null, on: Date, amount: bigint) => {
    const split = shares.length ? splitByShares(amount, shares) : own ? new Map([[own, amount]]) : new Map<string, bigint>();
    for (const [projectCode, v] of split) if (!project || projectCode === project) out.push({ projectCode, month: day(on)!.slice(0, 7), amount: v });
  };
  for (const l of limits) for (const t of l.loans) add(l.projectShares as unknown as Share[], t.projectCode, t.on, big(t.interest));
  for (const t of terms) for (const i of t.installments) add(t.projectShares as unknown as Share[], t.projectCode, i.paidOn ?? i.dueOn, big(i.paidInterest));
  return out;
}
