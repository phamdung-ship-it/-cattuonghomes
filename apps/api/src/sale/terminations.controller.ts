import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import type { AuthedRequest } from '../auth/auth.guard';
import { listParam, pageArgs, paged, type ListQuery } from '../common/list';
import type { Prisma, SaleTermination } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { BAN_HEAD, BAN_RULE, isBan } from './ban';
import { big, holdersOf, nextCode } from './common';
import { money } from './deal';
import { placeUnits } from './place';

const STATUSES = ['DRAFT', 'IN_APPROVAL', 'APPROVED', 'REFUNDED', 'REJECTED', 'CANCELLED'] as const;
export const TERMINATION_LABEL: Record<string, string> = { DRAFT: 'Đang lập', IN_APPROVAL: 'Chờ Tổng giám đốc duyệt', APPROVED: 'Đã duyệt, chờ hoàn tiền', REFUNDED: 'Đã hoàn tiền', REJECTED: 'Không được duyệt', CANCELLED: 'Đã hủy' };
export const KIND_LABEL: Record<string, string> = { DEPOSIT: 'Hủy cọc', CONTRACT: 'Thanh lý hợp đồng mua bán' };
/** The Khối's own words (S.duyet of their app); the Ban keeps its QT-17 steps above. */
const KHOI_LABEL: Record<string, string> = { DRAFT: 'Nháp', IN_APPROVAL: 'Chờ duyệt', APPROVED: 'Đã duyệt', REFUNDED: 'Đã chi trả', REJECTED: 'Từ chối', CANCELLED: 'Đã hủy' };
export const REQUEST_LABEL: Record<string, string> = { CANCEL: 'Hủy giao dịch', SWAP_UNIT: 'Đổi căn', SWAP_CUSTOMER: 'Thay đổi khách hàng', LIQUIDATE: 'Thanh lý hợp đồng' };
/** Khối projects: the head of sales approves in the approvals inbox, as their «Trình duyệt» goes to truong_phong / lanh_dao. */
export const KHOI_TERMINATION_RULE = 'SALE_TERMINATION';
const REQUESTS = ['CANCEL', 'SWAP_UNIT', 'SWAP_CUSTOMER', 'LIQUIDATE'] as const;
const PLANS = ['REFUND', 'TRANSFER', 'OTHER'] as const;
const LIVE_HOLD = ['HELD', 'DEPOSITED', 'EXPIRED'] as const;

class EditDto {
  @Transform(lines) @IsString() @Length(5, 2000) reason!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) retention?: string;
  @IsOptional() @IsUUID() swapUnitId?: string | null;
  @IsOptional() @IsUUID() newCustomerId?: string | null;
  @IsOptional() @IsIn(REQUESTS) requestKind?: (typeof REQUESTS)[number];
  @IsOptional() @IsIn(PLANS) moneyPlan?: (typeof PLANS)[number];
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) moneyNote?: string;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000_000_000) deduction?: number;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) deductionNote?: string;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000_000_000) refund?: number;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) handlerDept?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) papers?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
  @IsOptional() @IsInt() @Min(0) @Max(365) waitDays?: number;
  @IsOptional() @IsDateString({ strict: true }) refundPlanOn?: string | null;
}

class CreateDto extends EditDto {
  @IsOptional() @IsUUID() bookingId?: string;
  @IsOptional() @IsUUID() contractId?: string;
}

class LegalDto {
  @Transform(lines) @IsString() @Length(5, 4000) opinion!: string;
}

class SheetDto {
  @IsInt() @Min(0) @Max(1_000_000_000_000) penalty!: number;
  @IsInt() @Min(0) @Max(1_000_000_000_000) waived!: number;
  @IsInt() @Min(0) @Max(1_000_000_000_000) refund!: number;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000_000_000) deduction?: number;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) deductionNote?: string;
  @IsOptional() @IsDateString({ strict: true }) refundPlanOn?: string | null;
}

class RefundDto {
  @IsDateString({ strict: true }) signedOn!: string;
  @IsDateString({ strict: true }) refundOn!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) refundRef?: string;
}

/**
 * QT-17 for Ban projects: a cancelled deposit or a liquidated contract is not done on the spot. Pháp chế writes the legal
 * consequence, Kế toán Ban the sheet of what was received, the penalty, what is waived and what goes back; the Giám đốc
 * Ban submits and the CEO approves (SALE_CANCEL_BAN, SALE_LIQUIDATION_BAN). The refund is recorded only against a signed
 * liquidation record, and the unit returns to the board for its group and price to be looked at again.
 */
