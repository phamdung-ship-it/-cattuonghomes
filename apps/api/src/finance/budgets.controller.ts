import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { can, type AccessClaims } from '@home/auth';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsNumber, IsNumberString, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import type { AuthedRequest } from '../auth/auth.guard';
import type { BudgetLine, BudgetScope, Prisma } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { BAN_CATEGORIES, OPERATING_CATEGORIES, banReport, forecastOf, LIVE_SPEND, usageOf } from './budgets';
import { fiscalYearOf, quarterAmounts } from './rules';

export const BUDGET_RULE = 'BUDGET_CHANGE';
export const BUDGET_TRANSFER_RULE = 'BUDGET_TRANSFER';
export const BUDGET_BAN_RULE = 'BUDGET_BAN';
export const BUDGET_TRANSFER_BAN_RULE = 'BUDGET_TRANSFER_BAN';
const SCOPES: BudgetScope[] = ['PROJECT', 'OPERATING', 'BAN'];
const CATEGORIES = [...OPERATING_CATEGORIES, ...BAN_CATEGORIES];
/** QT-13: Kế toán Ban and the Giám đốc Ban prepare the Ban's own budget; every other budget stays with finance. */
const mayEdit = (auth: AccessClaims, scope: BudgetScope) => can(auth, 'fin.budget') || (scope === 'BAN' && can(auth, 'sale.ban', 'sale.confirm'));
const mayView = (auth: AccessClaims, scope: BudgetScope) => can(auth, 'fin.view', 'fin.budget') || (scope === 'BAN' && can(auth, 'sale.ban', 'sale.confirm'));
const calendarYear = () => Number(vnDay(new Date()).slice(0, 4));

class LineFields {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 300) name?: string;
  @IsOptional() @IsString() @Length(0, 20) lotCode?: string | null;
  @IsOptional() @IsString() @Length(0, 20) costGroupCode?: string | null;
  @IsOptional() @IsString() @Length(0, 20) departmentCode?: string | null;
  @IsOptional() @IsIn(CATEGORIES) category?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(4) @IsNumber({}, { each: true }) quarters?: number[];
  /** BAN lines: twelve monthly amounts; their sum is the amount asked for. */
  @IsOptional() @IsArray() @ArrayMinSize(12) @ArrayMaxSize(12) @IsInt({ each: true }) @Min(0, { each: true }) months?: number[];
  /** The amount wanted; it waits for approval before spending is checked against it. */
  @IsOptional() @IsNumberString({ no_symbols: true }) amount?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) reason?: string;
}

class CreateLine extends LineFields {
  @IsIn(SCOPES) scope!: BudgetScope;
  @IsOptional() @IsString() @Length(1, 20) projectCode?: string;
  @IsOptional() @IsInt() @Min(2020) @Max(2100) fiscalYear?: number;
  @Transform(trim) @IsString() @Length(1, 300) declare name: string;
}

class SubmitDto {
  @IsIn(SCOPES) scope!: BudgetScope;
  @IsOptional() @IsString() project?: string;
  @IsOptional() @IsInt() year?: number;
  @Transform(trim) @IsString() @Length(1, 1000) reason!: string;
}

class TransferDto {
  /** BAN budgets move money within one month, 1…12. */
  @IsOptional() @IsInt() @Min(1) @Max(12) month?: number;
  @IsUUID() fromId!: string;
  @IsUUID() toId!: string;
  @IsNumberString({ no_symbols: true }) amount!: string;
  @Transform(trim) @IsString() @Length(1, 1000) reason!: string;
}

const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');
const scopeWhere = (scope: BudgetScope, project?: string, year?: number): Prisma.BudgetLineWhereInput => (scope === 'PROJECT' ? { scope, projectCode: project ?? '' } : { scope, fiscalYear: year ?? 0 });
const numbers = (xs: { toFixed(n: number): string }[]) => xs.map((x) => Number(x.toFixed(0)));
const sumOf = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const linkOf = (l: Pick<BudgetLine, 'scope' | 'projectCode' | 'fiscalYear'>) => (l.scope === 'PROJECT' ? `/ngan-sach?project=${l.projectCode}` : l.scope === 'BAN' ? `/ngan-sach-ban?year=${l.fiscalYear}` : `/ngan-sach?tab=operating&year=${l.fiscalYear}`);

