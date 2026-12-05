import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import { holdsAny } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import { AuthService } from '../auth/auth.service';
import type { AuthedRequest } from '../auth/auth.guard';
import { pageArgs, paged, type ListQuery } from '../common/list';
import type { Prisma, SaleRefund } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { decideOn, mayDecide } from './approval';
import { big, filesOn, nextCode } from './common';
import { money } from './deal';

export const REFUND_RULE = 'SALE_REFUND';
const KINDS = ['REFUND', 'OFFSET', 'TRANSFER'] as const;
export const REFUND_KIND: Record<(typeof KINDS)[number], string> = { REFUND: 'Hoàn tiền', OFFSET: 'Đối trừ công nợ', TRANSFER: 'Chuyển giữa các khoản phải thu' };
const STATUS = ['DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'DONE'] as const;
// Their «Kế toán xác nhận thực hiện» is the accountants' (ke_toan).
const ACCOUNTANTS = ['HOME-FIN-01', 'HOME-FIN-02'];

class RefundDto {
  @IsIn(KINDS) kind!: (typeof KINDS)[number];
  @IsUUID() contractId!: string;
  @IsOptional() @IsUUID() toContractId?: string | null;
  @IsInt() @Min(1) @Max(100_000_000_000) amount!: number;
  @Transform(lines) @IsString() @Length(3, 2000) reason!: string;
}
class DoneDto {
  @Transform(trim) @IsString() @Length(1, 100) doneVoucher!: string;
  @IsDateString({ strict: true }) doneOn!: string;
  @IsOptional() @IsUUID() paymentId?: string | null;
}
class DecideDto {
  @IsIn(['APPROVE', 'REJECT']) decision!: 'APPROVE' | 'REJECT';
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) note?: string;
}

/**
 * Fix 8 «Đề xuất hoàn tiền – đối trừ» (FR-KD-47, BR-KD-73/88): a refund is at most what the contract has received, a
 * transfer or offset names the receiving contract, the papers are attached before it is sent; the head of sales (or the
 * director) approves, and accounting closes it with its voucher and the payment voucher that pays it.
 */
