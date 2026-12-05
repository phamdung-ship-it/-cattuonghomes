import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import { body, fold, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsNumber, IsNumberString, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import type { AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError } from '../common/list';
import { Prisma, type ApprovalRequest, type ContractEventKind, type InvoiceKind, type RecordStatus, type ContractAcceptanceKind } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { advanceBalance, contractLedger, figuresOf, flagsOf, stageOf, FLAG_LABEL } from './figures';
import { allocateRecovery } from './ledger';
import { logBlock } from '../cost/blocks';
import { ensureChecks, lineInput, score } from './vouchers';
import { paymentBlockers } from '../site/payments.controller';

const ACCEPTANCE_KINDS: ContractAcceptanceKind[] = ['PERIOD', 'COMPLETION', 'TERMINATION'];
const EVENT_KINDS: ContractEventKind[] = ['SIGNED', 'STARTED', 'EXTENDED', 'SUSPENDED', 'RESUMED', 'COMPLETED', 'TERMINATED', 'LIQUIDATED', 'OTHER'];
const INVOICE_KINDS: InvoiceKind[] = ['ADVANCE', 'ACCEPTANCE', 'SETTLEMENT', 'ADJUSTMENT', 'OTHER'];
const LOCKED = 'Hợp đồng đã thanh lý nên không ghi thêm hồ sơ.';
const RECORD_KINDS = ['acceptances', 'advances', 'invoices'] as const;
type RecordKind = (typeof RECORD_KINDS)[number];
interface Rec { id: string; contractId: string; status: RecordStatus; requestId: string | null; number: number | string; amount?: Prisma.Decimal; value?: Prisma.Decimal; total?: Prisma.Decimal }
export const RULE: Record<RecordKind, string> = { acceptances: 'CONTRACT_ACCEPTANCE', advances: 'CONTRACT_ADVANCE', invoices: 'CONTRACT_INVOICE' };
const DOC: Record<RecordKind, string> = { acceptances: 'NT', advances: 'TU', invoices: 'HDON' };
const TITLE: Record<RecordKind, string> = { acceptances: 'Nghiệm thu kỳ', advances: 'Tạm ứng lần', invoices: 'Hóa đơn' };
const TAB: Record<RecordKind, string> = { acceptances: 'nghiem-thu', advances: 'tam-ung', invoices: 'hoa-don' };

class AcceptanceDto {
  @IsOptional() @IsIn(ACCEPTANCE_KINDS) kind?: ContractAcceptanceKind;
  @IsOptional() @IsDateString({ strict: true }) minutesOn?: string;
  @IsOptional() @IsDateString({ strict: true }) fromOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) toOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 120) minutesRef?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) valueBeforeTax?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) tax?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) extraValue?: string;
  @IsOptional() @IsUUID() appendixId?: string | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}

class AdvanceDto {
  @IsOptional() @IsDateString({ strict: true }) requestedOn?: string;
  @IsOptional() @IsDateString({ strict: true }) docsCompleteOn?: string | null;
  @IsOptional() @IsNumberString({ no_symbols: true }) amount?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 120) documentRef?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}

class InvoiceDto {
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) symbol?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 30) number?: string;
  @IsOptional() @IsDateString({ strict: true }) issuedOn?: string;
  @IsOptional() @IsIn(INVOICE_KINDS) kind?: InvoiceKind;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) sellerTaxCode?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) sellerName?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) beforeTax?: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) vatRate?: number | null;
  @IsOptional() @IsNumberString({ no_symbols: true }) tax?: string;
  @IsOptional() @IsUUID() acceptanceId?: string | null;
  @IsOptional() @IsUUID() advanceId?: string | null;
  @IsOptional() @IsUUID() claimId?: string | null;
  @IsOptional() @IsBoolean() checked?: boolean;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}

class EventDto {
  @IsOptional() @IsIn(EVENT_KINDS) kind?: ContractEventKind;
  @IsOptional() @IsDateString({ strict: true }) on?: string;
  @IsOptional() @IsDateString({ strict: true }) effectiveOn?: string | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) reason?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) basisRef?: string;
  @IsOptional() @IsBoolean() sunkCost?: boolean;
}

