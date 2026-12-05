import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Req, Res } from '@nestjs/common';
import ExcelJS from 'exceljs';
import type { Response } from 'express';
import { body, fold, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsNumberString, IsOptional, IsString, IsUUID, Length, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import type { AuthedRequest } from '../auth/auth.guard';
import type { SpendRequest } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { assertOpen } from './close';
import { PAYABLE, payOut } from './spends.controller';
import { nextNumber } from '../common/codes';

export const TRANSFER_RULE = 'BANK_TRANSFER';
const LIVE = ['DRAFT', 'IN_APPROVAL', 'READY'] as const;

class ItemDto {
  @IsUUID() requestId!: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) amount?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) bank?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 40) accountNo?: string;
}
class CreateDto {
  @Transform(trim) @IsString() @Length(1, 200) account!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => ItemDto) items!: ItemDto[];
}
class SentDto {
  @IsDateString({ strict: true }) sentOn!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 60) voucherNo?: string;
}

const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');

/** «Vietcombank 0011004455667» or «0011004455667 - Vietcombank»: the digits are the account, the rest the bank. */
export function splitAccount(text: string): { bank: string; accountNo: string } | null {
  const m = /(\d[\d .]{5,24}\d)/.exec(text);
  if (!m) return null;
  const accountNo = m[1]!.replace(/[ .]/g, '');
  const bank = text.replace(m[1]!, '').replace(/^[\s\-–:,]+|[\s\-–:,]+$/g, '').trim();
  return bank ? { bank, accountNo } : null;
}

/**
 * QT-TC-02 step 4–5: FIN-02 gathers approved requests into one bank order; it is signed in two layers (FIN-01, then
 * BOD-01 or the group above the threshold) on `BANK_TRANSFER`, the bank file goes out, and marking it sent pays every line.
 */
