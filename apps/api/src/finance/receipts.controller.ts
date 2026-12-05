import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { can } from '@home/auth';
import { body, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsNumberString, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { pageArgs, paged, searchWhere, type ListQuery } from '../common/list';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { nextCode } from '../sale/common';
import { day } from '../schedule/schedule.service';
import { bankAccountsOf } from './cash.controller';
import { cashGroups, checkCashGroup } from './cash-groups';
import { assertOpen } from './close';
import { LoansController } from './loans.controller';
import { isLoanIn, MONTH_LINE } from './plans';
import { addMonths } from './rules';
import { amountOf, dateOf, readRows, writeSheet } from './sheets';

class ReceiptDto {
  @IsDateString({ strict: true }) receivedOn!: string;
  @IsNumberString({ no_symbols: true }) amount!: string;
  @IsUUID() accountId!: string;
  /** «Thu theo kế hoạch»: an approved line of the monthly receipts plan; without it the receipt is typed by hand. */
  @IsOptional() @IsUUID() planLineId?: string;
  @IsOptional() @IsString() @Length(1, 20) entityCode?: string;
  // free text: a name from the cash-flow group catalogue (cash-groups.ts), checked against it on write.
  @IsOptional() @IsString() @Length(1, 120) category?: string;
  @IsOptional() @IsString() @Length(0, 20) projectCode?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) counterparty?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) content?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 60) voucherNo?: string;
  @IsOptional() @IsUUID() creditLimitId?: string;
  @IsOptional() @IsUUID() termLoanId?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 80) drawdownNo?: string;
  @IsOptional() @IsDateString({ strict: true }) loanDueOn?: string;
}

/** «Sửa phiếu thu»: what a receipt keeps of its own; the plan line, group and legal entity stay. */
class EditReceiptDto {
  @IsOptional() @IsDateString({ strict: true }) receivedOn?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) amount?: string;
  @IsOptional() @IsUUID() accountId?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) counterparty?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) content?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 60) voucherNo?: string;
}

const IMPORT_COLUMNS = ['Mã khoản thu kế hoạch', 'Pháp nhân', 'Nhóm thu', 'Đối tượng', 'Còn phải thu', 'Ngày thu', 'Số tiền', 'Tài khoản', 'Số chứng từ', 'Nội dung'];

const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');

