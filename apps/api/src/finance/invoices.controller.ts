import { ConflictException, Controller, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { fold } from '@home/server-kit';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { readBytes } from '../files/storage';
import { partsOf } from '../intake/prepare';
import { DocumentReader, type InvoiceAnswer } from '../intake/reader';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { mayReadSpend } from './spends.controller';

const vnd = (n: bigint | number) => `${Number(n).toLocaleString('vi-VN')} đ`;
const digits = (t: string) => t.replace(/\D/g, '');

/**
 * AI-04 / QT-TC-02 step 3: what an invoice read does not square with. The seller must be the payee the catalogue
 * knows, the request may not ask more than its invoices carry, and an invoice is paid once.
 */
export function invoiceIssues(a: Pick<InvoiceAnswer, 'isInvoice' | 'number' | 'sellerTaxCode' | 'beforeTax' | 'vat' | 'total'>, ctx: { amount: bigint; kind: string; partnerTaxCode: string | null; usedBy: string | null; otherTotals: bigint }): string[] {
  if (!a.isInvoice) return ['Tệp không phải hoá đơn.'];
  const out: string[] = [];
  if (!a.number || !a.sellerTaxCode) out.push('Không đọc được số hoá đơn hoặc mã số thuế người bán.');
  if (ctx.partnerTaxCode && a.sellerTaxCode && digits(ctx.partnerTaxCode) !== digits(a.sellerTaxCode)) out.push(`Mã số thuế người bán ${a.sellerTaxCode} khác mã của người nhận tiền (${ctx.partnerTaxCode}).`);
  if (a.beforeTax + a.vat !== a.total && a.total > 0) out.push(`Tiền hàng ${vnd(a.beforeTax)} + thuế ${vnd(a.vat)} không bằng tổng ${vnd(a.total)}.`);
  // Expenses and settlements are paid from their invoices; a contract payment may hold back retention, so only more than invoiced is wrong.
  const invoiced = BigInt(a.total) + ctx.otherTotals;
  if (ctx.amount > invoiced && (ctx.kind === 'EXPENSE' || ctx.kind === 'SETTLEMENT')) out.push(`Đề nghị ${vnd(ctx.amount)} lớn hơn tổng hoá đơn ${vnd(invoiced)}.`);
  if (ctx.usedBy) out.push(`Hoá đơn đã dùng cho đề nghị ${ctx.usedBy}.`);
  return out;
}

@Controller('finance/spends/:id/invoices')
export class InvoicesController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(DocumentReader) private readonly reader: DocumentReader,
  ) {}

  /** Each attached file with its reading, if any; the total read against the request amount. */
  @Get()
  @UseGuards(AccessTokenGuard)
  async list(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const s = await this.request(id, req);
    const [files, rows] = await Promise.all([
      this.prisma.storedFile.findMany({ where: { ownerType: 'spend', ownerId: id, deletedAt: null, latest: true }, orderBy: { createdAt: 'asc' }, select: { id: true, name: true } }),
      this.prisma.spendInvoice.findMany({ where: { requestId: id } }),
    ]);
    const byFile = new Map(rows.map((r) => [r.fileId, r]));
    const live = rows.filter((r) => files.some((f) => f.id === r.fileId));
    return {
      amount: s.amount.toFixed(0), invoiced: live.reduce((t, r) => t + BigInt(r.total.toFixed(0)), 0n).toString(),
      canRead: this.reader.configured() && (s.createdById === req.auth.sub || can(req.auth, 'fin.pay')),
      files: files.map((f) => {
        const r = byFile.get(f.id);
        return { fileId: f.id, name: f.name, invoice: r ? { ...r, issuedOn: day(r.issuedOn), beforeTax: r.beforeTax.toFixed(0), vat: r.vat.toFixed(0), total: r.total.toFixed(0) } : null };
      }),
    };
  }

  /** Reads one attached file again from scratch; the earlier read of the same file is replaced. */
  @Post(':fileId/read')
  @UseGuards(AccessTokenGuard)
  async read(@Param('id', ParseUUIDPipe) id: string, @Param('fileId', ParseUUIDPipe) fileId: string, @Req() req: AuthedRequest) {
    const s = await this.request(id, req);
    if (s.createdById !== req.auth.sub && !can(req.auth, 'fin.pay')) throw new ForbiddenException('Chỉ người lập hoặc kế toán đọc hoá đơn.');
    if (!this.reader.configured()) throw new ConflictException('Chưa cấu hình dịch vụ AI đọc tài liệu.');
    const file = await this.prisma.storedFile.findFirst({ where: { id: fileId, ownerType: 'spend', ownerId: id, deletedAt: null } });
    if (!file) throw new NotFoundException('Không tìm thấy tệp đính kèm.');
    const { parts, note } = await partsOf(file.name, await readBytes(file.storageKey));
    const a = await this.reader.invoice({ fileName: file.name, note, parts });
    const payee = fold(s.payee);
    const partner = (await this.prisma.partner.findMany({ select: { taxCode: true, name: true, shortName: true } })).find((p) => fold(p.name) === payee || (!!p.shortName && fold(p.shortName) === payee));
    const [used, others] = await Promise.all([
      a.number && a.sellerTaxCode ? this.prisma.spendInvoice.findFirst({ where: { number: a.number, sellerTaxCode: a.sellerTaxCode, requestId: { not: id }, request: { status: { notIn: ['REJECTED', 'CANCELLED'] } } }, include: { request: { select: { code: true } } } }) : null,
      this.prisma.spendInvoice.aggregate({ where: { requestId: id, fileId: { not: fileId } }, _sum: { total: true } }),
    ]);
    const issues = invoiceIssues(a, { amount: BigInt(s.amount.toFixed(0)), kind: s.kind, partnerTaxCode: partner?.taxCode ?? null, usedBy: used?.request.code ?? null, otherTotals: BigInt(others._sum.total?.toFixed(0) ?? '0') });
    const data = {
      number: a.number, series: a.series, issuedOn: a.issuedOn ? new Date(a.issuedOn) : null, sellerName: a.sellerName, sellerTaxCode: a.sellerTaxCode,
      beforeTax: String(Math.max(0, a.beforeTax)), vat: String(Math.max(0, a.vat)), total: String(Math.max(0, a.total)), issues, createdById: req.auth.sub,
    };
    const saved = await this.prisma.spendInvoice.upsert({ where: { requestId_fileId: { requestId: id, fileId } }, create: { requestId: id, fileId, ...data }, update: data });
    return { ...saved, issuedOn: day(saved.issuedOn), beforeTax: saved.beforeTax.toFixed(0), vat: saved.vat.toFixed(0), total: saved.total.toFixed(0) };
  }

  private async request(id: string, req: AuthedRequest) {
    const s = await this.prisma.spendRequest.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('Không tìm thấy đề nghị chi.');
    await mayReadSpend(this.prisma, s, req.auth);
    return s;
  }
}
