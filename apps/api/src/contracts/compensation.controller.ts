import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, UnprocessableEntityException } from '@nestjs/common';
import { body, lines as multiline, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsNumberString, IsOptional, IsString, IsUUID, Length, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import type { AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError, paged, pageArgs, type ListQuery } from '../common/list';
import type { ApprovalRequest, CompensationPaymentKind, FigureSource, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { figuresOf } from './figures';

export const IN_PLAN = 'COMPENSATION_IN_PLAN';
export const OVER_PLAN = 'COMPENSATION_OVER_PLAN';
const OVER_CODE = 'CP1.10';
const ORGANIZING_CODE = 'CP1.08';
const KINDS: CompensationPaymentKind[] = ['WITHIN_PLAN', 'OVER_PLAN', 'BEFORE_PLAN'];
const SOURCES: FigureSource[] = ['CONFIRMED', 'INFERRED'];
const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');

/** BR-335: an ID card, account or phone number, or an e-mail, does not belong in these summary records. */
const PERSONAL = /(\b\d{9,12}\b|\b\d{4}[ .-]?\d{4}[ .-]?\d{4,}\b|@|\+84|\b0\d{9}\b)/;
export function refusePersonal(fields: Record<string, string | undefined | null>) {
  const bad = Object.entries(fields).filter(([, v]) => v && PERSONAL.test(v)).map(([k]) => k);
  if (bad.length) throw new UnprocessableEntityException(`Không ghi số CCCD, số tài khoản, số điện thoại hay email vào hồ sơ bồi thường (${bad.join(', ')}).`);
}

class PlanLineDto {
  @IsString() @Length(1, 20) costCode!: string;
  @Transform(trim) @IsString() @Length(1, 500) description!: string;
  @IsNumberString({ no_symbols: true }) amount!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) basis?: string;
}

class PlanFields {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 40) code?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 60) batch?: string;
  @IsOptional() @IsUUID() replacesId?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 120) decisionRef?: string;
  @IsOptional() @IsDateString({ strict: true }) decidedOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) authority?: string;
  @IsOptional() @IsNumberString() areaM2?: string | null;
  @IsOptional() @IsInt() @Min(0) households?: number | null;
  @IsOptional() @IsInt() @Min(0) organizations?: number | null;
  @IsOptional() @IsInt() @Min(0) parcels?: number | null;
  @IsOptional() @IsBoolean() resettlement?: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 120) paymentTime?: string;
  @IsOptional() @Transform(multiline) @IsString() @Length(0, 2000) note?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(60) @ValidateNested({ each: true }) @Type(() => PlanLineDto) lines?: PlanLineDto[];
}
class CreatePlan extends PlanFields {
  @IsString() @Length(1, 20) projectCode!: string;
}

class PaymentLineDto {
  @IsString() @Length(1, 20) costCode!: string;
  @IsOptional() @IsBoolean() unallocated?: boolean;
  @IsNumberString({ no_symbols: true }) amount!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) description?: string;
}
class PaymentFields {
  @IsOptional() @IsUUID() planId?: string | null;
  @IsOptional() @IsIn(KINDS) kind?: CompensationPaymentKind;
  @IsOptional() @IsDateString({ strict: true }) requestedOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) paidOn?: string | null;
  @IsOptional() @IsInt() @Min(0) households?: number | null;
  @IsOptional() @IsInt() @Min(0) parcels?: number | null;
  @IsOptional() @IsInt() @Min(0) scopeParcels?: number | null;
  @IsOptional() @IsNumberString({ no_symbols: true }) scopePlanAmount?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) basis?: string;
  @IsOptional() @IsIn(SOURCES) source?: FigureSource;
  @IsOptional() @Transform(multiline) @IsString() @Length(0, 2000) note?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => PaymentLineDto) lines?: PaymentLineDto[];
}
class CreatePayment extends PaymentFields {
  @IsString() @Length(1, 20) projectCode!: string;
}

const date = (v: string | null | undefined) => (v === undefined ? undefined : v ? new Date(v) : null);