@Controller('sale/terminations')
export class SaleTerminationsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {
    approvals.onApproved(BAN_RULE.cancel, async (r) => {
      const t = await this.prisma.saleTermination.findFirst({ where: { approvalRequestId: r.id, status: 'IN_APPROVAL' } });
      if (!t?.bookingId) return;
      const b = await this.prisma.saleBooking.findUniqueOrThrow({ where: { id: t.bookingId } });
      if (b.status !== 'DEPOSITED') throw new ConflictException('Giao dịch không còn ở bước đã cọc.');
      await this.prisma.$transaction([
        this.prisma.saleBooking.update({ where: { id: b.id }, data: { status: 'CANCELLED', cancelReason: t.reason, cancelledAt: new Date() } }),
        this.prisma.saleUnit.updateMany({ where: { id: t.unitId, status: 'DEPOSITED' }, data: { status: 'AVAILABLE', reviewDue: true } }),
        this.prisma.saleTermination.update({ where: { id: t.id }, data: { status: 'APPROVED' } }),
      ]);
      await this.tell(t, 'đã được duyệt');
    });
    approvals.onApproved(KHOI_TERMINATION_RULE, async (r) => {
      const t = await this.prisma.saleTermination.findFirst({ where: { approvalRequestId: r.id, status: 'IN_APPROVAL' } });
      if (!t) return;
      const today = vnDay(new Date());
      if (t.bookingId) {
        const b = await this.prisma.saleBooking.findUniqueOrThrow({ where: { id: t.bookingId } });
        if (!(LIVE_HOLD as readonly string[]).includes(b.status)) throw new ConflictException('Phiếu đăng ký không còn hiệu lực.');
        await this.prisma.saleBooking.update({ where: { id: b.id }, data: { status: 'CANCELLED', cancelReason: t.reason, cancelledAt: new Date() } });
        await this.prisma.saleUnit.updateMany({ where: { id: t.unitId, status: { in: ['RESERVED', 'DEPOSITED'] }, bookings: { none: { status: { in: ['PENDING_APPROVAL', 'HELD', 'DEPOSITED'] } } } }, data: { status: 'AVAILABLE' } });
      } else if (t.contractId) {
        await this.prisma.saleContract.update({ where: { id: t.contractId }, data: { status: 'LIQUIDATED', liquidatedOn: new Date(today) } });
        await this.prisma.saleUnit.update({ where: { id: t.unitId }, data: { status: 'AVAILABLE' } });
      }
      // «Ngày dự kiến chi trả» = the liquidation day + «Số ngày chi trả tiền», unless typed in.
      await this.prisma.saleTermination.update({ where: { id: t.id }, data: { status: 'APPROVED', signedOn: t.signedOn ?? new Date(today), refundPlanOn: t.refundPlanOn ?? new Date(addDays(today, t.waitDays)) } });
      await this.tell(t, 'đã được duyệt');
    });
    approvals.onApproved(BAN_RULE.liquidation, async (r) => {
      const t = await this.prisma.saleTermination.findFirst({ where: { approvalRequestId: r.id, status: 'IN_APPROVAL' } });
      if (!t?.contractId) return;
      await this.prisma.$transaction([
        this.prisma.saleContract.update({ where: { id: t.contractId }, data: { status: 'LIQUIDATED', liquidatedOn: new Date(vnDay(new Date())) } }),
        this.prisma.saleUnit.update({ where: { id: t.unitId }, data: { status: 'AVAILABLE', reviewDue: true } }),
        this.prisma.saleTermination.update({ where: { id: t.id }, data: { status: 'APPROVED' } }),
      ]);
      await this.tell(t, 'đã được duyệt');
    });
  }

  @Get()
  @Need('sale.view')
  async list(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    await this.catchUp();
    const status = listParam(q.status, STATUSES);
    const text = q.q?.trim();
    const kept = await placeUnits(this.prisma, q);
    const base: Prisma.SaleTerminationWhereInput = { ...(q.project && { projectCode: q.project }), ...(kept && { unitId: { in: kept.map((u) => u.id) } }), ...(q.kind === 'DEPOSIT' || q.kind === 'CONTRACT' ? { kind: q.kind } : {}) };
    const hits = text ? (await this.prisma.saleUnit.findMany({ where: { code: { contains: text, mode: 'insensitive' }, ...(q.project && { projectCode: q.project }) }, select: { id: true }, take: 200 })).map((u) => u.id) : [];
    const where: Prisma.SaleTerminationWhereInput = { ...base, ...(status && { status: { in: status } }), ...(text && { OR: [{ code: { contains: text, mode: 'insensitive' } }, { unitId: { in: hits } }] }) };
    const page = await paged(this.prisma.saleTermination.findMany({ where, ...pageArgs(q, ['code', 'createdAt', 'refund'], 'createdAt:desc') }), this.prisma.saleTermination.count({ where }));
    const who = { select: { code: true, name: true, phone: true } };
    const [units, bookings, contracts, counts, bans, projects] = await Promise.all([
      this.prisma.saleUnit.findMany({ where: { id: { in: page.items.flatMap((t) => [t.unitId, ...(t.swapUnitId ? [t.swapUnitId] : [])]) } }, select: { id: true, code: true } }),
      this.prisma.saleBooking.findMany({ where: { id: { in: page.items.flatMap((t) => (t.bookingId ? [t.bookingId] : [])) } }, select: { id: true, code: true, customer: who } }),
      this.prisma.saleContract.findMany({ where: { id: { in: page.items.flatMap((t) => (t.contractId ? [t.contractId] : [])) } }, select: { id: true, code: true, contractNo: true, status: true, liquidatedOn: true, customer: who } }),
      this.prisma.saleTermination.groupBy({ by: ['status'], where: base, _count: true }),
      this.banProjects(),
      this.prisma.project.findMany({ where: { code: { in: [...new Set(page.items.map((t) => t.projectCode))] } }, select: { code: true, name: true, displayName: true } }),
    ]);
    return {
      ...page,
      counts: Object.fromEntries(counts.map((c) => [c.status, c._count])),
      items: page.items.map((t) => {
        const k = contracts.find((c) => c.id === t.contractId);
        const b = bookings.find((x) => x.id === t.bookingId);
        const p = projects.find((x) => x.code === t.projectCode);
        return {
          ...this.view(t, bans.has(t.projectCode)), unit: units.find((u) => u.id === t.unitId)?.code ?? '', booking: b?.code ?? '', contract: k ? k.contractNo ?? k.code : '', reason: t.reason, swapUnit: units.find((u) => u.id === t.swapUnitId)?.code ?? '',
          project: p?.displayName ?? p?.name ?? t.projectCode, customer: k?.customer ?? b?.customer ?? null, contractStatus: k?.status ?? null, liquidateOn: day(t.signedOn ?? k?.liquidatedOn ?? null),
        };
      }),
      canCreate: can(req.auth, 'sale.deal', 'sale.ban'),
    };
  }

  @Get(':id')
  @Need('sale.view')
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.catchUp();
    const t = await this.find(id);
    const unit = await this.prisma.saleUnit.findUniqueOrThrow({ where: { id: t.unitId }, select: { id: true, code: true, kind: true } });
    const booking = t.bookingId ? await this.prisma.saleBooking.findUnique({ where: { id: t.bookingId }, select: { code: true, customer: { select: { name: true, phone: true } } } }) : null;
    const contract = t.contractId ? await this.prisma.saleContract.findUnique({ where: { id: t.contractId }, select: { code: true, contractNo: true, customer: { select: { name: true, phone: true } } } }) : null;
    const people = await this.prisma.user.findMany({ where: { id: { in: [t.legalById, t.sheetById, t.refundById, t.createdById, t.accountingById].filter((x): x is string => !!x) } }, select: { id: true, fullName: true } });
    const [swapUnit, newCustomer] = await Promise.all([
      t.swapUnitId ? this.prisma.saleUnit.findUnique({ where: { id: t.swapUnitId }, select: { id: true, code: true, projectCode: true } }) : null,
      t.newCustomerId ? this.prisma.saleCustomer.findUnique({ where: { id: t.newCustomerId }, select: { id: true, code: true, name: true, phone: true } }) : null,
    ]);
    const name = (u: string | null) => people.find((p) => p.id === u)?.fullName ?? null;
    const draft = t.status === 'DRAFT';
    const ban = await isBan(this.prisma, t.projectCode);
    const project = await this.prisma.project.findUnique({ where: { code: t.projectCode }, select: { name: true, displayName: true } });
    if (!ban) {
      const deal = can(req.auth, 'sale.deal');
      return {
        ...this.view(t, false), unit, booking: booking && { id: t.bookingId, code: booking.code }, contract: contract && { id: t.contractId, code: contract.contractNo ?? contract.code },
        customer: booking?.customer ?? contract?.customer ?? null, legalBy: null, sheetBy: null, refundBy: name(t.refundById), createdBy: name(t.createdById), accountingBy: name(t.accountingById), swapUnit, newCustomer,
        project: project?.displayName ?? project?.name ?? t.projectCode,
        can: {
          edit: draft && deal, track: ['IN_APPROVAL', 'APPROVED', 'REFUNDED'].includes(t.status) && deal, legal: false, sheet: false, submit: draft && deal, withdraw: t.status === 'IN_APPROVAL' && deal,
          refund: t.status === 'APPROVED' && can(req.auth, 'sale.confirm', 'sale.receipts'), files: can(req.auth, 'sale.deal', 'sale.confirm', 'sale.receipts'), toAccounting: t.status === 'APPROVED' && !t.accountingAt && deal, recalc: t.status !== 'CANCELLED' && deal,
        },
      };
    }
    return {
      ...this.view(t, true), project: project?.displayName ?? project?.name ?? t.projectCode, unit, booking: booking && { id: t.bookingId, code: booking.code }, contract: contract && { id: t.contractId, code: contract.contractNo ?? contract.code },
      customer: booking?.customer ?? contract?.customer ?? null, legalBy: name(t.legalById), sheetBy: name(t.sheetById), refundBy: name(t.refundById), createdBy: name(t.createdById), accountingBy: name(t.accountingById), swapUnit, newCustomer,
      can: {
        edit: draft && can(req.auth, 'sale.deal', 'sale.ban'), legal: draft && can(req.auth, 'sale.launch'), sheet: draft && can(req.auth, 'sale.confirm'),
        submit: draft && can(req.auth, 'sale.ban'), withdraw: t.status === 'IN_APPROVAL' && can(req.auth, 'sale.ban'), refund: t.status === 'APPROVED' && can(req.auth, 'sale.confirm', 'sale.receipts'),
        files: can(req.auth, 'sale.ban', 'sale.deal', 'sale.launch', 'sale.confirm'), toAccounting: t.status === 'APPROVED' && !t.accountingAt && can(req.auth, 'sale.deal', 'sale.ban'), track: false, recalc: false,
      },
    };
  }

  /** Step 1: from a booking (Ban: deposited; Khối: any live hold) or a signed contract. */
  @Post()
  @Need('sale.deal', 'sale.ban')
  async create(@Body(body(CreateDto)) dto: CreateDto, @Req() req: AuthedRequest) {
    if (!dto.bookingId === !dto.contractId) throw new BadRequestException('Chọn một giao dịch: giữ chỗ đã cọc hoặc hợp đồng đã ký.');
    let data: { projectCode: string; kind: string; bookingId: string | null; contractId: string | null; unitId: string; paid: bigint };
    if (dto.bookingId) {
      const b = await this.prisma.saleBooking.findUnique({ where: { id: dto.bookingId }, include: { unit: { select: { projectCode: true } }, contract: { select: { id: true } } } });
      if (!b) throw new NotFoundException('Không tìm thấy giữ chỗ.');
      const ban = await isBan(this.prisma, b.unit.projectCode);
      const open = ban ? b.status === 'DEPOSITED' : (LIVE_HOLD as readonly string[]).includes(b.status);
      if (!open) throw new ConflictException(b.contract ? 'Giữ chỗ đã có hợp đồng; xoá dự thảo hoặc lập đề nghị thanh lý hợp đồng.' : ban ? 'Chỉ lập đề nghị hủy cho giữ chỗ đã cọc.' : 'Phiếu đăng ký không còn hiệu lực.');
      const paid = (await this.prisma.saleReceipt.aggregate({ where: { bookingId: b.id }, _sum: { amount: true } }))._sum.amount;
      data = { projectCode: b.unit.projectCode, kind: 'DEPOSIT', bookingId: b.id, contractId: null, unitId: b.unitId, paid: big(paid) };
    } else {
      const c = await this.prisma.saleContract.findUnique({ where: { id: dto.contractId } });
      if (!c) throw new NotFoundException('Không tìm thấy hợp đồng.');
      if (c.status !== 'SIGNED') throw new ConflictException('Chỉ lập đề nghị thanh lý cho hợp đồng đã ký.');
      const paid = (await this.prisma.saleInstallment.aggregate({ where: { contractId: c.id }, _sum: { paidAmount: true } }))._sum.paidAmount;
      data = { projectCode: c.projectCode, kind: 'CONTRACT', bookingId: null, contractId: c.id, unitId: c.unitId, paid: big(paid) };
    }
    const ban = await isBan(this.prisma, data.projectCode);
    const open = await this.prisma.saleTermination.count({ where: { ...(data.bookingId ? { bookingId: data.bookingId } : { contractId: data.contractId }), status: { in: ['DRAFT', 'IN_APPROVAL', 'APPROVED'] } } });
    if (open) throw new ConflictException('Giao dịch đã có đề nghị hủy hoặc thanh lý đang xử lý.');
    const extra = ban ? {} : await this.khoiFields(dto, { unitId: data.unitId, paid: data.paid, requestKind: data.bookingId ? 'CANCEL' : 'LIQUIDATE' });
    const code = await nextCode(this.prisma.saleTermination, ban ? 'TL' : 'HG');
    const t = await this.prisma.saleTermination.create({ data: { ...data, paid: data.paid.toString(), code, reason: dto.reason, retention: dto.retention ?? '', createdById: req.auth.sub, ...extra } });
    if (!ban) return this.view(t, false);
    const people = await holdersOf(this.prisma, 'HOME-ADM-02', 'HOME-BKD-04', BAN_HEAD);
    await this.notifications.notify(people.filter((u) => u !== req.auth.sub), { title: `${KIND_LABEL[t.kind]} ${t.code}: cần ý kiến`, body: 'Pháp chế ghi ý kiến pháp lý, Kế toán Ban lập bảng tính.', link: this.link(t.id) });
    return this.view(t, true);
  }

  /** The Khối's request fields (their cancel_req): kind, money plan, deductions and what goes back, the follow-up. */
  private async khoiFields(dto: EditDto, at: { unitId: string; paid: bigint; requestKind: string }) {
    const requestKind = dto.requestKind ?? at.requestKind;
    if (requestKind === 'SWAP_UNIT' && !dto.swapUnitId) throw new BadRequestException('Đổi căn: chọn căn mới.');
    if (requestKind === 'SWAP_CUSTOMER' && !dto.newCustomerId) throw new BadRequestException('Thay đổi khách hàng: chọn khách hàng mới.');
    if (dto.moneyPlan === 'OTHER' && !dto.moneyNote) throw new BadRequestException('Ghi diễn giải phương án khác.');
    await this.checkSwap(dto, at.unitId);
    const deduction = BigInt(dto.deduction ?? 0);
    if (deduction && !dto.deductionNote) throw new BadRequestException('Ghi diễn giải khoản khấu trừ.');
    if (deduction > at.paid) throw new BadRequestException(`Khấu trừ không vượt số đã thu ${money(at.paid)}.`);
    // Left empty, what goes back is what the buyer paid less the deductions.
    const refund = dto.refund ?? Number(at.paid - deduction);
    if (BigInt(refund) + deduction > at.paid) throw new BadRequestException(`Số phải hoàn trả cộng khấu trừ không vượt số đã thu ${money(at.paid)}.`);
    return {
      requestKind, moneyPlan: dto.moneyPlan ?? 'REFUND', moneyNote: dto.moneyPlan === 'OTHER' ? dto.moneyNote ?? '' : '', swapUnitId: dto.swapUnitId ?? null, newCustomerId: dto.newCustomerId ?? null,
      deduction: deduction.toString(), deductionNote: dto.deductionNote ?? '', refund: refund.toString(), ...(dto.handlerDept && { handlerDept: dto.handlerDept }), ...(dto.papers !== undefined && { papers: dto.papers }),
      note: dto.note ?? '', ...(dto.waitDays !== undefined && { waitDays: dto.waitDays }), ...(dto.refundPlanOn !== undefined && { refundPlanOn: dto.refundPlanOn ? new Date(dto.refundPlanOn) : null }),
    };
  }

  private async checkSwap(dto: EditDto, unitId: string) {
    if (dto.swapUnitId) {
      const u = await this.prisma.saleUnit.findUnique({ where: { id: dto.swapUnitId }, select: { status: true } });
      if (!u || dto.swapUnitId === unitId) throw new BadRequestException('Chọn căn mới khác căn đang thanh lý.');
      if (u.status !== 'AVAILABLE') throw new ConflictException('Căn mới phải đang mở bán.');
    }
    if (dto.newCustomerId && !(await this.prisma.saleCustomer.count({ where: { id: dto.newCustomerId } }))) throw new BadRequestException('Không tìm thấy khách hàng mới.');
  }

  @Patch(':id')
  @Need('sale.deal', 'sale.ban')
  async edit(@Param('id', ParseUUIDPipe) id: string, @Body(body(EditDto)) dto: EditDto) {
    const t = await this.find(id);
    if (!(await isBan(this.prisma, t.projectCode))) {
      // Their «lockKeep»: once sent, only the follow-up of the pay-out still moves.
      if (['IN_APPROVAL', 'APPROVED', 'REFUNDED'].includes(t.status)) {
        return this.view(await this.prisma.saleTermination.update({ where: { id }, data: {
          ...(dto.waitDays !== undefined && { waitDays: dto.waitDays }), ...(dto.refundPlanOn !== undefined && { refundPlanOn: dto.refundPlanOn ? new Date(dto.refundPlanOn) : null }),
          ...(dto.note !== undefined && { note: dto.note }), ...(dto.handlerDept && { handlerDept: dto.handlerDept }), ...(dto.papers !== undefined && { papers: dto.papers }),
        } }), false);
      }
      if (t.status !== 'DRAFT') throw new ConflictException('Chỉ sửa được đề nghị đang lập.');
      const extra = await this.khoiFields(dto, { unitId: t.unitId, paid: big(t.paid), requestKind: t.requestKind || (t.bookingId ? 'CANCEL' : 'LIQUIDATE') });
      return this.view(await this.prisma.saleTermination.update({ where: { id }, data: { reason: dto.reason, retention: dto.retention ?? '', ...extra } }), false);
    }
    if (t.status !== 'DRAFT') throw new ConflictException('Chỉ sửa được đề nghị đang lập.');
    if (dto.swapUnitId) {
      const u = await this.prisma.saleUnit.findUnique({ where: { id: dto.swapUnitId }, select: { projectCode: true, status: true } });
      if (!u || dto.swapUnitId === t.unitId) throw new BadRequestException('Chọn căn mới khác căn đang thanh lý.');
      if (u.status !== 'AVAILABLE') throw new ConflictException('Căn mới phải đang mở bán.');
    }
    if (dto.newCustomerId && !(await this.prisma.saleCustomer.count({ where: { id: dto.newCustomerId } }))) throw new BadRequestException('Không tìm thấy khách hàng mới.');
    return this.view(await this.prisma.saleTermination.update({ where: { id }, data: { reason: dto.reason, retention: dto.retention ?? '', swapUnitId: dto.swapUnitId ?? null, newCustomerId: dto.newCustomerId ?? null } }), true);
  }

  /** Their «Tính lại tự động»: what was received is read again from the receipts; a draft's refund and the pay-out date follow. */
  @Post(':id/recalc')
  @HttpCode(200)
  @Need('sale.deal')
  async recalc(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const t = await this.find(id);
    if (await isBan(this.prisma, t.projectCode)) throw new ConflictException('Đề nghị của Ban do Kế toán Ban lập bảng tính.');
    if (t.status === 'CANCELLED') throw new ConflictException('Đề nghị đã hủy.');
    const paid = t.bookingId
      ? big((await this.prisma.saleReceipt.aggregate({ where: { bookingId: t.bookingId }, _sum: { amount: true } }))._sum.amount)
      : big((await this.prisma.saleInstallment.aggregate({ where: { contractId: t.contractId! }, _sum: { paidAmount: true } }))._sum.paidAmount);
    const k = t.contractId ? await this.prisma.saleContract.findUnique({ where: { id: t.contractId }, select: { liquidatedOn: true } }) : null;
    const liquidated = day(t.signedOn ?? k?.liquidatedOn ?? null);
    const refund = paid - big(t.deduction) - big(t.penalty) + big(t.waived);
    await this.prisma.saleTermination.update({ where: { id }, data: {
      paid: paid.toString(), ...(t.status === 'DRAFT' && { refund: (refund > 0n ? refund : 0n).toString() }), ...(liquidated && { refundPlanOn: new Date(addDays(liquidated, t.waitDays)) }),
    } });
    return this.get(id, req);
  }

  @Delete(':id')
  @Need('sale.deal', 'sale.ban')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.draft(id);
    await this.prisma.saleTermination.update({ where: { id }, data: { status: 'CANCELLED' } });
    return { ok: true };
  }

  /** Step 3, Pháp chế: the clause relied on and how it is dealt with. */
  @Post(':id/legal')
  @Need('sale.launch')
  async legal(@Param('id', ParseUUIDPipe) id: string, @Body(body(LegalDto)) dto: LegalDto, @Req() req: AuthedRequest) {
    await this.draft(id);
    return this.view(await this.prisma.saleTermination.update({ where: { id }, data: { legalOpinion: dto.opinion, legalById: req.auth.sub, legalAt: new Date() } }), true);
  }

  /** Step 3, Kế toán Ban: what was received, the penalty, what is waived and what goes back. */
  @Post(':id/sheet')
  @Need('sale.confirm')
  async sheet(@Param('id', ParseUUIDPipe) id: string, @Body(body(SheetDto)) dto: SheetDto, @Req() req: AuthedRequest) {
    const t = await this.draft(id);
    if (dto.waived > dto.penalty) throw new BadRequestException('Số miễn giảm không vượt khoản phạt.');
    const deduction = dto.deduction ?? 0;
    if (deduction && !dto.deductionNote) throw new BadRequestException('Ghi diễn giải khoản khấu trừ.');
    if (BigInt(dto.refund) + BigInt(dto.penalty - dto.waived) + BigInt(deduction) > big(t.paid)) throw new BadRequestException(`Hoàn lại cộng phạt và khấu trừ không vượt số đã thu ${money(big(t.paid))}.`);
    return this.view(await this.prisma.saleTermination.update({
      where: { id },
      data: { penalty: dto.penalty, waived: dto.waived, refund: dto.refund, deduction, deductionNote: dto.deductionNote ?? '', refundPlanOn: dto.refundPlanOn ? new Date(dto.refundPlanOn) : null, sheetById: req.auth.sub, sheetAt: new Date() },
    }), true);
  }

  /** Step 4: the Giám đốc Ban submits once both opinions are in; a Khối request goes straight to the head of sales. */
  @Post(':id/submit')
  @Need('sale.ban', 'sale.deal')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const t = await this.draft(id);
    if (!(await isBan(this.prisma, t.projectCode))) return this.submitKhoi(t, req);
    if (!can(req.auth, 'sale.ban')) throw new ForbiddenException('Giám đốc Ban trình đề nghị.');
    if (!t.legalAt) throw new ConflictException('Chưa có ý kiến của Pháp chế.');
    if (!t.sheetAt) throw new ConflictException('Kế toán Ban chưa lập bảng tính phạt và hoàn tiền.');
    if (t.contractId && (await this.prisma.saleContract.findUniqueOrThrow({ where: { id: t.contractId } })).status !== 'SIGNED') throw new ConflictException('Hợp đồng không còn ở trạng thái đã ký.');
    const unit = await this.prisma.saleUnit.findUniqueOrThrow({ where: { id: t.unitId }, select: { code: true } });
    const waived = big(t.waived) > 0n ? ` · miễn giảm phạt ${money(big(t.waived))}` : '';
    const request = await this.approvals.submit({
      ruleCode: t.kind === 'DEPOSIT' ? BAN_RULE.cancel : BAN_RULE.liquidation, docRef: `SALE_TERMINATION/${t.code}`,
      title: `${KIND_LABEL[t.kind]} ${t.code} · căn ${unit.code} · hoàn ${money(big(t.refund))}${waived}`.slice(0, 300), link: this.link(id),
      amount: Number(t.refund), projectCode: t.projectCode, createdById: req.auth.sub, payload: { terminationId: id },
    });
    await this.prisma.$transaction([
      this.prisma.saleTermination.update({ where: { id }, data: { status: 'IN_APPROVAL', approvalRequestId: request.id } }),
      ...(t.contractId ? [this.prisma.saleContract.update({ where: { id: t.contractId }, data: { status: 'LIQUIDATING', approvalRequestId: request.id, liquidation: { reason: t.reason, refund: t.refund.toString(), offTerms: false } } })] : []),
    ]);
    return this.get(id, req);
  }

  private async submitKhoi(t: SaleTermination, req: AuthedRequest) {
    if (!can(req.auth, 'sale.deal')) throw new ForbiddenException('Bạn không có quyền trình đề nghị.');
    if (t.contractId && (await this.prisma.saleContract.findUniqueOrThrow({ where: { id: t.contractId } })).status !== 'SIGNED') throw new ConflictException('Hợp đồng không còn ở trạng thái đã ký.');
    const unit = await this.prisma.saleUnit.findUniqueOrThrow({ where: { id: t.unitId }, select: { code: true } });
    const request = await this.approvals.submit({
      ruleCode: KHOI_TERMINATION_RULE, docRef: `SALE_TERMINATION/${t.code}`, title: `${this.kindOf(t)} ${t.code} · căn ${unit.code} · hoàn ${money(big(t.refund))}`.slice(0, 300), link: this.link(t.id),
      amount: Number(t.refund), projectCode: t.projectCode, createdById: req.auth.sub, payload: { terminationId: t.id },
    });
    await this.prisma.$transaction([
      this.prisma.saleTermination.update({ where: { id: t.id }, data: { status: 'IN_APPROVAL', approvalRequestId: request.id } }),
      ...(t.contractId ? [this.prisma.saleContract.update({ where: { id: t.contractId }, data: { status: 'LIQUIDATING', approvalRequestId: request.id, liquidation: { reason: t.reason, refund: t.refund.toString(), offTerms: false } } })] : []),
    ]);
    return this.get(t.id, req);
  }

  @Post(':id/withdraw')
  @Need('sale.ban', 'sale.deal')
  async withdraw(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const t = await this.find(id);
    if (!can(req.auth, (await isBan(this.prisma, t.projectCode)) ? 'sale.ban' : 'sale.deal')) throw new ForbiddenException('Bạn không có quyền rút đề nghị.');
    if (t.status !== 'IN_APPROVAL' || !t.approvalRequestId) throw new ConflictException('Đề nghị không ở bước chờ duyệt.');
    await this.approvals.cancel(t.approvalRequestId, req.auth.sub);
    await this.back(t, 'DRAFT');
    return this.get(id, req);
  }

  /** Their «Bàn giao hồ sơ cho kế toán»: the approved file goes to Kế toán to pay out. */
  @Post(':id/to-accounting')
  @Need('sale.deal', 'sale.ban')
  async toAccounting(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const t = await this.find(id);
    if (t.status !== 'APPROVED') throw new ConflictException('Chỉ bàn giao hồ sơ đã được duyệt.');
    if (t.accountingAt) throw new ConflictException('Hồ sơ đã bàn giao cho kế toán.');
    await this.prisma.saleTermination.update({ where: { id }, data: { accountingAt: new Date(), accountingById: req.auth.sub } });
    const people = await holdersOf(this.prisma, 'HOME-BKD-04', 'HOME-FIN-02');
    await this.notifications.notify(people.filter((u) => u !== req.auth.sub), { title: `${KIND_LABEL[t.kind]} ${t.code}: hồ sơ chi trả đã chuyển kế toán`, body: `Hoàn ${money(big(t.refund))}`, link: this.link(id) });
    return this.get(id, req);
  }

  /** Steps 5–6: no refund before the liquidation record is signed. */
  @Post(':id/refund')
  @Need('sale.confirm', 'sale.receipts')
  async refund(@Param('id', ParseUUIDPipe) id: string, @Body(body(RefundDto)) dto: RefundDto, @Req() req: AuthedRequest) {
    const t = await this.find(id);
    if (t.status !== 'APPROVED') throw new ConflictException('Chỉ ghi hoàn tiền cho đề nghị đã được duyệt.');
    const today = vnDay(new Date());
    if (dto.signedOn > today || dto.refundOn > today) throw new BadRequestException('Ngày không được sau hôm nay.');
    if (dto.refundOn < dto.signedOn) throw new BadRequestException('Hoàn tiền sau ngày ký biên bản thanh lý.');
    if (big(t.refund) > 0n && !dto.refundRef) throw new BadRequestException('Ghi mã giao dịch chuyển khoản hoàn tiền.');
    await this.prisma.saleTermination.update({ where: { id }, data: { status: 'REFUNDED', signedOn: new Date(dto.signedOn), refundOn: new Date(dto.refundOn), refundRef: dto.refundRef ?? '', refundById: req.auth.sub } });
    return this.get(id, req);
  }

  /** A rejected request goes back as rejected; a cancelled one returns to the draft. The contract is signed again either way. */
  private async catchUp() {
    const waiting = await this.prisma.saleTermination.findMany({ where: { status: 'IN_APPROVAL' } });
    const gone = await lapsed(this.prisma, waiting.map((w) => w.approvalRequestId));
    for (const w of waiting) if (w.approvalRequestId && gone.has(w.approvalRequestId)) await this.back(w, gone.get(w.approvalRequestId) === 'REJECTED' ? 'REJECTED' : 'DRAFT');
  }

  private async back(t: SaleTermination, status: 'DRAFT' | 'REJECTED') {
    await this.prisma.$transaction([
      this.prisma.saleTermination.update({ where: { id: t.id }, data: { status, approvalRequestId: null } }),
      ...(t.contractId ? [this.prisma.saleContract.updateMany({ where: { id: t.contractId, status: 'LIQUIDATING' }, data: { status: 'SIGNED', approvalRequestId: null } })] : []),
    ]);
    if (status === 'REJECTED') await this.tell(t, 'không được duyệt');
  }

  private async tell(t: SaleTermination, what: string) {
    const people = [t.createdById, ...(await holdersOf(this.prisma, BAN_HEAD, 'HOME-BKD-04'))];
    await this.notifications.notify([...new Set(people)], { title: `${this.kindOf(t)} ${t.code} ${what}`, body: what === 'đã được duyệt' ? 'Sản phẩm đã trở lại bảng hàng để xem lại nhóm và giá.' : '', link: this.link(t.id) });
  }

  private link = (id: string) => `/huy-coc-thanh-ly?id=${id}`;

  private async find(id: string) {
    const t = await this.prisma.saleTermination.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Không tìm thấy đề nghị.');
    return t;
  }

  private async draft(id: string) {
    const t = await this.find(id);
    if (t.status !== 'DRAFT') throw new ConflictException('Chỉ sửa được đề nghị đang lập.');
    return t;
  }

  private kindOf = (t: SaleTermination) => REQUEST_LABEL[t.requestKind] ?? KIND_LABEL[t.kind] ?? t.kind;

  private async banProjects() {
    return new Set((await this.prisma.saleSetting.findMany({ where: { owner: 'BAN' }, select: { projectCode: true } })).map((x) => x.projectCode));
  }

  private view(t: SaleTermination, ban: boolean) {
    // Their «Trạng thái chi trả»: paid in full once the refund is recorded, nothing to pay when nothing goes back.
    const payStatus = t.status === 'REFUNDED' ? 'PAID' : big(t.refund) === 0n && (t.sheetAt !== null || !ban) ? 'NONE' : 'UNPAID';
    return {
      ...t, ban, statusLabel: (ban ? TERMINATION_LABEL : KHOI_LABEL)[t.status] ?? t.status, kindLabel: this.kindOf(t), payStatus, paidOut: t.status === 'REFUNDED' ? t.refund.toString() : '0', paid: t.paid.toString(), penalty: t.penalty.toString(), waived: t.waived.toString(), refund: t.refund.toString(),
      signedOn: day(t.signedOn), refundOn: day(t.refundOn), deduction: t.deduction.toString(), refundPlanOn: day(t.refundPlanOn),
    };
  }
}