/** FIN-09 «Ghi nhận thu» of the Khối's app: money received, against the receipts plan or by hand, into a registered account. */
@Controller('finance/receipts')
export class CashReceiptsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Need('fin.view', 'fin.cash', 'fin.pay')
  async list(@Query() q: ListQuery & { month?: string }, @Req() req: AuthedRequest) {
    const month = q.month && /^\d{4}-\d{2}$/.test(q.month) ? q.month : undefined;
    // The voucher number is what people type to find a receipt; rows written before it was indexed are found by it too.
    const text = q.q?.trim();
    const where = { ...(text ? { OR: [searchWhere(text), { voucherNo: { contains: text, mode: 'insensitive' as const } }] } : {}), ...(month && { receivedOn: { gte: new Date(`${month}-01`), lt: new Date(`${addMonths(month, 1)}-01`) } }) };
    const [page, sum] = await Promise.all([
      paged(this.prisma.cashReceipt.findMany({ where, ...pageArgs(q, ['receivedOn', 'code', 'amount'], 'receivedOn:desc', 'code') }), this.prisma.cashReceipt.count({ where })),
      this.prisma.cashReceipt.aggregate({ where, _sum: { amount: true } }),
    ]);
    const names = new Map((await this.prisma.legalEntity.findMany({ select: { code: true, name: true } })).map((e) => [e.code, e.name]));
    return {
      ...page, total: page.total, sum: big(sum._sum.amount).toString(), canEdit: can(req.auth, 'fin.cash', 'fin.pay'),
      items: page.items.map((r) => ({ ...r, amount: r.amount.toFixed(0), receivedOn: day(r.receivedOn), loanDueOn: day(r.loanDueOn), entityName: names.get(r.entityCode) ?? r.entityCode })),
    };
  }

  /** What the form picks from: approved receipt-plan lines still open, receipt groups, accounts, credit lines and term loans. */
  @Get('options')
  @Need('fin.view', 'fin.cash', 'fin.pay')
  async options(@Query('month') month: string | undefined) {
    const m = month && /^\d{4}-\d{2}$/.test(month) ? month : vnDay(new Date()).slice(0, 7);
    const [lines, accounts, limits, terms, groups] = await Promise.all([
      this.prisma.cashPlanLine.findMany({ where: { planned: true, ...MONTH_LINE, direction: 'IN', month: m, approvedAt: { not: null } }, orderBy: [{ entityCode: 'asc' }, { category: 'asc' }] }),
      bankAccountsOf(this.prisma),
      this.prisma.creditLimit.findMany({ where: { status: 'ACTIVE' }, select: { id: true, entityCode: true, bank: true, number: true }, orderBy: { bank: 'asc' } }),
      this.prisma.termLoan.findMany({ select: { id: true, entityCode: true, bank: true, number: true }, orderBy: { bank: 'asc' } }),
      cashGroups(this.prisma, 'IN'),
    ]);
    const received = await this.receivedOn(lines.map((l) => l.id));
    return {
      month: m, groups, loanGroups: (await cashGroups(this.prisma, 'IN', true)).filter(isLoanIn),
      lines: lines.map((l) => {
        const left = big(l.approvedAmount ?? l.amount) - (received.get(l.id) ?? 0n);
        return { id: l.id, entityCode: l.entityCode, category: l.category, counterparty: l.counterparty, note: l.note, projectCode: l.projectCode, approved: big(l.approvedAmount ?? l.amount).toString(), left: left.toString() };
      }).filter((l) => BigInt(l.left) > 0n),
      accounts: accounts.map((a) => ({ id: a.id, label: `${a.bank} ${a.number}`, entityCode: a.entity?.code ?? null })),
      limits: limits.map((l) => ({ id: l.id, entityCode: l.entityCode, label: `${l.bank} · ${l.number}` })),
      terms: terms.map((t) => ({ id: t.id, entityCode: t.entityCode, label: `${t.bank} · ${t.number}` })),
    };
  }

  @Post()
  @Need('fin.cash', 'fin.pay')
  async create(@Body(body(ReceiptDto)) dto: ReceiptDto, @Req() req: AuthedRequest) {
    if (dto.receivedOn > vnDay(new Date())) throw new BadRequestException('Ngày thu không được sau hôm nay.');
    await assertOpen(this.prisma, dto.receivedOn);
    const amount = BigInt(dto.amount);
    if (amount <= 0n) throw new BadRequestException('Số tiền thu phải lớn hơn 0.');
    let entityCode = dto.entityCode, category = dto.category, projectCode = dto.projectCode || null, counterparty = dto.counterparty ?? '';
    if (dto.planLineId) {
      const line = await this.prisma.cashPlanLine.findFirst({ where: { id: dto.planLineId, planned: true, ...MONTH_LINE, direction: 'IN' } });
      if (!line) throw new NotFoundException('Không tìm thấy khoản kế hoạch thu.');
      if (!line.approvedAt || line.supersededAt) throw new ConflictException('Chỉ ghi nhận thu theo khoản kế hoạch thu tháng đã duyệt.');
      const left = big(line.approvedAmount ?? line.amount) - ((await this.receivedOn([line.id])).get(line.id) ?? 0n);
      if (amount > left) throw new BadRequestException(`Số thu vượt giá trị phải thu của khoản kế hoạch. Còn lại: ${left.toLocaleString('vi-VN')} đ.`);
      entityCode = line.entityCode ?? entityCode;
      category = line.category;
      projectCode = projectCode ?? line.projectCode;
      counterparty = counterparty || line.counterparty;
    } else {
      if (!category) throw new BadRequestException('Chọn nhóm thu.');
      await checkCashGroup(this.prisma, 'IN', category);
    }
    if (!entityCode) throw new BadRequestException('Chọn pháp nhân.');
    const account = (await bankAccountsOf(this.prisma)).find((a) => a.id === dto.accountId);
    if (!account) throw new BadRequestException('Chọn tài khoản nhận trong danh mục tài khoản ngân hàng.');
    if (account.entity?.code !== entityCode) throw new BadRequestException('Tài khoản nhận không thuộc pháp nhân của khoản thu.');

    // A loan received names its contract: the credit line and the receipt («khế ước»), or a term loan, and when it falls due.
    const loan = isLoanIn(category);
    if (loan) {
      if (!counterparty) throw new BadRequestException('Khoản thu vay bắt buộc ghi đối tượng (ngân hàng cho vay).');
      if (!dto.creditLimitId && !dto.termLoanId) throw new BadRequestException('Khoản thu vay bắt buộc chọn hợp đồng hạn mức hoặc hợp đồng vay trung dài hạn.');
      if (!dto.drawdownNo) throw new BadRequestException('Khoản thu vay bắt buộc nhập số khế ước.');
      if (!dto.loanDueOn) throw new BadRequestException('Khoản thu vay bắt buộc nhập ngày đến hạn trả.');
      const owner = dto.creditLimitId ? await this.prisma.creditLimit.findUnique({ where: { id: dto.creditLimitId } }) : await this.prisma.termLoan.findUnique({ where: { id: dto.termLoanId! } });
      if (!owner) throw new NotFoundException('Không tìm thấy hợp đồng vay.');
      if (owner.entityCode && owner.entityCode !== entityCode) throw new BadRequestException('Hợp đồng vay không thuộc pháp nhân của khoản thu.');
    }
    const draw = loan && dto.creditLimitId
      ? await new LoansController(this.prisma).addTransaction({ limitId: dto.creditLimitId, kind: 'DRAW', on: dto.receivedOn, receiptNo: dto.drawdownNo!, amount: dto.amount, dueOn: dto.loanDueOn, projectCode, note: dto.content ?? '' })
      : null;
    try {
      const code = await nextCode(this.prisma.cashReceipt, 'PT');
      return await this.prisma.cashReceipt.create({
        data: {
          code, receivedOn: new Date(dto.receivedOn), amount: dto.amount, accountId: account.id, account: `${account.bank} ${account.number}`, entityCode, planLineId: dto.planLineId ?? null, category, projectCode,
          counterparty, content: dto.content ?? '', voucherNo: dto.voucherNo ?? '',
          ...(loan && { creditLimitId: dto.creditLimitId ?? null, termLoanId: dto.creditLimitId ? null : dto.termLoanId ?? null, drawdownNo: dto.drawdownNo!, loanDueOn: new Date(dto.loanDueOn!) }),
          loanTransactionId: draw?.id ?? null, search: searchText(code, counterparty, dto.content ?? '', category), createdById: req.auth.sub,
        },
      });
    } catch (e) {
      if (draw) await this.prisma.loanTransaction.delete({ where: { id: draw.id } });
      throw e;
    }
  }

  @Patch(':id')
  @Need('fin.cash', 'fin.pay')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(EditReceiptDto)) dto: EditReceiptDto) {
    const r = await this.prisma.cashReceipt.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Không tìm thấy phiếu thu.');
    const on = dto.receivedOn ?? day(r.receivedOn)!;
    if (on > vnDay(new Date())) throw new BadRequestException('Ngày thu không được sau hôm nay.');
    await assertOpen(this.prisma, day(r.receivedOn)!);
    await assertOpen(this.prisma, on);
    const amount = BigInt(dto.amount ?? r.amount.toFixed(0));
    if (amount <= 0n) throw new BadRequestException('Số tiền thu phải lớn hơn 0.');
    // shortcut: a loan receipt wrote its drawdown on the credit line; it is deleted and entered again to move date or amount.
    if (r.loanTransactionId && (amount !== big(r.amount) || on !== day(r.receivedOn))) throw new ConflictException('Khoản thu vay đã ghi giải ngân trên hạn mức: xoá và ghi nhận lại để đổi ngày hoặc số tiền.');
    if (r.planLineId && amount !== big(r.amount)) {
      const line = await this.prisma.cashPlanLine.findUnique({ where: { id: r.planLineId } });
      const left = big(line?.approvedAmount ?? line?.amount) - ((await this.receivedOn([r.planLineId])).get(r.planLineId) ?? 0n) + big(r.amount);
      if (amount > left) throw new BadRequestException(`Số thu vượt giá trị phải thu của khoản kế hoạch. Còn lại: ${left.toLocaleString('vi-VN')} đ.`);
    }
    const account = dto.accountId ? (await bankAccountsOf(this.prisma)).find((a) => a.id === dto.accountId) : null;
    if (dto.accountId && !account) throw new BadRequestException('Chọn tài khoản nhận trong danh mục tài khoản ngân hàng.');
    if (account && account.entity?.code !== r.entityCode) throw new BadRequestException('Tài khoản nhận không thuộc pháp nhân của khoản thu.');
    const counterparty = dto.counterparty ?? r.counterparty, content = dto.content ?? r.content;
    const saved = await this.prisma.cashReceipt.update({
      where: { id },
      data: {
        receivedOn: new Date(on), amount: amount.toString(), counterparty, content, voucherNo: dto.voucherNo ?? r.voucherNo,
        ...(account && { accountId: account.id, account: `${account.bank} ${account.number}` }), search: searchText(r.code, counterparty, content, r.category),
      },
    });
    return { ...saved, amount: saved.amount.toFixed(0), receivedOn: day(saved.receivedOn) };
  }

  /** The template lists the approved receipt-plan lines still open, so a row names its line by the first column. */
  @Get('import/template')
  @Need('fin.view', 'fin.cash', 'fin.pay')
  async importTemplate(@Res() res: Response) {
    const lines = await this.prisma.cashPlanLine.findMany({ where: { planned: true, ...MONTH_LINE, direction: 'IN', approvedAt: { not: null } }, orderBy: [{ month: 'desc' }, { entityCode: 'asc' }], take: 2000 });
    const received = await this.receivedOn(lines.map((l) => l.id));
    const rows = lines.map((l) => ({ l, left: big(l.approvedAmount ?? l.amount) - (received.get(l.id) ?? 0n) })).filter((x) => x.left > 0n)
      .map(({ l, left }) => ({ 'Mã khoản thu kế hoạch': l.id, 'Pháp nhân': l.entityCode ?? '', 'Nhóm thu': `${l.category} · ${l.month.slice(5)}/${l.month.slice(0, 4)}`, 'Đối tượng': l.counterparty, 'Còn phải thu': Number(left), 'Ngày thu': '', 'Số tiền': '', 'Tài khoản': '', 'Số chứng từ': '', 'Nội dung': l.note }));
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent('Mau-ghi-nhan-thu.xlsx')}`);
    res.send(await writeSheet('Ghi nhận thu', IMPORT_COLUMNS.map((c) => ({ header: c, key: c, width: c === 'Mã khoản thu kế hoạch' ? 38 : 20 })), rows));
  }

  @Post('import/preview')
  @HttpCode(200)
  @Need('fin.cash', 'fin.pay')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  async importPreview(@UploadedFile() upload: Express.Multer.File | undefined) {
    const rows = await this.readImport(upload);
    return { rows: rows.map((r) => ({ row: r.row, status: r.errors.length ? 'error' : 'ok', errors: r.errors, labels: { entity: r.entityCode, item: r.category, month: r.dto.receivedOn, content: r.dto.content || r.dto.voucherNo, amount: r.dto.amount ? Number(r.dto.amount) : null } })) };
  }

  /** Each row is written as «Ghi nhận thu» would write it, so the plan's remaining amount and the period lock hold row by row. */
  @Post('import/commit')
  @HttpCode(200)
  @Need('fin.cash', 'fin.pay')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  async importCommit(@UploadedFile() upload: Express.Multer.File | undefined, @Body() b: Record<string, string>, @Req() req: AuthedRequest) {
    const wanted = new Set(String(b.rows ?? '').split(',').map(Number).filter(Boolean));
    const failed: { row: number; message: string }[] = [];
    let created = 0;
    for (const r of (await this.readImport(upload)).filter((x) => wanted.has(x.row))) {
      if (r.errors.length) { failed.push({ row: r.row, message: r.errors.join(' · ') }); continue; }
      try { await this.create(r.dto as ReceiptDto, req); created++; } catch (e) { failed.push({ row: r.row, message: (e as Error).message }); }
    }
    return { created, failed };
  }

  private async readImport(upload: Express.Multer.File | undefined) {
    if (!upload) throw new BadRequestException('Chọn file Excel.');
    const raw = await readRows(upload.buffer).catch(() => { throw new BadRequestException('File không đọc được; dùng file mẫu .xlsx.'); });
    const ids = raw.map((r) => (r['mã khoản thu kế hoạch'] ?? '').trim()).filter((x) => /^[0-9a-f-]{36}$/i.test(x));
    const [lines, accounts] = await Promise.all([this.prisma.cashPlanLine.findMany({ where: { id: { in: ids }, planned: true, direction: 'IN' } }), bankAccountsOf(this.prisma)]);
    const received = await this.receivedOn(ids);
    const today = vnDay(new Date());
    // The template lists every open line; a row without a date or amount is one the person did not fill, not an error.
    return raw.map((r, i) => ({ r, row: i + 2 })).filter(({ r }) => r['ngày thu'] || r['số tiền']).map(({ r, row }) => {
      const errors: string[] = [];
      const id = (r['mã khoản thu kế hoạch'] ?? '').trim();
      const line = lines.find((l) => l.id === id);
      if (!line) errors.push(id ? 'Không tìm thấy khoản kế hoạch thu' : 'Thiếu mã khoản thu kế hoạch');
      else if (!line.approvedAt || line.supersededAt) errors.push('Khoản kế hoạch thu chưa duyệt hoặc đã được điều chỉnh');
      const receivedOn = dateOf(r['ngày thu'] ?? '');
      if (!receivedOn) errors.push('Ngày thu ghi dd/mm/yyyy');
      else if (receivedOn > today) errors.push('Ngày thu không được sau hôm nay');
      const amount = amountOf(r['số tiền'] ?? '');
      if (!amount || BigInt(amount) <= 0n) errors.push('Số tiền phải lớn hơn 0');
      else if (line && BigInt(amount) > big(line.approvedAmount ?? line.amount) - (received.get(line.id) ?? 0n)) errors.push('Số thu vượt giá trị còn phải thu của khoản kế hoạch');
      const accountText = (r['tài khoản'] ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
      const account = accounts.find((a) => a.entity?.code === line?.entityCode && (a.number.toLowerCase() === accountText || `${a.bank} ${a.number}`.toLowerCase() === accountText));
      if (!account) errors.push(accountText ? `Tài khoản «${r['tài khoản']}» không phải tài khoản của pháp nhân` : 'Thiếu tài khoản nhận');
      return {
        row, errors, entityCode: line?.entityCode ?? undefined, category: line?.category,
        dto: { planLineId: line?.id, receivedOn: receivedOn ?? '', amount: amount ?? '', accountId: account?.id ?? '', voucherNo: (r['số chứng từ'] ?? '').slice(0, 60), content: (r['nội dung'] ?? '').slice(0, 1000) },
      };
    });
  }

  @Delete(':id')
  @Need('fin.cash', 'fin.pay')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const r = await this.prisma.cashReceipt.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Không tìm thấy phiếu thu.');
    await assertOpen(this.prisma, day(r.receivedOn)!);
    if (r.loanTransactionId) await new LoansController(this.prisma).removeTransaction(r.loanTransactionId).catch((e: { status?: number }) => { if (e.status !== 404) throw e; });
    await this.prisma.cashReceipt.delete({ where: { id } });
    return { ok: true };
  }

  private async receivedOn(lineIds: string[]) {
    const rows = lineIds.length ? await this.prisma.cashReceipt.groupBy({ by: ['planLineId'], where: { planLineId: { in: lineIds } }, _sum: { amount: true } }) : [];
    return new Map(rows.map((r) => [r.planLineId!, big(r._sum.amount)]));
  }
}