@Controller('sale/refunds')
export class SaleRefundsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {
    approvals.onApproved(REFUND_RULE, async (r) => {
      await this.prisma.saleRefund.updateMany({ where: { approvalRequestId: r.id, status: 'PENDING' }, data: { status: 'APPROVED' } });
    });
  }

  @Get()
  @Need('sale.view')
  async list(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    await this.catchUp();
    const text = q.q?.trim();
    const base: Prisma.SaleRefundWhereInput = text ? { OR: [{ code: { contains: text, mode: 'insensitive' } }, { reason: { contains: text, mode: 'insensitive' } }, { doneVoucher: { contains: text, mode: 'insensitive' } }] } : {};
    const where = { ...base, ...(q.status && (STATUS as readonly string[]).includes(q.status) && { status: q.status }) };
    const [page, tally] = await Promise.all([
      paged(this.prisma.saleRefund.findMany({ where, ...pageArgs(q, ['createdAt', 'code', 'amount'], 'createdAt:desc') }), this.prisma.saleRefund.count({ where })),
      this.prisma.saleRefund.groupBy({ by: ['status'], where: base, _count: true }),
    ]);
    const ks = await this.prisma.saleContract.findMany({ where: { id: { in: page.items.flatMap((r) => [r.contractId, ...(r.toContractId ? [r.toContractId] : [])]) } }, select: { id: true, code: true, contractNo: true, unit: { select: { code: true } }, customer: { select: { name: true } } } });
    const k = (id: string | null) => { const x = ks.find((c) => c.id === id); return x ? { id: x.id, code: x.contractNo ?? x.code, unit: x.unit.code, customer: x.customer.name } : null; };
    return {
      ...page, counts: Object.fromEntries(STATUS.map((s) => [s, tally.find((t) => t.status === s)?._count ?? 0])), canDone: this.accountant(req),
      items: await Promise.all(page.items.map(async (r) => ({ ...this.view(r), contract: k(r.contractId), toContract: k(r.toContractId), canDecide: r.status === 'PENDING' && (await mayDecide(this.approvals, this.auth, r.approvalRequestId, req.auth.sub)) }))),
    };
  }

  @Post()
  @Need('sale.deal', 'sale.receipts')
  async create(@Body(body(RefundDto)) dto: RefundDto, @Req() req: AuthedRequest) {
    await this.check(dto);
    return this.view(await this.prisma.saleRefund.create({ data: { ...this.data(dto), code: await nextCode(this.prisma.saleRefund, 'HT'), createdById: req.auth.sub } }));
  }

  @Put(':id')
  @Need('sale.deal', 'sale.receipts')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(RefundDto)) dto: RefundDto) {
    const r = await this.find(id);
    if (!['DRAFT', 'REJECTED'].includes(r.status)) throw new ConflictException('Đề xuất đã trình duyệt, không sửa được.');
    await this.check(dto);
    return this.view(await this.prisma.saleRefund.update({ where: { id }, data: this.data(dto) }));
  }

  @Delete(':id')
  @Need('sale.deal', 'sale.receipts')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    if (!['DRAFT', 'REJECTED'].includes((await this.find(id)).status)) throw new ConflictException('Chỉ xoá đề xuất chưa trình duyệt.');
    await this.prisma.saleRefund.delete({ where: { id } });
    return { ok: true };
  }

  @Post(':id/submit')
  @Need('sale.deal', 'sale.receipts')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const r = await this.find(id);
    if (!['DRAFT', 'REJECTED'].includes(r.status)) throw new ConflictException('Đề xuất không ở bước nháp.');
    await this.check({ ...r, amount: Number(r.amount), kind: r.kind as RefundDto['kind'] });
    if (!(await filesOn(this.prisma as never, 'salerefund', id))) throw new BadRequestException('Đính kèm chứng từ trước khi trình duyệt.');
    const k = await this.prisma.saleContract.findUniqueOrThrow({ where: { id: r.contractId }, select: { code: true, contractNo: true, projectCode: true } });
    const request = await this.approvals.submit({
      ruleCode: REFUND_RULE, docRef: `SALE_REFUND/${r.code}`, title: `${REFUND_KIND[r.kind as RefundDto['kind']]} ${r.code} · ${k.contractNo ?? k.code} · ${money(big(r.amount))}`.slice(0, 300), link: `/hoan-tien?id=${id}`,
      amount: Number(r.amount), projectCode: k.projectCode, createdById: req.auth.sub, payload: { refundId: id },
    });
    return this.view(await this.prisma.saleRefund.update({ where: { id }, data: { status: 'PENDING', approvalRequestId: request.id } }));
  }

  @Post(':id/decide')
  @Need('sale.view')
  async decide(@Param('id', ParseUUIDPipe) id: string, @Body(body(DecideDto)) dto: DecideDto, @Req() req: AuthedRequest) {
    const r = await this.find(id);
    if (r.status !== 'PENDING') throw new ConflictException('Đề xuất không chờ duyệt.');
    if (dto.decision === 'REJECT' && !dto.note) throw new BadRequestException('Ghi lý do từ chối.');
    await decideOn(this.approvals, r.approvalRequestId, req.auth.sub, dto.decision === 'APPROVE', dto.note);
    await this.catchUp();
    return this.view(await this.find(id));
  }

  /** «Kế toán xác nhận thực hiện»: the accounting voucher and date; a refund is closed by its payment voucher, never above the approved amount. */
  @Post(':id/done')
  @Need('sale.view')
  async done(@Param('id', ParseUUIDPipe) id: string, @Body(body(DoneDto)) dto: DoneDto, @Req() req: AuthedRequest) {
    if (!this.accountant(req)) throw new ForbiddenException('Kế toán xác nhận thực hiện đề xuất hoàn tiền.');
    const r = await this.find(id);
    if (r.status !== 'APPROVED') throw new ConflictException('Chỉ thực hiện đề xuất đã duyệt.');
    if (dto.doneOn > vnDay(new Date())) throw new BadRequestException('Ngày thực hiện không được sau hôm nay.');
    if (r.kind === 'REFUND' && !dto.paymentId) throw new BadRequestException('Chọn phiếu chi hoàn tiền của đề xuất.');
    if (dto.paymentId) {
      const p = await this.prisma.salePayment.findUnique({ where: { id: dto.paymentId } });
      if (!p || p.status !== 'VALID' || p.contractId !== r.contractId) throw new BadRequestException('Phiếu chi không thuộc hợp đồng của đề xuất.');
      if (!['REFUND', 'LIQUIDATION_REFUND'].includes(p.group)) throw new BadRequestException('Phiếu chi phải thuộc nhóm hoàn tiền.');
      if (big(p.amount) > big(r.amount)) throw new BadRequestException(`Phiếu chi ${money(big(p.amount))} vượt số đề xuất đã duyệt ${money(big(r.amount))}.`);
      if (await this.prisma.saleRefund.count({ where: { paymentId: p.id, id: { not: id } } })) throw new ConflictException('Phiếu chi đã gắn với đề xuất khác.');
    }
    return this.view(await this.prisma.saleRefund.update({ where: { id }, data: { status: 'DONE', doneVoucher: dto.doneVoucher, doneOn: new Date(dto.doneOn), doneById: req.auth.sub, paymentId: dto.paymentId ?? null } }));
  }

  /** BR-KD-88: a refund never exceeds what the contract received; a transfer or offset names another contract. */
  private async check(dto: { kind: RefundDto['kind']; contractId: string; toContractId?: string | null; amount: number }) {
    const k = await this.prisma.saleContract.findUnique({ where: { id: dto.contractId }, select: { id: true, installments: { select: { paidAmount: true } } } });
    if (!k) throw new NotFoundException('Không tìm thấy hợp đồng.');
    const paid = k.installments.reduce((t, i) => t + big(i.paidAmount), 0n);
    if (dto.kind === 'REFUND' && BigInt(dto.amount) > paid) throw new BadRequestException(`Số hoàn ${money(BigInt(dto.amount))} lớn hơn số đã thu ${money(paid)}.`);
    if (dto.kind === 'TRANSFER' && !dto.toContractId) throw new BadRequestException('Chọn hợp đồng nhận khoản chuyển.');
    if (dto.toContractId && dto.toContractId === dto.contractId) throw new BadRequestException('Hợp đồng nhận phải khác hợp đồng gốc.');
    if (dto.toContractId && !(await this.prisma.saleContract.count({ where: { id: dto.toContractId } }))) throw new NotFoundException('Không tìm thấy hợp đồng nhận.');
  }

  private accountant(req: AuthedRequest) {
    return req.auth.admin || holdsAny(req.auth, ...ACCOUNTANTS);
  }

  private async catchUp() {
    const waiting = await this.prisma.saleRefund.findMany({ where: { status: 'PENDING' }, select: { id: true, approvalRequestId: true } });
    const gone = await lapsed(this.prisma, waiting.map((w) => w.approvalRequestId));
    for (const w of waiting) if (w.approvalRequestId && gone.has(w.approvalRequestId)) await this.prisma.saleRefund.update({ where: { id: w.id }, data: { status: gone.get(w.approvalRequestId)!, approvalRequestId: null } });
  }

  private async find(id: string) {
    const r = await this.prisma.saleRefund.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Không tìm thấy đề xuất.');
    return r;
  }

  private data(dto: RefundDto) {
    return { kind: dto.kind, contractId: dto.contractId, toContractId: dto.kind === 'REFUND' ? null : dto.toContractId ?? null, amount: dto.amount, reason: dto.reason };
  }

  private view(r: SaleRefund) {
    return { ...r, amount: r.amount.toString(), doneOn: day(r.doneOn), kindLabel: REFUND_KIND[r.kind as RefundDto['kind']] ?? r.kind };
  }
}