const date = (v: string | null | undefined) => (v === undefined ? undefined : v ? new Date(v) : null);
const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');
const s = (v: bigint) => v.toString();

/** SCR-T3-05: one contract's page, its figures and the records under it: acceptances, advances, invoices, events. */
@Controller('contracts')
export class ContractRecordsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
  ) {
    const approve = (kind: RecordKind) => async (r: ApprovalRequest) => {
      const id = (r.payload as { recordId?: string }).recordId;
      if (!id || (r.payload as { kind?: string }).kind !== kind) return;
      const moved = await this.model(kind).updateMany({ where: { id, status: 'PENDING' }, data: { status: 'APPROVED', approvedAt: new Date() } });
      if (!moved.count) throw new ConflictException('Hồ sơ này không còn chờ duyệt.');
    };
    for (const k of RECORD_KINDS) approvals.onApproved(RULE[k], approve(k));
  }

  /** «Gửi»: into the matrix line of its kind; who checks and approves is the matrix's business. */
  @Post(':kind/:rid/submit')
  @Need('pm.payments')
  async submit(@Param('kind') kind: string, @Param('rid', ParseUUIDPipe) rid: string, @Req() req: AuthedRequest) {
    const k = this.kindOf(kind);
    const cur = await this.record(k, rid);
    if (cur.status !== 'DRAFT' && cur.status !== 'REJECTED') throw new ConflictException('Hồ sơ này đã gửi duyệt.');
    const c = await this.contract(cur.contractId);
    const amount = Number(cur.amount ?? cur.value ?? cur.total ?? 0);
    const n = String(cur.number);
    const request = await this.approvals.submit({
      ruleCode: RULE[k], docRef: `${DOC[k]}-${c.number ?? c.id.slice(0, 8)}-${n}`, title: `${TITLE[k]} ${n} · hợp đồng ${c.number ?? c.name} · ${c.contractor}`, amount,
      link: `/so-hop-dong/${c.id}?tab=${TAB[k]}`, projectCode: c.projectCode, partnerKey: fold(c.contractor), packageCode: c.lotCode, createdById: req.auth.sub, payload: { kind: k, recordId: rid },
    });
    await this.model(k).update({ where: { id: rid }, data: { status: 'PENDING', requestId: request.id } });
    return { ok: true, requestId: request.id };
  }

  @Post(':kind/:rid/withdraw')
  @Need('pm.payments')
  async withdraw(@Param('kind') kind: string, @Param('rid', ParseUUIDPipe) rid: string, @Req() req: AuthedRequest) {
    const k = this.kindOf(kind);
    const cur = await this.record(k, rid);
    if (cur.status !== 'PENDING' || !cur.requestId) throw new ConflictException('Hồ sơ này không ở bước chờ duyệt.');
    await this.approvals.cancel(cur.requestId, req.auth.sub);
    await this.model(k).update({ where: { id: rid }, data: { status: 'DRAFT', requestId: null } });
    return { ok: true };
  }

  @Get(':id/overview')
  @Need('pm.contracts.view')
  async overview(@Param('id', ParseUUIDPipe) id: string) {
    const c = await this.contract(id);
    await this.catchUp(id);
    const [f, acceptances, advances, invoices, events, ledger, cost] = await Promise.all([
      figuresOf(this.prisma, [c]).then((m) => m.get(id)!),
      this.prisma.contractAcceptance.findMany({ where: { contractId: id }, orderBy: { number: 'asc' } }),
      this.prisma.contractAdvance.findMany({ where: { contractId: id }, orderBy: { number: 'asc' } }),
      this.prisma.contractInvoice.findMany({ where: { contractId: id }, orderBy: { issuedOn: 'desc' } }),
      this.prisma.contractEvent.findMany({ where: { contractId: id }, orderBy: { on: 'desc' } }),
      contractLedger(this.prisma, id),
      c.costCode ? this.prisma.costCode.findUnique({ where: { code: c.costCode } }) : null,
    ]);
    const effective = f.effective;
    let running = 0n;
    const flags = flagsOf(c);
    return {
      stage: stageOf(c, acceptances.some((a) => a.kind === 'COMPLETION')),
      costCode: cost ? { code: cost.code, name: cost.name } : null,
      flags: flags.map((code) => ({ code, label: FLAG_LABEL[code] ?? code })),
      cards: {
        effective: s(effective), accepted: s(f.accepted), approvedSpend: f.approvedSpend?.toString() ?? null, paid: c.paid.toFixed(0), advanceBalance: s(advanceBalance(f)), retained: s(f.retained),
        pending: f.pending, pendingAmount: s(f.pendingAmount),
      },
      acceptances: acceptances.map((a) => {
        running += big(a.value);
        return {
          ...a, minutesOn: day(a.minutesOn), fromOn: day(a.fromOn), toOn: day(a.toOn), valueBeforeTax: a.valueBeforeTax.toFixed(0), tax: a.tax.toFixed(0), value: a.value.toFixed(0),
          extraValue: a.extraValue.toFixed(0), cumulative: s(running), percent: effective > 0n ? Number((running * 10000n) / effective) / 100 : null,
        };
      }),
      advances: allocateRecovery(advances.map((a) => ({ ...a, amount: big(a.amount), counts: a.status === 'APPROVED' })), f.recovered).map((a) => ({
        ...a, requestedOn: day(a.requestedOn), docsCompleteOn: day(a.docsCompleteOn), amount: s(a.amount), recovered: s(a.recovered), outstanding: s(a.outstanding),
        percent: big(c.value) > 0n ? Number((a.amount * 10000n) / big(c.value)) / 100 : null,
      })),
      invoices: invoices.map((i) => ({ ...i, issuedOn: day(i.issuedOn), beforeTax: i.beforeTax.toFixed(0), tax: i.tax.toFixed(0), total: i.total.toFixed(0), vatRate: i.vatRate === null ? null : Number(i.vatRate) })),
      events: events.map((e) => ({ ...e, on: day(e.on), effectiveOn: day(e.effectiveOn) })),
      ledger,
    };
  }

  /** «Kiểm tra lũy kế»: the blocking rules run against today's records, nothing written. */
  @Post(':id/dry-run')
  @Need('pm.contracts.view')
  async dryRun(@Param('id', ParseUUIDPipe) id: string) {
    const c = await this.contract(id);
    await ensureChecks(this.prisma, c.projectCode);
    const f = (await figuresOf(this.prisma, [c])).get(id)!;
    const [all, advances, checks] = await Promise.all([
      this.prisma.contractAcceptance.aggregate({ where: { contractId: id, status: { not: 'REJECTED' } }, _sum: { value: true } }),
      this.prisma.contractAdvance.aggregate({ where: { contractId: id, status: { not: 'REJECTED' } }, _sum: { amount: true } }),
      this.prisma.documentCheck.findMany({ where: { contractId: id, step: { in: ['ADVANCE', 'PAYMENT'] } }, include: { lines: true } }),
    ]);
    const cap = c.advanceMax !== null ? big(c.advanceMax) : c.advanceRate !== null ? (big(c.value) * BigInt(Math.round(Number(c.advanceRate) * 100))) / 10000n : null;
    const blockedChecks = checks.filter((k) => score(k.lines.map((l) => lineInput(l)), k.historical).handling === 'BLOCK');
    const gate = await paymentBlockers(this.prisma, { contractId: id, requested: new Prisma.Decimal(0) } as never);
    const rule = (code: string, label: string, ok: boolean, detail: string) => ({ code, label, ok, detail });
    return [
      rule('BR-321', 'Nghiệm thu lũy kế không vượt giá HĐ hiệu lực', big(all._sum.value) <= f.effective, `${s(big(all._sum.value))} / ${s(f.effective)} đ`),
      rule('ADVANCE_CAP', 'Tạm ứng lũy kế trong mức hợp đồng cho phép', cap === null || big(advances._sum.amount) <= cap, cap === null ? 'Hợp đồng không ghi mức tạm ứng' : `${s(big(advances._sum.amount))} / ${s(cap)} đ`),
      rule('OVERPAID', 'Đã duyệt chi không vượt giá HĐ hiệu lực', (f.approvedSpend ?? 0n) <= f.effective, `${s(f.approvedSpend ?? 0n)} / ${s(f.effective)} đ`),
      rule('RECOVERY', 'Thu hồi tạm ứng không vượt số đã tạm ứng', f.recovered <= f.advanced, `${s(f.recovered)} / ${s(f.advanced)} đ`),
      rule('VOUCHERS', 'Bộ chứng từ tạm ứng, thanh toán không thiếu dòng chặn', !blockedChecks.length, blockedChecks.length ? `${blockedChecks.length} phiếu còn thiếu` : 'Đủ'),
      rule('C-05', 'Cổng thanh toán: bảo lãnh, phiếu không phù hợp, trần thanh toán', !gate.length, gate.join('; ') || 'Đạt'),
    ];
  }

  @Post(':id/acceptances')
  @Need('pm.payments')
  async addAcceptance(@Param('id', ParseUUIDPipe) id: string, @Body(body(AcceptanceDto)) dto: AcceptanceDto, @Req() req: AuthedRequest) {
    const c = await this.open(id, req.auth, 'Nghiệm thu');
    if (!dto.minutesOn || !dto.valueBeforeTax) throw new BadRequestException('Cần ngày biên bản và giá trị trước thuế.');
    await this.notBeforeSigning(c, dto.minutesOn, 'Nghiệm thu', req.auth);
    const v = await this.checkAcceptance(c, dto, null, req.auth);
    const last = await this.prisma.contractAcceptance.aggregate({ where: { contractId: id }, _max: { number: true } });
    return this.prisma.contractAcceptance.create({ data: { ...this.acceptance(dto), ...v, contractId: id, number: (last._max.number ?? 0) + 1, minutesOn: new Date(dto.minutesOn), createdById: req.auth.sub } })
      .catch((e) => friendlyWriteError(e));
  }

  @Patch('acceptances/:rid')
  @Need('pm.payments')
  async editAcceptance(@Param('rid', ParseUUIDPipe) rid: string, @Body(body(AcceptanceDto)) dto: AcceptanceDto, @Req() req: AuthedRequest) {
    await this.editable('acceptances', rid);
    const cur = (await this.prisma.contractAcceptance.findUnique({ where: { id: rid } }))!;
    const c = await this.open(cur.contractId, req.auth, 'Nghiệm thu');
    await this.notBeforeSigning(c, dto.minutesOn, 'Nghiệm thu', req.auth);
    const v = await this.checkAcceptance(c, dto, cur, req.auth);
    return this.prisma.contractAcceptance.update({ where: { id: rid }, data: { ...this.acceptance(dto), ...v, ...(dto.minutesOn && { minutesOn: new Date(dto.minutesOn) }) } });
  }

  @Delete('acceptances/:rid')
  @Need('pm.payments')
  async removeAcceptance(@Param('rid', ParseUUIDPipe) rid: string) {
    const cur = await this.editable('acceptances', rid);
    await this.open(cur.contractId);
    if (await this.prisma.contractInvoice.count({ where: { acceptanceId: rid } })) throw new ConflictException('Biên bản đã có hóa đơn gắn vào; gỡ hóa đơn trước.');
    await this.prisma.contractAcceptance.delete({ where: { id: rid } });
    return { ok: true };
  }

  @Post(':id/advances')
  @Need('pm.payments')
  async addAdvance(@Param('id', ParseUUIDPipe) id: string, @Body(body(AdvanceDto)) dto: AdvanceDto, @Req() req: AuthedRequest) {
    const c = await this.open(id, req.auth, 'Tạm ứng');
    if (!dto.requestedOn || !dto.amount || BigInt(dto.amount) <= 0n) throw new BadRequestException('Cần ngày đề nghị và số tiền tạm ứng.');
    await this.notBeforeSigning(c, dto.requestedOn, 'Tạm ứng', req.auth);
    await this.checkAdvance(c, BigInt(dto.amount), null, req.auth);
    const last = await this.prisma.contractAdvance.aggregate({ where: { contractId: id }, _max: { number: true } });
    return this.prisma.contractAdvance.create({ data: { ...this.advance(dto), contractId: id, number: (last._max.number ?? 0) + 1, requestedOn: new Date(dto.requestedOn), amount: dto.amount, createdById: req.auth.sub } });
  }

  @Patch('advances/:rid')
  @Need('pm.payments')
  async editAdvance(@Param('rid', ParseUUIDPipe) rid: string, @Body(body(AdvanceDto)) dto: AdvanceDto, @Req() req: AuthedRequest) {
    const cur = await this.editable('advances', rid);
    const c = await this.open(cur.contractId, req.auth, 'Tạm ứng');
    await this.notBeforeSigning(c, dto.requestedOn, 'Tạm ứng', req.auth);
    if (dto.amount !== undefined) await this.checkAdvance(c, BigInt(dto.amount), cur.id, req.auth);
    return this.prisma.contractAdvance.update({ where: { id: rid }, data: { ...this.advance(dto), ...(dto.requestedOn && { requestedOn: new Date(dto.requestedOn) }), ...(dto.amount && { amount: dto.amount }) } });
  }

  @Delete('advances/:rid')
  @Need('pm.payments')
  async removeAdvance(@Param('rid', ParseUUIDPipe) rid: string) {
    const cur = await this.editable('advances', rid);
    await this.open(cur.contractId);
    if (await this.prisma.paymentClaim.count({ where: { contractId: cur.contractId, status: 'APPROVED', recovery: { gt: 0 } } })) throw new ConflictException('Đã có đợt thanh toán thu hồi tạm ứng; không xoá được lần tạm ứng.');
    if (await this.prisma.contractInvoice.count({ where: { advanceId: rid } })) throw new ConflictException('Lần tạm ứng đã có hóa đơn gắn vào; gỡ hóa đơn trước.');
    await this.prisma.contractAdvance.delete({ where: { id: rid } });
    return { ok: true };
  }

  @Post(':id/invoices')
  @Need('pm.payments')
  async addInvoice(@Param('id', ParseUUIDPipe) id: string, @Body(body(InvoiceDto)) dto: InvoiceDto, @Req() req: AuthedRequest) {
    const c = await this.contract(id);
    if (!dto.number || !dto.issuedOn || !dto.beforeTax) throw new BadRequestException('Cần số, ngày hóa đơn và tiền trước thuế.');
    await this.checkLinks(id, dto);
    await this.invoiceAfterAcceptance(c, dto.acceptanceId, dto.issuedOn, req.auth);
    return this.prisma.contractInvoice.create({ data: { ...this.invoice(dto), contractId: id, number: dto.number, issuedOn: new Date(dto.issuedOn), beforeTax: dto.beforeTax, total: s(BigInt(dto.beforeTax) + BigInt(dto.tax ?? '0')), createdById: req.auth.sub } })
      .catch((e) => friendlyWriteError(e, { unique: 'Hóa đơn này đã có trong hợp đồng.' }));
  }

  @Patch('invoices/:rid')
  @Need('pm.payments')
  async editInvoice(@Param('rid', ParseUUIDPipe) rid: string, @Body(body(InvoiceDto)) dto: InvoiceDto, @Req() req: AuthedRequest) {
    await this.editable('invoices', rid);
    const cur = (await this.prisma.contractInvoice.findUnique({ where: { id: rid } }))!;
    await this.checkLinks(cur.contractId, dto);
    if (dto.acceptanceId !== undefined || dto.issuedOn) await this.invoiceAfterAcceptance(await this.contract(cur.contractId), dto.acceptanceId === undefined ? cur.acceptanceId : dto.acceptanceId, dto.issuedOn ?? day(cur.issuedOn)!, req.auth);
    const before = dto.beforeTax ?? cur.beforeTax.toFixed(0), tax = dto.tax ?? cur.tax.toFixed(0);
    return this.prisma.contractInvoice.update({ where: { id: rid }, data: { ...this.invoice(dto), ...(dto.number && { number: dto.number }), ...(dto.issuedOn && { issuedOn: new Date(dto.issuedOn) }), beforeTax: before, total: s(BigInt(before) + BigInt(tax)) } })
      .catch((e) => friendlyWriteError(e, { unique: 'Hóa đơn này đã có trong hợp đồng.' }));
  }

  @Delete('invoices/:rid')
  @Need('pm.payments')
  async removeInvoice(@Param('rid', ParseUUIDPipe) rid: string) {
    await this.editable('invoices', rid);
    await this.prisma.contractInvoice.delete({ where: { id: rid } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  @Post(':id/events')
  @Need('pm.contracts')
  async addEvent(@Param('id', ParseUUIDPipe) id: string, @Body(body(EventDto)) dto: EventDto, @Req() req: AuthedRequest) {
    await this.contract(id);
    if (!dto.kind || !dto.on) throw new BadRequestException('Cần loại và ngày sự kiện.');
    if (dto.effectiveOn && dto.effectiveOn < dto.on) throw new BadRequestException('Ngày có hiệu lực không được trước ngày sự kiện.');
    return this.prisma.contractEvent.create({ data: { ...this.event(dto), contractId: id, kind: dto.kind, on: new Date(dto.on), createdById: req.auth.sub } });
  }

  @Patch('events/:rid')
  @Need('pm.contracts')
  async editEvent(@Param('rid', ParseUUIDPipe) rid: string, @Body(body(EventDto)) dto: EventDto) {
    return this.prisma.contractEvent.update({ where: { id: rid }, data: { ...this.event(dto), ...(dto.kind && { kind: dto.kind }), ...(dto.on && { on: new Date(dto.on) }) } }).catch((e) => friendlyWriteError(e));
  }

  @Delete('events/:rid')
  @Need('pm.contracts')
  async removeEvent(@Param('rid', ParseUUIDPipe) rid: string) {
    await this.prisma.contractEvent.delete({ where: { id: rid } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  /** Requests rejected or withdrawn in the approvals screen move their records back before the page reads them. */
  private async catchUp(contractId: string) {
    for (const k of RECORD_KINDS) {
      const rows = await (this.model(k) as unknown as { findMany(a: object): Promise<Rec[]> }).findMany({ where: { contractId, status: 'PENDING' } });
      const moved = await lapsed(this.prisma, rows.map((r) => r.requestId));
      for (const r of rows) {
        const to = moved.get(r.requestId ?? '');
        if (to) await this.model(k).update({ where: { id: r.id }, data: { status: to, ...(to === 'DRAFT' && { requestId: null }) } });
      }
    }
  }

  private kindOf(kind: string): RecordKind {
    if (!(RECORD_KINDS as readonly string[]).includes(kind)) throw new NotFoundException();
    return kind as RecordKind;
  }

  private model(k: RecordKind) {
    // The three delegates share the status columns; one cast keeps the flow in one place.
    return (k === 'acceptances' ? this.prisma.contractAcceptance : k === 'advances' ? this.prisma.contractAdvance : this.prisma.contractInvoice) as unknown as typeof this.prisma.contractAdvance;
  }

  /** Reads a record, catching up a request rejected or withdrawn in the approvals screen. */
  private async record(k: RecordKind, id: string) {
    const r = (await (this.model(k) as unknown as { findUnique(a: object): Promise<Rec | null> }).findUnique({ where: { id } }));
    if (!r) throw new NotFoundException(`Không tìm thấy ${TITLE[k].toLowerCase()}.`);
    const moved = r.status === 'PENDING' ? (await lapsed(this.prisma, [r.requestId])).get(r.requestId ?? '') : undefined;
    if (!moved) return r;
    await this.model(k).update({ where: { id }, data: { status: moved, ...(moved === 'DRAFT' && { requestId: null }) } });
    return { ...r, status: moved as RecordStatus };
  }

  /** Approved or waiting records are the books: only a draft or a returned one is changed. */
  private async editable(k: RecordKind, id: string) {
    const r = await this.record(k, id);
    if (r.status === 'PENDING') throw new ConflictException('Hồ sơ đang chờ duyệt; rút về trước khi sửa.');
    if (r.status === 'APPROVED') throw new ConflictException('Hồ sơ đã duyệt không sửa, không xoá được.');
    return r;
  }

  private async contract(id: string) {
    const c = await this.prisma.contract.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không tìm thấy hợp đồng.');
    return c;
  }

  /** Acceptances and advances need a signed contract that is not liquidated (customer DN002). */
  private async open(id: string, who?: AuthedRequest['auth'], kind?: string) {
    const c = await this.contract(id);
    if (c.status === 'CLOSED' || c.status === 'DRAFT') {
      const message = c.status === 'CLOSED' ? LOCKED : 'Hợp đồng chưa ký; ghi ngày ký và chuyển sang hiệu lực trước.';
      if (who && kind) await logBlock(this.prisma, who, { project: c.projectCode, rule: 'BR-319', kind, ref: c.number ?? c.id, summary: message });
      throw new ConflictException(message);
    }
    return c;
  }

  /** BR-320: a paper of the contract is not dated before the contract was signed. */
  private async notBeforeSigning(c: Awaited<ReturnType<ContractRecordsController['contract']>>, on: string | undefined, kind: string, who: AuthedRequest['auth']) {
    const signed = day(c.signedOn);
    if (!on || !signed || on.slice(0, 10) >= signed) return;
    const summary = `Ngày ${kind.toLowerCase()} ${on.slice(0, 10).split('-').reverse().join('/')} trước ngày ký hợp đồng ${signed.split('-').reverse().join('/')}`;
    await logBlock(this.prisma, who, { project: c.projectCode, rule: 'BR-320', kind, ref: c.number ?? c.id, summary });
    throw new BadRequestException(`${summary}.`);
  }

  /** BR-321: what is accepted to date may not pass the effective contract price; one completion acceptance per contract. */
  private async checkAcceptance(c: Awaited<ReturnType<ContractRecordsController['contract']>>, dto: AcceptanceDto, cur: { id: string; valueBeforeTax: { toFixed(n: number): string }; tax: { toFixed(n: number): string }; kind: ContractAcceptanceKind; fromOn: Date | null; toOn: Date | null } | null, who: AuthedRequest['auth']) {
    const before = BigInt(dto.valueBeforeTax ?? cur?.valueBeforeTax.toFixed(0) ?? '0'), tax = BigInt(dto.tax ?? cur?.tax.toFixed(0) ?? '0');
    const value = before + tax;
    if (value <= 0n) throw new BadRequestException('Giá trị nghiệm thu phải lớn hơn 0.');
    const from = dto.fromOn === undefined ? day(cur?.fromOn ?? null) : dto.fromOn, to = dto.toOn === undefined ? day(cur?.toOn ?? null) : dto.toOn;
    if (from && to && to < from) throw new BadRequestException('«Đến ngày» không được trước «Từ ngày».');
    if (BigInt(dto.extraValue ?? '0') > value) throw new BadRequestException('Phần phát sinh không lớn hơn giá trị kỳ.');
    const kind = dto.kind ?? cur?.kind ?? 'PERIOD';
    if (kind === 'COMPLETION' && (await this.prisma.contractAcceptance.count({ where: { contractId: c.id, kind: 'COMPLETION', ...(cur && { id: { not: cur.id } }) } }))) {
      throw new ConflictException('Hợp đồng đã có biên bản nghiệm thu hoàn thành.');
    }
    const others = await this.prisma.contractAcceptance.aggregate({ where: { contractId: c.id, ...(cur && { id: { not: cur.id } }) }, _sum: { value: true } });
    const ceiling = c.settledValue !== null ? big(c.settledValue) : big(c.value) + big(c.appendixValue);
    if (big(others._sum.value) + value > ceiling) {
      const summary = `Nghiệm thu lũy kế ${s(big(others._sum.value) + value)} đ vượt giá hợp đồng hiệu lực ${s(ceiling)} đ`;
      await logBlock(this.prisma, who, { project: c.projectCode, rule: 'BR-321', kind: 'Nghiệm thu', ref: c.number ?? c.id, summary });
      throw new ConflictException(`${summary}: cần phụ lục phát sinh trước.`);
    }
    return { valueBeforeTax: s(before), tax: s(tax), value: s(value) };
  }

  /** The advances may not pass what the contract allows: its cap, else its rate of the value. */
  private async checkAdvance(c: Awaited<ReturnType<ContractRecordsController['contract']>>, amount: bigint, except: string | null, who: AuthedRequest['auth']) {
    if (amount <= 0n) throw new BadRequestException('Số tiền tạm ứng phải lớn hơn 0.');
    const cap = c.advanceMax !== null ? big(c.advanceMax) : c.advanceRate !== null ? (big(c.value) * BigInt(Math.round(Number(c.advanceRate) * 100))) / 10000n : null;
    if (cap === null) return;
    const others = await this.prisma.contractAdvance.aggregate({ where: { contractId: c.id, ...(except && { id: { not: except } }) }, _sum: { amount: true } });
    if (big(others._sum.amount) + amount > cap) {
      const summary = `Tạm ứng lũy kế ${s(big(others._sum.amount) + amount)} đ vượt mức hợp đồng cho phép ${s(cap)} đ`;
      await logBlock(this.prisma, who, { project: c.projectCode, rule: 'BR-324b', kind: 'Tạm ứng', ref: c.number ?? c.id, summary });
      throw new ConflictException(`${summary}.`);
    }
  }

  /** BR-320 (e): an invoice for an acceptance is not dated before its minutes. */
  private async invoiceAfterAcceptance(c: Awaited<ReturnType<ContractRecordsController['contract']>>, acceptanceId: string | null | undefined, issuedOn: string, who: AuthedRequest['auth']) {
    if (!acceptanceId) return;
    const a = await this.prisma.contractAcceptance.findUnique({ where: { id: acceptanceId }, select: { number: true, minutesOn: true } });
    const minutes = day(a?.minutesOn ?? null);
    if (!a || !minutes || issuedOn.slice(0, 10) >= minutes) return;
    const summary = `Hóa đơn ngày ${issuedOn.slice(0, 10).split('-').reverse().join('/')} trước biên bản nghiệm thu đợt ${a.number} ngày ${minutes.split('-').reverse().join('/')}`;
    await logBlock(this.prisma, who, { project: c.projectCode, rule: 'BR-320', kind: 'Hóa đơn', ref: c.number ?? c.id, summary });
    throw new BadRequestException(`${summary}.`);
  }

  private async checkLinks(contractId: string, dto: InvoiceDto) {
    const bad = (await Promise.all([
      dto.acceptanceId && this.prisma.contractAcceptance.count({ where: { id: dto.acceptanceId, contractId } }).then((n) => !n),
      dto.advanceId && this.prisma.contractAdvance.count({ where: { id: dto.advanceId, contractId } }).then((n) => !n),
      dto.claimId && this.prisma.paymentClaim.count({ where: { id: dto.claimId, contractId } }).then((n) => !n),
    ])).some(Boolean);
    if (bad) throw new BadRequestException('Hóa đơn chỉ gắn được với nghiệm thu, tạm ứng, đợt thanh toán của chính hợp đồng này.');
  }

  private acceptance(d: AcceptanceDto) {
    return {
      ...(d.kind && { kind: d.kind }), fromOn: date(d.fromOn), toOn: date(d.toOn), ...(d.minutesRef !== undefined && { minutesRef: d.minutesRef }),
      ...(d.extraValue !== undefined && { extraValue: d.extraValue || '0' }), ...(d.appendixId !== undefined && { appendixId: d.appendixId }), ...(d.note !== undefined && { note: d.note }),
    };
  }

  private advance(d: AdvanceDto) {
    return { docsCompleteOn: date(d.docsCompleteOn), ...(d.documentRef !== undefined && { documentRef: d.documentRef }), ...(d.note !== undefined && { note: d.note }) };
  }

  private invoice(d: InvoiceDto) {
    return {
      ...(d.symbol !== undefined && { symbol: d.symbol }), ...(d.kind && { kind: d.kind }), ...(d.sellerTaxCode !== undefined && { sellerTaxCode: d.sellerTaxCode }),
      ...(d.sellerName !== undefined && { sellerName: d.sellerName }), ...(d.vatRate !== undefined && { vatRate: d.vatRate }), ...(d.tax !== undefined && { tax: d.tax || '0' }),
      ...(d.acceptanceId !== undefined && { acceptanceId: d.acceptanceId }), ...(d.advanceId !== undefined && { advanceId: d.advanceId }), ...(d.claimId !== undefined && { claimId: d.claimId }),
      ...(d.checked !== undefined && { checked: d.checked }), ...(d.note !== undefined && { note: d.note }),
    };
  }

  private event(d: EventDto) {
    return { effectiveOn: date(d.effectiveOn), ...(d.reason !== undefined && { reason: d.reason }), ...(d.basisRef !== undefined && { basisRef: d.basisRef }), ...(d.sunkCost !== undefined && { sunkCost: d.sunkCost }) };
  }
}