/** FI-01: the project and operating budgets; changes go to BOD-01 in one batch, spending is checked only against approved amounts. */
@Controller('finance/budgets')
export class BudgetsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
  ) {
    for (const rule of [BUDGET_RULE, BUDGET_TRANSFER_RULE, BUDGET_BAN_RULE, BUDGET_TRANSFER_BAN_RULE]) {
      approvals.onApproved(rule, async (r) => {
        const ids = (r.payload as { lineIds?: string[] }).lineIds ?? [];
        const lines = await this.prisma.budgetLine.findMany({ where: { id: { in: ids }, approvalRequestId: r.id } });
        await this.prisma.$transaction(lines.map((l) => this.prisma.budgetLine.update({
          where: { id: l.id },
          data: { amount: l.pendingAmount ?? l.amount, ...(l.pendingMonths.length && { months: l.pendingMonths }), pendingMonths: [], pendingAmount: null, pendingReason: null, approvalRequestId: null, approvedAt: new Date() },
        })));
      });
    }
  }

  @Get()
  @Need('fin.view', 'fin.budget', 'sale.ban', 'sale.confirm')
  async list(@Query('scope') scope: BudgetScope, @Query('project') project: string | undefined, @Query('year') yearText: string | undefined, @Req() req: AuthedRequest) {
    if (!SCOPES.includes(scope)) throw new BadRequestException('Chọn ngân sách dự án hoặc ngân sách hoạt động.');
    if (!mayView(req.auth, scope)) throw new ForbiddenException('Bạn không có quyền xem ngân sách này.');
    const year = Number(yearText) || (scope === 'BAN' ? calendarYear() : fiscalYearOf(vnDay(new Date())));
    await this.release();
    const lines = await this.prisma.budgetLine.findMany({ where: scopeWhere(scope, project, year), orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
    const usage = await usageOf(this.prisma, lines);
    const forecast = await forecastOf(this.prisma, lines, usage);
    const rows = lines.map((l) => {
      const u = usage.get(l.id)!;
      return {
        id: l.id, name: l.name, lotCode: l.lotCode, costGroupCode: l.costGroupCode, departmentCode: l.departmentCode, category: l.category,
        amount: l.amount.toFixed(0), pendingAmount: l.pendingAmount?.toFixed(0) ?? null, pendingReason: l.pendingReason, inApproval: !!l.approvalRequestId, approvedAt: l.approvedAt,
        quarters: l.scope === 'OPERATING' ? quarterAmounts(big(l.amount), l.quarters.map(Number)).map(String) : [],
        months: numbers(l.months), pendingMonths: numbers(l.pendingMonths),
        committed: u.committed.toString(), spent: u.spent.toString(), actual: u.actual.toString(), used: u.used, state: u.state,
        forecast: forecast.get(l.id)?.toString() ?? null,
      };
    });
    const sum = (k: 'amount' | 'committed' | 'spent' | 'actual') => rows.reduce((s, r) => s + BigInt(r[k]), 0n).toString();
    return {
      scope, project: project ?? null, year, rows,
      totals: { amount: sum('amount'), committed: sum('committed'), spent: sum('spent'), actual: sum('actual'), forecast: rows.reduce((s, r) => s + BigInt(r.forecast ?? 0), 0n).toString() },
      pending: rows.filter((r) => r.pendingAmount !== null && !r.inApproval).length,
      inApproval: rows.filter((r) => r.inApproval).length,
      canEdit: mayEdit(req.auth, scope),
      categories: scope === 'BAN' ? BAN_CATEGORIES : OPERATING_CATEGORIES,
    };
  }

  @Post()
  @Need('fin.budget', 'sale.ban', 'sale.confirm')
  async create(@Body(body(CreateLine)) dto: CreateLine, @Req() req: AuthedRequest) {
    if (!mayEdit(req.auth, dto.scope)) throw new ForbiddenException('Bạn chỉ lập được ngân sách của Ban.');
    if (dto.scope === 'PROJECT' && !dto.projectCode) throw new BadRequestException('Chọn dự án.');
    if (dto.scope === 'OPERATING' && (!dto.fiscalYear || !dto.departmentCode || !dto.category)) throw new BadRequestException('Chọn năm tài chính, phòng và khoản mục.');
    if (dto.scope === 'BAN' && (!dto.fiscalYear || !dto.category || !BAN_CATEGORIES.includes(dto.category) || !dto.months)) throw new BadRequestException('Chọn năm, khoản mục của Ban và số tiền từng tháng.');
    if (dto.scope === 'BAN' && dto.departmentCode) throw new BadRequestException('Ngân sách của Ban không theo phòng.');
    if (dto.scope !== 'BAN' && dto.amount === undefined) throw new BadRequestException('Nhập số tiền.');
    await this.checkRefs(dto, dto.projectCode);
    const last = await this.prisma.budgetLine.aggregate({ where: scopeWhere(dto.scope, dto.projectCode, dto.fiscalYear), _max: { sortOrder: true } });
    return this.prisma.budgetLine.create({
      data: {
        scope: dto.scope, name: dto.name, projectCode: dto.scope === 'PROJECT' ? dto.projectCode! : null, fiscalYear: dto.scope === 'PROJECT' ? null : dto.fiscalYear!,
        lotCode: dto.lotCode || null, costGroupCode: dto.costGroupCode || null, departmentCode: dto.departmentCode || null, category: dto.category || null,
        quarters: dto.quarters ?? [], pendingMonths: dto.months ?? [], pendingAmount: dto.months ? String(sumOf(dto.months)) : dto.amount!, pendingReason: dto.reason || 'Lập mới', sortOrder: (last._max.sortOrder ?? 0) + 1,
      },
    });
  }

  /** Names and groupings change at once; a new amount waits for approval. Nothing changes while a batch is with BOD-01. */
  @Patch(':id')
  @Need('fin.budget', 'sale.ban', 'sale.confirm')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(LineFields)) dto: LineFields, @Req() req: AuthedRequest) {
    const cur = await this.find(id, req);
    if (cur.approvalRequestId) throw new ConflictException('Dòng này đang chờ duyệt; chờ kết quả rồi sửa.');
    if (cur.scope === 'BAN' && dto.category && !BAN_CATEGORIES.includes(dto.category)) throw new BadRequestException('Chọn khoản mục của Ban.');
    await this.checkRefs(dto, cur.projectCode);
    const { amount: typed, reason, months, ...rest } = dto;
    const amount = cur.scope === 'BAN' ? (months ? String(sumOf(months)) : undefined) : typed;
    const monthsChanged = !!months && months.join() !== numbers(cur.months).join();
    const wanted = (amount !== undefined && big(cur.amount) !== BigInt(amount)) || monthsChanged ? amount : undefined;
    if (wanted !== undefined && !reason) throw new BadRequestException('Ghi lý do điều chỉnh (Quy chế tài chính Điều 6).');
    return this.prisma.budgetLine.update({
      where: { id },
      data: {
        ...rest, ...(rest.lotCode !== undefined && { lotCode: rest.lotCode || null }), ...(rest.costGroupCode !== undefined && { costGroupCode: rest.costGroupCode || null }),
        ...(wanted !== undefined ? { pendingAmount: wanted, pendingReason: reason, ...(months && { pendingMonths: months }) } : amount !== undefined && { pendingAmount: null, pendingReason: null, pendingMonths: [] }),
      },
    });
  }

  @Delete(':id')
  @Need('fin.budget', 'sale.ban', 'sale.confirm')
  async remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const cur = await this.find(id, req);
    if (cur.approvedAt || cur.approvalRequestId) throw new ConflictException('Dòng đã duyệt hoặc đang chờ duyệt không xoá được; điều chỉnh số tiền về 0.');
    if (await this.prisma.spendRequest.count({ where: { budgetLineId: id } })) throw new ConflictException('Dòng đã có đề nghị chi.');
    await this.prisma.budgetLine.delete({ where: { id } });
    return { ok: true };
  }

  /** Every new line and change of one budget goes to approval together; the ruled amount is the total change. */
  @Post('submit')
  @Need('fin.budget', 'sale.ban', 'sale.confirm')
  async submit(@Body(body(SubmitDto)) dto: SubmitDto, @Req() req: AuthedRequest) {
    if (!mayEdit(req.auth, dto.scope)) throw new ForbiddenException('Bạn chỉ trình được ngân sách của Ban.');
    const lines = await this.prisma.budgetLine.findMany({ where: { ...scopeWhere(dto.scope, dto.project, dto.year), pendingAmount: { not: null }, approvalRequestId: null } });
    if (!lines.length) throw new BadRequestException('Không có thay đổi nào chờ trình.');
    const change = lines.reduce((s, l) => { const d = big(l.pendingAmount) - big(l.amount); return s + (d < 0n ? -d : d); }, 0n);
    const what = dto.scope === 'PROJECT' ? `ngân sách dự án ${dto.project}` : dto.scope === 'BAN' ? `ngân sách Ban Dự án Kinh doanh năm ${dto.year}` : `ngân sách hoạt động năm tài chính ${dto.year}`;
    const request = await this.approvals.submit({
      ruleCode: dto.scope === 'BAN' ? BUDGET_BAN_RULE : BUDGET_RULE, docRef: `BUDGET/${dto.scope}/${dto.project ?? dto.year}/${Date.now()}`, title: `Điều chỉnh ${what}: ${lines.length} dòng`,
      link: linkOf(lines[0]!),
      amount: Number(change), projectCode: dto.project ?? null, createdById: req.auth.sub, payload: { lineIds: lines.map((l) => l.id), reason: dto.reason },
    });
    await this.prisma.budgetLine.updateMany({ where: { id: { in: lines.map((l) => l.id) } }, data: { approvalRequestId: request.id } });
    return { approvalId: request.id, lines: lines.length };
  }

  /**
   * QT-TC-01 step 5: money moved from one approved line to another of the same budget; the share of the source
   * line picks BOD-01 (up to 10%) or the group. Only what the source has not committed can move.
   */
  @Post('transfer')
  @Need('fin.budget', 'sale.ban', 'sale.confirm')
  async transfer(@Body(body(TransferDto)) dto: TransferDto, @Req() req: AuthedRequest) {
    if (dto.fromId === dto.toId) throw new BadRequestException('Chọn hai dòng khác nhau.');
    const [from, to] = await Promise.all([this.find(dto.fromId, req), this.find(dto.toId, req)]);
    if (from.scope !== to.scope || from.projectCode !== to.projectCode || from.fiscalYear !== to.fiscalYear) throw new BadRequestException('Chỉ điều chuyển giữa các dòng của cùng một ngân sách.');
    if (!from.approvedAt || !to.approvedAt) throw new ConflictException('Chỉ điều chuyển giữa các dòng đã duyệt.');
    if (from.approvalRequestId || to.approvalRequestId || from.pendingAmount !== null || to.pendingAmount !== null) throw new ConflictException('Một trong hai dòng đang có thay đổi chờ trình hoặc chờ duyệt.');
    const amount = BigInt(dto.amount);
    const free = big(from.amount) - (await usageOf(this.prisma, [from])).get(from.id)!.committed;
    if (amount <= 0n || amount > free) throw new BadRequestException(`Dòng «${from.name}» còn ${free > 0n ? free.toString() : '0'} đ chưa cam kết để điều chuyển.`);
    const ban = from.scope === 'BAN';
    // QT-13 (b): the Ban's limit is a share of the item that receives; the Khối's (QT-TC-01) of the line that gives.
    const base = ban ? big(to.amount) : big(from.amount);
    const percent = base > 0n ? Number((amount * 10000n) / base) / 100 : 100;
    let fromMonths: number[] = [], toMonths: number[] = [];
    if (ban) {
      if (!dto.month) throw new BadRequestException('Chọn tháng điều chuyển.');
      fromMonths = numbers(from.months);
      toMonths = numbers(to.months);
      if (BigInt(fromMonths[dto.month - 1] ?? 0) < amount) throw new BadRequestException(`Khoản mục «${from.name}» tháng ${dto.month} chỉ còn ${fromMonths[dto.month - 1] ?? 0} đ.`);
      fromMonths[dto.month - 1]! -= Number(amount);
      toMonths[dto.month - 1]! += Number(amount);
    }
    const request = await this.approvals.submit({
      ruleCode: ban ? BUDGET_TRANSFER_BAN_RULE : BUDGET_TRANSFER_RULE, docRef: `BUDGET/TRANSFER/${from.id}/${Date.now()}`,
      title: `Điều chuyển ${Number(amount).toLocaleString('vi-VN')} đ từ «${from.name}» sang «${to.name}»${ban ? ` tháng ${dto.month}` : ''}`.slice(0, 300),
      link: linkOf(from), amount: Number(amount), percent, projectCode: from.projectCode, createdById: req.auth.sub, payload: { lineIds: [from.id, to.id], reason: dto.reason },
    });
    const why = `Điều chuyển: ${dto.reason}`;
    await this.prisma.$transaction([
      this.prisma.budgetLine.update({ where: { id: from.id }, data: { pendingAmount: (big(from.amount) - amount).toString(), pendingMonths: fromMonths, pendingReason: why, approvalRequestId: request.id } }),
      this.prisma.budgetLine.update({ where: { id: to.id }, data: { pendingAmount: (big(to.amount) + amount).toString(), pendingMonths: toMonths, pendingReason: why, approvalRequestId: request.id } }),
    ]);
    return { approvalId: request.id, percent };
  }

  /** QT-13 step 7: the Ban's budget execution for a month: spent, committed and left per item, and the forecast to the quarter's end. */
  @Get('ban-report')
  @Need('fin.view', 'fin.budget', 'sale.ban', 'sale.confirm')
  async banExecution(@Query('year') yearText: string | undefined, @Query('month') monthText: string | undefined) {
    const year = Number(yearText) || calendarYear();
    const month = Math.min(12, Math.max(1, Number(monthText) || Number(vnDay(new Date()).slice(5, 7))));
    const lines = await this.prisma.budgetLine.findMany({ where: { scope: 'BAN', fiscalYear: year, approvedAt: { not: null } }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
    const spends = await this.prisma.spendRequest.findMany({ where: { budgetLineId: { in: lines.map((l) => l.id) }, status: { in: LIVE_SPEND } }, select: { budgetLineId: true, amount: true, paidAmount: true, dueOn: true } });
    const outside = await this.prisma.spendRequest.count({ where: { overBudget: true, status: { in: LIVE_SPEND }, dueOn: { gte: new Date(`${year}-01-01`), lt: new Date(`${year + 1}-01-01`) }, budgetLine: { scope: 'BAN' } } });
    return { year, month, outside, ...banReport(lines.map((l) => ({ id: l.id, name: l.name, category: l.category ?? '', months: numbers(l.months) })), spends.map((x) => ({ lineId: x.budgetLineId!, amount: Number(x.amount), paid: Number(x.paidAmount), month: x.dueOn.getUTCFullYear() === year ? x.dueOn.getUTCMonth() + 1 : x.dueOn.getUTCFullYear() < year ? 0 : 13 })), month) };
  }

  /** A batch turned down or withdrawn goes back to being editable. */
  private async release() {
    const held = await this.prisma.budgetLine.findMany({ where: { approvalRequestId: { not: null } }, select: { approvalRequestId: true }, distinct: ['approvalRequestId'] });
    if (!held.length) return;
    const closed = await this.prisma.approvalRequest.findMany({ where: { id: { in: held.map((h) => h.approvalRequestId!) }, status: { in: ['REJECTED', 'CANCELLED'] } }, select: { id: true } });
    if (!closed.length) return;
    const ids = closed.map((c) => c.id);
    // A transfer turned down leaves nothing pending: its two amounts only ever existed as a pair.
    const transfers = (await this.prisma.approvalRequest.findMany({ where: { id: { in: ids }, ruleCode: { in: [BUDGET_TRANSFER_RULE, BUDGET_TRANSFER_BAN_RULE] } }, select: { id: true } })).map((r) => r.id);
    if (transfers.length) await this.prisma.budgetLine.updateMany({ where: { approvalRequestId: { in: transfers } }, data: { pendingAmount: null, pendingReason: null, pendingMonths: [] } });
    await this.prisma.budgetLine.updateMany({ where: { approvalRequestId: { in: ids } }, data: { approvalRequestId: null } });
  }

  private async checkRefs(dto: LineFields, project: string | null | undefined) {
    if (dto.lotCode && !(project && (await this.prisma.lot.findUnique({ where: { projectCode_code: { projectCode: project, code: dto.lotCode } } })))) throw new BadRequestException('Gói không có trong dự án.');
    if (dto.costGroupCode && !(await this.prisma.costGroup.findUnique({ where: { code: dto.costGroupCode } }))) throw new BadRequestException('Không có nhóm chi phí này.');
    if (dto.departmentCode && !(await this.prisma.department.findUnique({ where: { code: dto.departmentCode } }))) throw new BadRequestException('Không có phòng này.');
  }

  private async find(id: string, req: AuthedRequest): Promise<BudgetLine> {
    const cur = await this.prisma.budgetLine.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy dòng ngân sách.');
    if (!mayEdit(req.auth, cur.scope)) throw new ForbiddenException('Bạn chỉ sửa được ngân sách của Ban.');
    return cur;
  }
}