/** MN-12 «Bồi thường, hỗ trợ (BTHT)» (SCR-T3-07): plans, what they approve by cost code, and the payment rounds against them. */
@Controller('compensation')
export class CompensationController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
  ) {
    const approve = async (r: ApprovalRequest) => {
      const id = (r.payload as { compensationPaymentId?: string }).compensationPaymentId;
      if (!id) return;
      const moved = await this.prisma.compensationPayment.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'APPROVED', approvedAt: new Date() } });
      if (!moved.count) throw new ConflictException('Đợt chi trả này không còn chờ duyệt.');
    };
    approvals.onApproved(IN_PLAN, approve);
    approvals.onApproved(OVER_PLAN, approve);
  }

  /** «Duyệt – thực chi»: the effective plan by cost code against what approved rounds paid. */
  @Get('summary')
  @Need('pm.contracts.view')
  async summary(@Query('project') project: string, @Query('plan') planId?: string) {
    await this.catchUp(project);
    const plans = await this.prisma.compensationPlan.findMany({ where: { projectCode: project ?? '', status: 'APPROVED' }, include: { lines: true }, orderBy: [{ decidedOn: 'desc' }, { createdAt: 'desc' }] });
    // The effective plan is the newest approved one no other approved plan replaces.
    const effective = plans.find((p) => !plans.some((q) => q.replacesId === p.id)) ?? null;
    // «Lọc theo phương án»: another approved plan against the rounds paid under it; the effective one counts every round.
    const picked = planId ? plans.find((p) => p.id === planId) ?? null : null;
    const plan = picked ?? effective;
    const payments = await this.prisma.compensationPayment.findMany({ where: { projectCode: project ?? '', status: { in: ['APPROVED', 'PENDING'] }, ...(picked && picked !== effective && { planId: picked.id }) }, include: { lines: true } });
    const codes = await this.prisma.costCode.findMany({ where: { code: { startsWith: 'CP1' } }, orderBy: { sortOrder: 'asc' } });
    const approvedPaid = payments.filter((p) => p.status === 'APPROVED');
    const sum = (rows: typeof payments, code?: string) => rows.flatMap((p) => p.lines).filter((l) => !code || l.costCode === code).reduce((s, l) => s + big(l.amount), 0n);
    const planTotal = plan?.lines.reduce((s, l) => s + big(l.amount), 0n) ?? 0n;
    const confirmed = sum(approvedPaid.filter((p) => p.source === 'CONFIRMED')), inferred = sum(approvedPaid.filter((p) => p.source === 'INFERRED'));
    const scopePlan = approvedPaid.reduce((s, p) => s + big(p.scopePlanAmount), 0n);
    const rows = codes.filter((c) => c.level === 2 || c.code === 'CP1').map((c) => {
      const approved = plan?.lines.filter((l) => l.costCode === c.code).reduce((s, l) => s + big(l.amount), 0n) ?? 0n;
      const paid = sum(approvedPaid, c.code);
      return {
        code: c.code, name: c.name, description: plan?.lines.find((l) => l.costCode === c.code)?.description ?? null, approved: approved.toString(), paid: paid.toString(),
        diff: (approved - paid).toString(), percent: approved > 0n ? Number((paid * 10000n) / approved) / 100 : null,
        flags: [...(c.code === OVER_CODE && paid > 0n ? ['Chi vượt phương án'] : []), ...(approved > 0n && paid > approved ? ['Vượt mức duyệt'] : []), ...(c.code === 'CP1' && paid > 0n ? ['Chưa phân khoản'] : [])],
      };
    }).filter((r) => r.approved !== '0' || r.paid !== '0');
    // «So sánh chi phí tổ chức thực hiện»: what the plan allows for organising the work against the service contracts signed for it.
    const organizing = await this.prisma.contract.findMany({ where: { projectCode: project ?? '', status: { not: 'DRAFT' }, OR: [{ costCode: ORGANIZING_CODE }, { costCode: null, package: { costCode: ORGANIZING_CODE } }] }, orderBy: { number: 'asc' } });
    const orgFigures = await figuresOf(this.prisma, organizing);
    const orgApproved = plan?.lines.filter((l) => l.costCode === ORGANIZING_CODE).reduce((s, l) => s + big(l.amount), 0n) ?? 0n;
    const orgCommitted = organizing.reduce((s, c) => s + orgFigures.get(c.id)!.effective, 0n);
    return {
      plan: plan && { id: plan.id, code: plan.code, decisionRef: plan.decisionRef, decidedOn: day(plan.decidedOn) },
      plans: plans.map((p) => ({ id: p.id, code: p.code, decisionRef: p.decisionRef, effective: p === effective })),
      organizing: {
        approved: orgApproved.toString(), committed: orgCommitted.toString(), diff: (orgApproved - orgCommitted).toString(),
        contracts: organizing.map((c) => ({ id: c.id, number: c.number, name: c.name, committed: orgFigures.get(c.id)!.effective.toString() })),
      },
      cards: {
        approved: planTotal.toString(), paid: (confirmed + inferred).toString(), confirmed: confirmed.toString(), inferred: inferred.toString(),
        // Like for like: what the plan approves for the parcels already paid, when the rounds say it.
        diff: scopePlan > 0n ? (scopePlan - confirmed - inferred).toString() : null, diffWhole: (planTotal - confirmed - inferred).toString(),
        pending: sum(payments.filter((p) => p.status === 'PENDING')).toString(),
      },
      rows,
    };
  }

  @Get('plans')
  @Need('pm.contracts.view')
  plans(@Query() q: ListQuery) {
    const where: Prisma.CompensationPlanWhereInput = { projectCode: q.project ?? '' };
    return paged(this.prisma.compensationPlan.findMany({ where, include: { lines: true, _count: { select: { lands: true, rates: true } } }, ...pageArgs(q, ['code', 'decidedOn?'], 'decidedOn?:desc', 'code') }), this.prisma.compensationPlan.count({ where }))
      .then((p) => ({ ...p, items: p.items.map((x) => this.planView(x)) }));
  }

  @Get('plans/:id')
  @Need('pm.contracts.view')
  async plan(@Param('id', ParseUUIDPipe) id: string) {
    const p = await this.prisma.compensationPlan.findUnique({ where: { id }, include: { lines: { orderBy: { sortOrder: 'asc' } }, rates: { orderBy: { sortOrder: 'asc' } }, lands: { orderBy: { sortOrder: 'asc' } }, _count: { select: { lands: true, rates: true } } } });
    if (!p) throw new NotFoundException('Không tìm thấy phương án.');
    return {
      ...this.planView(p),
      rates: p.rates.map((r) => ({ ...r, unitPrice: r.unitPrice.toString() })),
      lands: p.lands.map((l) => ({ ...l, areaM2: l.areaM2.toString() })),
    };
  }

  @Post('plans')
  @Need('pm.payments')
  async createPlan(@Body(body(CreatePlan)) dto: CreatePlan, @Req() req: AuthedRequest) {
    if (!dto.code) throw new BadRequestException('Cần mã phương án.');
    await this.checkPlan(dto);
    return this.prisma.compensationPlan.create({ data: { ...this.planData(dto), projectCode: dto.projectCode, code: dto.code, createdById: req.auth.sub, lines: { create: this.planLines(dto.lines ?? []) } } })
      .catch((e) => friendlyWriteError(e, { unique: 'Mã phương án đã có trong dự án.' }));
  }

  @Patch('plans/:id')
  @Need('pm.payments')
  async updatePlan(@Param('id', ParseUUIDPipe) id: string, @Body(body(PlanFields)) dto: PlanFields) {
    const cur = await this.prisma.compensationPlan.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy phương án.');
    if (cur.sourceKey) throw new ConflictException('Phương án nạp từ quyết định đã duyệt không sửa; lập phương án điều chỉnh thay thế nó.');
    await this.checkPlan(dto);
    return this.prisma.$transaction(async (tx) => {
      if (dto.lines) await tx.compensationPlanLine.deleteMany({ where: { planId: id } });
      return tx.compensationPlan.update({ where: { id }, data: { ...this.planData({ ...dto, decisionRef: dto.decisionRef ?? cur.decisionRef, decidedOn: dto.decidedOn === undefined ? day(cur.decidedOn) : dto.decidedOn }), ...(dto.code && { code: dto.code }), ...(dto.lines && { lines: { create: this.planLines(dto.lines) } }) } });
    }).catch((e) => friendlyWriteError(e, { unique: 'Mã phương án đã có trong dự án.' }));
  }

  @Delete('plans/:id')
  @Need('pm.payments')
  async removePlan(@Param('id', ParseUUIDPipe) id: string) {
    const cur = await this.prisma.compensationPlan.findUnique({ where: { id }, include: { _count: { select: { payments: true } } } });
    if (!cur) throw new NotFoundException('Không tìm thấy phương án.');
    if (cur._count.payments) throw new ConflictException('Phương án đã có đợt chi trả; lập phương án điều chỉnh thay vì xoá.');
    if (cur.sourceKey) throw new ConflictException('Phương án nạp từ quyết định đã duyệt không xoá được.');
    await this.prisma.compensationPlan.delete({ where: { id } });
    return { ok: true };
  }

  @Get('payments')
  @Need('pm.contracts.view')
  async payments(@Query() q: ListQuery) {
    await this.catchUp(q.project ?? '');
    const where: Prisma.CompensationPaymentWhereInput = { projectCode: q.project ?? '' };
    const page = await paged(this.prisma.compensationPayment.findMany({ where, include: { lines: true, plan: { select: { code: true } } }, ...pageArgs(q, ['number', 'requestedOn?'], 'number:desc') }), this.prisma.compensationPayment.count({ where }));
    return { ...page, items: page.items.map((p) => this.paymentView(p)) };
  }

  @Post('payments')
  @Need('pm.payments')
  async createPayment(@Body(body(CreatePayment)) dto: CreatePayment, @Req() req: AuthedRequest) {
    if (!dto.lines?.length) throw new BadRequestException('Ghi ít nhất một khoản chi phí và số tiền.');
    await this.checkPayment(dto);
    const last = await this.prisma.compensationPayment.aggregate({ where: { projectCode: dto.projectCode }, _max: { number: true } });
    return this.prisma.compensationPayment.create({
      data: { ...this.paymentData(dto), projectCode: dto.projectCode, number: (last._max.number ?? 0) + 1, kind: this.kindOf(dto), createdById: req.auth.sub, lines: { create: this.paymentLines(dto.lines) } },
      include: { lines: true, plan: { select: { code: true } } },
    }).then((p) => this.paymentView(p));
  }

  @Patch('payments/:id')
  @Need('pm.payments')
  async updatePayment(@Param('id', ParseUUIDPipe) id: string, @Body(body(PaymentFields)) dto: PaymentFields) {
    const cur = await this.editable(id);
    await this.checkPayment(dto);
    const lines = dto.lines ?? (await this.prisma.compensationPaymentLine.findMany({ where: { paymentId: id } })).map((l) => ({ costCode: l.costCode, amount: l.amount.toFixed(0) }));
    await this.prisma.$transaction(async (tx) => {
      if (dto.lines) await tx.compensationPaymentLine.deleteMany({ where: { paymentId: id } });
      await tx.compensationPayment.update({ where: { id }, data: { ...this.paymentData(dto), kind: this.kindOf({ kind: dto.kind ?? cur.kind, lines }), ...(dto.lines && { lines: { create: this.paymentLines(dto.lines) } }) } });
    });
    return { ok: true };
  }

  @Delete('payments/:id')
  @Need('pm.payments')
  async removePayment(@Param('id', ParseUUIDPipe) id: string) {
    await this.editable(id);
    await this.prisma.compensationPayment.delete({ where: { id } });
    return { ok: true };
  }

  @Post('payments/:id/submit')
  @Need('pm.payments')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const p = await this.editable(id);
    const lines = await this.prisma.compensationPaymentLine.findMany({ where: { paymentId: id } });
    const amount = lines.reduce((s, l) => s + Number(l.amount), 0);
    const rule = p.kind === 'OVER_PLAN' ? OVER_PLAN : IN_PLAN;
    const request = await this.approvals.submit({
      ruleCode: rule, docRef: `BTHT-${p.projectCode}-${p.number}`, title: `Chi trả bồi thường, hỗ trợ đợt ${p.number}${p.kind === 'OVER_PLAN' ? ' (vượt phương án)' : ''}`, amount,
      link: `/btht?project=${p.projectCode}&tab=chi-tra`, projectCode: p.projectCode, createdById: req.auth.sub, payload: { compensationPaymentId: id },
    });
    await this.prisma.compensationPayment.update({ where: { id }, data: { status: 'PENDING', requestId: request.id } });
    return { ok: true, requestId: request.id, rule };
  }

  @Post('payments/:id/withdraw')
  @Need('pm.payments')
  async withdraw(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const p = await this.prisma.compensationPayment.findUnique({ where: { id } });
    if (!p || p.status !== 'PENDING' || !p.requestId) throw new ConflictException('Đợt chi trả này không ở bước chờ duyệt.');
    await this.approvals.cancel(p.requestId, req.auth.sub);
    await this.prisma.compensationPayment.update({ where: { id }, data: { status: 'DRAFT', requestId: null } });
    return { ok: true };
  }

  /** BR-333b: any amount on «chi vượt phương án» makes the round an over-plan one, whatever was picked. */
  private kindOf(dto: { kind?: CompensationPaymentKind; lines?: { costCode: string; amount: string }[] }): CompensationPaymentKind {
    if ((dto.lines ?? []).some((l) => l.costCode === OVER_CODE && BigInt(l.amount) > 0n)) return 'OVER_PLAN';
    return dto.kind && dto.kind !== 'OVER_PLAN' ? dto.kind : 'WITHIN_PLAN';
  }

  private async editable(id: string) {
    const p = await this.prisma.compensationPayment.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('Không tìm thấy đợt chi trả.');
    const moved = p.status === 'PENDING' ? (await lapsed(this.prisma, [p.requestId])).get(p.requestId ?? '') : undefined;
    const status = moved ?? p.status;
    if (status === 'PENDING') throw new ConflictException('Đợt chi trả đang chờ duyệt; rút về trước khi sửa.');
    if (status === 'APPROVED') throw new ConflictException('Đợt chi trả đã duyệt không sửa, không xoá được.');
    return p;
  }

  private async catchUp(project: string) {
    const rows = await this.prisma.compensationPayment.findMany({ where: { projectCode: project, status: 'PENDING' }, select: { id: true, requestId: true } });
    const moved = await lapsed(this.prisma, rows.map((r) => r.requestId));
    for (const r of rows) {
      const to = moved.get(r.requestId ?? '');
      if (to) await this.prisma.compensationPayment.update({ where: { id: r.id }, data: { status: to, ...(to === 'DRAFT' && { requestId: null }) } });
    }
  }

  private async checkCodes(codes: string[]) {
    const found = new Set((await this.prisma.costCode.findMany({ where: { code: { in: codes } }, select: { code: true } })).map((c) => c.code));
    const bad = codes.filter((c) => !found.has(c) || !c.startsWith('CP1'));
    if (bad.length) throw new BadRequestException(`Khoản chi phí phải là mã CP1 trong danh mục: ${bad.join(', ')}.`);
  }

  private async checkPlan(dto: PlanFields) {
    refusePersonal({ 'Ghi chú': dto.note, 'Cơ quan': dto.authority, ...Object.fromEntries((dto.lines ?? []).flatMap((l, i) => [[`Diễn giải dòng ${i + 1}`, l.description], [`Căn cứ dòng ${i + 1}`, l.basis]])) });
    if (dto.lines) await this.checkCodes(dto.lines.map((l) => l.costCode));
  }

  private async checkPayment(dto: PaymentFields) {
    refusePersonal({ 'Ghi chú': dto.note, 'Căn cứ': dto.basis, ...Object.fromEntries((dto.lines ?? []).map((l, i) => [`Diễn giải dòng ${i + 1}`, l.description])) });
    if (dto.lines) await this.checkCodes(dto.lines.map((l) => l.costCode));
    if (dto.planId && !(await this.prisma.compensationPlan.findUnique({ where: { id: dto.planId } }))) throw new BadRequestException('Không tìm thấy phương án.');
    if (dto.paidOn && dto.requestedOn && dto.paidOn < dto.requestedOn) throw new BadRequestException('Ngày chi không được trước ngày đề nghị.');
  }

  private planData(d: PlanFields) {
    return {
      ...(d.batch !== undefined && { batch: d.batch }), ...(d.replacesId !== undefined && { replacesId: d.replacesId }), ...(d.decisionRef !== undefined && { decisionRef: d.decisionRef }),
      decidedOn: date(d.decidedOn), ...(d.authority !== undefined && { authority: d.authority }), ...(d.areaM2 !== undefined && { areaM2: d.areaM2 || null }),
      ...(d.households !== undefined && { households: d.households }), ...(d.organizations !== undefined && { organizations: d.organizations }), ...(d.parcels !== undefined && { parcels: d.parcels }),
      ...(d.resettlement !== undefined && { resettlement: d.resettlement }), ...(d.paymentTime !== undefined && { paymentTime: d.paymentTime }), ...(d.note !== undefined && { note: d.note }),
      // A plan is the authority's decision: recorded with its number and date, it is the approved one.
      status: d.decisionRef && d.decidedOn ? 'APPROVED' as const : 'DRAFT' as const,
    };
  }

  private planLines = (l: PlanLineDto[]) => l.map((x, sortOrder) => ({ costCode: x.costCode, description: x.description, amount: x.amount, basis: x.basis ?? '', sortOrder }));
  private paymentLines = (l: PaymentLineDto[]) => l.map((x) => ({ costCode: x.costCode, unallocated: x.unallocated ?? false, amount: x.amount, description: x.description ?? '' }));

  private paymentData(d: PaymentFields) {
    return {
      ...(d.planId !== undefined && { planId: d.planId }), requestedOn: date(d.requestedOn), paidOn: date(d.paidOn),
      ...(d.households !== undefined && { households: d.households }), ...(d.parcels !== undefined && { parcels: d.parcels }), ...(d.scopeParcels !== undefined && { scopeParcels: d.scopeParcels }),
      ...(d.scopePlanAmount !== undefined && { scopePlanAmount: d.scopePlanAmount || null }), ...(d.basis !== undefined && { basis: d.basis }), ...(d.source && { source: d.source }), ...(d.note !== undefined && { note: d.note }),
    };
  }

  private planView(p: Prisma.CompensationPlanGetPayload<{ include: { lines: true; _count: { select: { lands: true; rates: true } } } }>) {
    return {
      id: p.id, code: p.code, batch: p.batch, replacesId: p.replacesId, decisionRef: p.decisionRef, decidedOn: day(p.decidedOn), authority: p.authority, areaM2: p.areaM2?.toString() ?? null,
      households: p.households, organizations: p.organizations, parcels: p.parcels, resettlement: p.resettlement, paymentTime: p.paymentTime, note: p.note, status: p.status, loaded: !!p.sourceKey,
      total: p.lines.reduce((s, l) => s + big(l.amount), 0n).toString(), lands: p._count.lands, rates: p._count.rates,
      lines: p.lines.sort((a, b) => a.sortOrder - b.sortOrder).map((l) => ({ id: l.id, costCode: l.costCode, description: l.description, amount: l.amount.toFixed(0), basis: l.basis })),
    };
  }

  private paymentView(p: Prisma.CompensationPaymentGetPayload<{ include: { lines: true } }> & { plan: { code: string } | null }) {
    const total = p.lines.reduce((s, l) => s + big(l.amount), 0n), over = p.lines.filter((l) => l.costCode === OVER_CODE).reduce((s, l) => s + big(l.amount), 0n);
    return {
      id: p.id, number: p.number, kind: p.kind, plan: p.plan, planId: p.planId, requestedOn: day(p.requestedOn), paidOn: day(p.paidOn), households: p.households, parcels: p.parcels,
      scopeParcels: p.scopeParcels, scopePlanAmount: p.scopePlanAmount?.toFixed(0) ?? null, basis: p.basis, source: p.source, note: p.note, status: p.status, requestId: p.requestId,
      total: total.toString(), over: over.toString(), lines: p.lines.map((l) => ({ id: l.id, costCode: l.costCode, unallocated: l.unallocated, amount: l.amount.toFixed(0), description: l.description })),
    };
  }
}