@Controller('finance/transfers')
export class TransfersController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {
    approvals.onApproved(TRANSFER_RULE, async (r) => {
      const order = await this.prisma.transferOrder.findFirst({ where: { approvalRequestId: r.id, status: 'IN_APPROVAL' } });
      if (!order) return;
      await this.prisma.transferOrder.update({ where: { id: order.id }, data: { status: 'READY' } });
      await this.notifications.notify([order.createdById], { title: `Lệnh chuyển tiền ${order.code} đã ký đủ 2 lớp`, body: 'Tải tệp gửi ngân hàng', link: `/lenh-chuyen-tien?id=${order.id}` });
    });
  }

  @Get()
  @Need('fin.pay', 'fin.view')
  async list() {
    await this.release();
    const orders = await this.prisma.transferOrder.findMany({ include: { items: true }, orderBy: { createdAt: 'desc' }, take: 200 });
    const busy = new Map<string, bigint>();
    for (const o of orders) if ((LIVE as readonly string[]).includes(o.status)) for (const i of o.items) busy.set(i.requestId, (busy.get(i.requestId) ?? 0n) + big(i.amount));
    const open = await this.prisma.spendRequest.findMany({ where: { status: { in: PAYABLE } }, orderBy: { dueOn: 'asc' } });
    const banks = await this.payees(open);
    const candidates = open
      .map((s) => ({ s, left: big(s.amount) - big(s.paidAmount) - (busy.get(s.id) ?? 0n) }))
      .filter((x) => x.left > 0n)
      .map(({ s, left }) => ({ id: s.id, code: s.code, payee: s.payee, purpose: s.purpose, projectCode: s.projectCode, dueOn: day(s.dueOn), left: left.toString(), ...(banks.get(s.id) ?? { bank: '', accountNo: '' }) }));
    const accounts = await this.prisma.projectAccount.findMany({ orderBy: [{ projectCode: 'asc' }, { bank: 'asc' }], select: { projectCode: true, owner: true, bank: true, number: true } });
    return {
      orders: orders.map((o) => ({ id: o.id, code: o.code, account: o.account, status: o.status, sentOn: day(o.sentOn), createdAt: o.createdAt, count: o.items.length, total: o.items.reduce((s, i) => s + big(i.amount), 0n).toString(), approvalRequestId: o.approvalRequestId, items: o.items.map((i) => ({ ...i, amount: i.amount.toFixed(0) })) })),
      candidates,
      accounts: accounts.map((a) => ({ value: `${a.bank} ${a.number}`, label: `${a.bank} ${a.number} · ${a.owner}${a.projectCode ? ` · dự án ${a.projectCode}` : ''}` })),
    };
  }

  @Post()
  @Need('fin.pay')
  async create(@Body(body(CreateDto)) dto: CreateDto, @Req() req: AuthedRequest) {
    const ids = dto.items.map((i) => i.requestId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Một đề nghị chỉ có một dòng trong lệnh.');
    const spends = new Map((await this.prisma.spendRequest.findMany({ where: { id: { in: ids } } })).map((s) => [s.id, s]));
    const held = await this.prisma.transferItem.groupBy({ by: ['requestId'], where: { requestId: { in: ids }, order: { status: { in: [...LIVE] } } }, _sum: { amount: true } });
    const busy = new Map(held.map((h) => [h.requestId, big(h._sum.amount)]));
    const banks = await this.payees([...spends.values()]);
    const items = dto.items.map((i) => {
      const s = spends.get(i.requestId);
      if (!s || !PAYABLE.includes(s.status)) throw new BadRequestException('Chỉ đưa vào lệnh các đề nghị đã duyệt, chưa chi đủ.');
      const left = big(s.amount) - big(s.paidAmount) - (busy.get(s.id) ?? 0n);
      const amount = i.amount ? BigInt(i.amount) : left;
      if (amount <= 0n || amount > left) throw new BadRequestException(`${s.code}: số chuyển phải lớn hơn 0 và không quá ${left.toString()} đ còn lại.`);
      const known = banks.get(s.id);
      const bank = i.bank || known?.bank || '';
      const accountNo = i.accountNo || known?.accountNo || '';
      if (!bank || !/^\d{6,24}$/.test(accountNo)) throw new BadRequestException(`${s.code}: thiếu ngân hàng hoặc số tài khoản của ${s.payee}.`);
      return { requestId: s.id, payee: s.payee, bank, accountNo, amount: amount.toString(), content: `${s.code} ${s.purpose}`.slice(0, 200) };
    });
    const year = vnDay(new Date()).slice(0, 4);
    const last = await this.prisma.transferOrder.findFirst({ where: { code: { startsWith: `LCT-${year}-` } }, orderBy: { code: 'desc' }, select: { code: true } });
    return this.prisma.transferOrder.create({ data: { code: `LCT-${year}-${String(nextNumber(last, `LCT-${year}-`)).padStart(4, '0')}`, account: dto.account, createdById: req.auth.sub, items: { create: items } }, include: { items: true } });
  }

  @Delete(':id')
  @Need('fin.pay')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const o = await this.find(id);
    if (o.status !== 'DRAFT') throw new ConflictException('Chỉ xoá được lệnh chưa trình ký.');
    await this.prisma.transferOrder.delete({ where: { id } });
    return { ok: true };
  }

  @Post(':id/submit')
  @Need('fin.pay')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const o = await this.find(id);
    if (o.status !== 'DRAFT') throw new ConflictException('Lệnh đã trình ký.');
    const total = o.items.reduce((s, i) => s + big(i.amount), 0n);
    const request = await this.approvals.submit({
      ruleCode: TRANSFER_RULE, docRef: `TRANSFER/${o.code}`, title: `${o.code} · ${o.items.length} khoản từ ${o.account}`.slice(0, 300), link: `/lenh-chuyen-tien?id=${o.id}`,
      amount: Number(total), createdById: req.auth.sub, payload: { orderId: o.id },
    });
    return this.prisma.transferOrder.update({ where: { id }, data: { status: 'IN_APPROVAL', approvalRequestId: request.id } });
  }

  @Post(':id/withdraw')
  @Need('fin.pay')
  async withdraw(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const o = await this.find(id);
    if (o.status !== 'IN_APPROVAL' || !o.approvalRequestId) throw new ConflictException('Lệnh không ở bước chờ ký.');
    await this.approvals.cancel(o.approvalRequestId, req.auth.sub);
    return this.prisma.transferOrder.update({ where: { id }, data: { status: 'DRAFT', approvalRequestId: null } });
  }

  /** The bank's bulk-transfer sheet: one row per payee account, content carries the request code for the statement match. */
  @Get(':id/file.xlsx')
  @Need('fin.pay')
  async file(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const o = await this.find(id);
    if (o.status !== 'READY' && o.status !== 'SENT') throw new ConflictException('Lệnh chưa ký đủ 2 lớp.');
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Lenh chuyen tien');
    ws.columns = [
      { header: 'STT', width: 6 }, { header: 'Tên người nhận', width: 36 }, { header: 'Số tài khoản', width: 22 }, { header: 'Ngân hàng', width: 28 },
      { header: 'Số tiền', width: 18 }, { header: 'Nội dung', width: 60 },
    ];
    o.items.forEach((i, n) => ws.addRow([n + 1, i.payee, i.accountNo, i.bank, Number(i.amount), i.content]));
    ws.getRow(1).font = { bold: true };
    ws.getColumn(3).numFmt = '@';
    ws.getColumn(5).numFmt = '#,##0';
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    res.setHeader('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('content-disposition', `attachment; filename="${o.code}.xlsx"`);
    res.end(Buffer.from(await wb.xlsx.writeBuffer()));
  }

  /** The bank confirmed the order: every line becomes a payment of its request, in one transaction. */
  @Post(':id/sent')
  @Need('fin.pay')
  async sent(@Param('id', ParseUUIDPipe) id: string, @Body(body(SentDto)) dto: SentDto, @Req() req: AuthedRequest) {
    const o = await this.find(id);
    if (o.status !== 'READY') throw new ConflictException('Lệnh chưa ký đủ 2 lớp hoặc đã ghi chuyển.');
    await assertOpen(this.prisma, dto.sentOn);
    const paid = await this.prisma.$transaction(async (tx) => {
      const out: SpendRequest[] = [];
      for (const i of o.items) {
        const s = await tx.spendRequest.findUniqueOrThrow({ where: { id: i.requestId } });
        out.push(await payOut(tx, s, { paidOn: dto.sentOn, amount: i.amount.toFixed(0), voucherNo: dto.voucherNo || o.code, account: o.account }, req.auth.sub));
      }
      await tx.transferOrder.update({ where: { id }, data: { status: 'SENT', sentOn: new Date(dto.sentOn) } });
      return out;
    });
    for (const s of paid) {
      if (s.createdById !== req.auth.sub) await this.notifications.notify([s.createdById], { title: `Đề nghị chi ${s.code} ${s.status === 'PAID' ? 'đã chi đủ' : 'đã chi một phần'}`, body: `${o.code} · ${s.payee}`, link: `/de-nghi-chi/${s.id}` });
    }
    return { ok: true, paid: paid.length };
  }

  /** Each request's payee account: the partner's from the catalogue by name, else the account typed on the request. */
  private async payees(spends: SpendRequest[]) {
    const partners = await this.prisma.partner.findMany({ select: { name: true, shortName: true, bank: true, accountNo: true } });
    const byName = new Map<string, { bank: string; accountNo: string }>();
    for (const p of partners) for (const n of [p.name, p.shortName]) if (n && p.accountNo) byName.set(fold(n), { bank: p.bank, accountNo: p.accountNo.replace(/\D/g, '') });
    return new Map(spends.map((s) => [s.id, byName.get(fold(s.payee)) ?? splitAccount(s.bankAccount) ?? { bank: '', accountNo: '' }]));
  }

  private async release() {
    const held = await this.prisma.transferOrder.findMany({ where: { status: 'IN_APPROVAL' }, select: { approvalRequestId: true } });
    for (const [requestId] of await lapsed(this.prisma, held.map((h) => h.approvalRequestId))) {
      await this.prisma.transferOrder.updateMany({ where: { approvalRequestId: requestId, status: 'IN_APPROVAL' }, data: { status: 'DRAFT', approvalRequestId: null } });
    }
  }

  private async find(id: string) {
    const o = await this.prisma.transferOrder.findUnique({ where: { id }, include: { items: true } });
    if (!o) throw new NotFoundException('Không tìm thấy lệnh chuyển tiền.');
    return o;
  }
}
