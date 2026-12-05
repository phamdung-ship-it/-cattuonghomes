import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { can, holdsAny } from '@home/auth';
import { body, searchText, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import type { AuthedRequest } from '../auth/auth.guard';
import { pageArgs, paged, type ListQuery } from '../common/list';
import type { Prisma, PrismaClient, SaleBookingStatus } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { addDays } from '../schedule/plan';
import { agentOf, big, maskId, nextCode, opened, OTHER_STAFF, ownOnly, phoneKey, seesPii, unmasked } from './common';
import { afterVat, dealPrice, money, render, vnDate, withVat, type PolicyLike } from './deal';
import { templates } from './contracts.controller';
import { activeList, banSaleBlock, settingOf } from './products.controller';
import { addWorkHours, BAN_RULE, bandOf, costsOf, workCalendar } from './ban';
import { assertBanOpen } from './ban-data';
import { bulkPrice } from './ban-stock.controller';
import { noticeOfUnit } from './notices.controller';
import { unitPlace } from './place';
import { servesSeller } from './pricing.controller';

export const DISCOUNT_RULE = 'SALE_DISCOUNT';
const LIVE: SaleBookingStatus[] = ['PENDING_APPROVAL', 'HELD', 'DEPOSITED'];
export const BOOKING_LABEL: Record<SaleBookingStatus, string> = { PENDING_APPROVAL: 'Chờ duyệt chiết khấu', HELD: 'Đang giữ chỗ', DEPOSITED: 'Đã cọc', CONVERTED: 'Đã chuyển hợp đồng', EXPIRED: 'Quá hạn giữ chỗ', CANCELLED: 'Đã hủy' };

/** Their «Nguồn bán»: who brought the buyer to the investor. */
export const SELLER_SOURCE = { DIRECT: 'Trực tiếp', REFERRAL: 'Khách hàng cũ giới thiệu', CTV: 'Cộng tác viên', STAFF: 'Cán bộ nhân viên', AGENCY: 'Đơn vị sàn phân phối' } as const;
type SellerSource = keyof typeof SELLER_SOURCE;
const SOURCE_KEYS = Object.keys(SELLER_SOURCE) as SellerSource[];

/** The sign-up fields of their form that do not move the price; set when booking and corrected later. */
class RegisterDto {
  @IsOptional() @IsUUID() noticeId?: string | null;
  @IsOptional() @IsIn(SOURCE_KEYS) sellerSource?: SellerSource;
  @IsOptional() @IsUUID() agentId?: string | null;
  @IsOptional() @IsUUID() referrerId?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) referrerStaff?: string;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000_000) finishValue?: number;
  @IsOptional() @IsDateString({ strict: true }) docsDueOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) papersReturnedOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
}

/** Their buyer block on the sign-up form: «Mã khách hàng» plus the details, matched or filed as a new customer on save. */
class BuyerDto {
  @IsOptional() @Transform(trim) @IsString() @Length(0, 30) code?: string;
  @Transform(trim) @IsString() @Length(2, 200) name!: string;
  @Transform(trim) @IsString() @Length(9, 20, { message: 'Số điện thoại không hợp lệ.' }) phone!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) idNo?: string;
  @IsOptional() @IsDateString({ strict: true }) idIssuedOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) idIssuedBy?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) address?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) taxCode?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 40) bankAccount?: string;
}

class BookDto extends RegisterDto {
  @IsUUID() unitId!: string;
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @ValidateNested() @Type(() => BuyerDto) buyer?: BuyerDto;
  @IsOptional() @IsUUID() leadId?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsUUID('all', { each: true }) policyIds?: string[];
  @IsUUID() planId!: string;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000_000) extraDiscount?: number;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) extraReason?: string;
}

class DepositDto {
  @IsInt() @Min(1) @Max(100_000_000_000) amount!: number;
  @IsDateString({ strict: true }) on!: string;
  @IsIn(['BANK', 'CASH']) method!: 'BANK' | 'CASH';
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) account?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) bankRef?: string;
}

class CancelDto {
  @Transform(trim) @IsString() @Length(3, 500) reason!: string;
}

class ExtendDto {
  @Transform(trim) @IsString() @Length(3, 500) reason!: string;
  /** Khối projects: the new hold end, set by the head of sales; Ban projects ask the Giám đốc Ban instead. */
  @IsOptional() @IsDateString() to?: string;
}

class SignExtendDto {
  @IsDateString({ strict: true }) to!: string;
  @Transform(trim) @IsString() @Length(3, 500) reason!: string;
}

/** Their «Gia hạn giữ chỗ» is the managers' (truong_phong, lanh_dao). */
const headOfSales = (req: AuthedRequest) => req.auth.admin || holdsAny(req.auth, 'HOME-SAL-01', 'HOME-BOD-01');

const n = (v: { toString(): string } | null | undefined) => (v === null || v === undefined ? null : Number(v));

/** Holds past their time turn «Quá hạn giữ chỗ»; run before any read of the board or the bookings, and hourly. */
export async function expireHolds(db: PrismaClient, now = new Date()) {
  const due = await db.saleBooking.findMany({ where: { status: { in: ['HELD', 'PENDING_APPROVAL'] }, expiresAt: { lt: now } }, select: { id: true, unitId: true, unit: { select: { projectCode: true } } } });
  if (!due.length) return 0;
  const ban = new Set((await db.saleSetting.findMany({ where: { owner: 'BAN', projectCode: { in: due.map((b) => b.unit.projectCode) } }, select: { projectCode: true } })).map((s) => s.projectCode));
  for (const b of due) {
    await db.$transaction([
      db.saleBooking.update({ where: { id: b.id }, data: { status: 'EXPIRED' } }),
      // BR-KD-32: a Khối unit stays held until the head of sales releases it; Ban projects still free it on expiry.
      ...(ban.has(b.unit.projectCode) ? [db.saleUnit.updateMany({ where: { id: b.unitId, status: 'RESERVED' }, data: { status: 'AVAILABLE' } })] : []),
    ]);
  }
  return due.length;
}

/**
 * SL-04 / QT-KD-02 steps 1–2: a hold locks the unit for the project's hold time; an extra discount outside the policy
 * goes to SALE_DISCOUNT (≤ 3 % BOD-01, ≤ 7 % the group CEO, above that the board) and the hold waits on it; the deposit
 * fixes the deal until the contract is drawn up. An agent books only for its own customers and sees only its own bookings.
 */
@Controller('sale/bookings')
export class SaleBookingsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {
    const discounted = async (r: { id: string }) => {
      const b = await this.prisma.saleBooking.findFirst({ where: { approvalRequestId: r.id, status: 'PENDING_APPROVAL' }, include: { unit: true } });
      if (!b) return;
      const s = await settingOf(this.prisma, b.unit.projectCode);
      // The hold time runs again from the approval: the customer could not deposit while the discount was undecided.
      await this.prisma.saleBooking.update({ where: { id: b.id }, data: { status: 'HELD', discountApprovedAt: new Date(), expiresAt: new Date(Date.now() + s.holdHours * 3_600_000) } });
      await this.notifications.notify([b.salesUserId], { title: `Chiết khấu bổ sung ${b.code} đã được duyệt`, body: `Căn ${b.unit.code}: thu cọc trong ${s.holdHours} giờ.`, link: `/booking?id=${b.id}` });
    };
    approvals.onApproved(DISCOUNT_RULE, discounted);
    approvals.onApproved(BAN_RULE.discount, discounted);
    approvals.onApproved(BAN_RULE.discountOver, discounted);
    approvals.onApproved(BAN_RULE.holdExtend, async (r) => {
      const b = await this.prisma.saleBooking.findFirst({ where: { extendRequestId: r.id }, include: { unit: true } });
      if (!b) return;
      if (b.status !== 'HELD') throw new ConflictException('Giữ chỗ đã kết thúc, không còn gia hạn được.');
      const s = await settingOf(this.prisma, b.unit.projectCode);
      await this.prisma.saleBooking.update({ where: { id: b.id }, data: { extended: true, extendRequestId: null, expiresAt: new Date(b.expiresAt.getTime() + s.holdHours * 3_600_000) } });
      await this.notifications.notify([b.salesUserId], { title: `Đã gia hạn giữ chỗ ${b.code}`, body: `Căn ${b.unit.code}: thêm ${s.holdHours} giờ.`, link: `/booking?id=${b.id}` });
    });
    approvals.onApproved(BAN_RULE.signExtend, async (r) => {
      const b = await this.prisma.saleBooking.findFirst({ where: { signRequestId: r.id } });
      if (!b) return;
      const to = (r as { payload?: { to?: string } }).payload?.to;
      if (!to) return;
      await this.prisma.saleBooking.update({ where: { id: b.id }, data: { signExtended: true, signRequestId: null, signBy: new Date(to) } });
      await this.notifications.notify([b.salesUserId], { title: `Đã gia hạn ký hợp đồng ${b.code}`, body: `Hạn ký mới ${vnDate(to)}.`, link: `/booking?id=${b.id}` });
    });
  }

  @Get()
  @Need('sale.view', 'sale.agent')
  async list(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    await this.catchUp();
    const agent = await agentOf(this.prisma, req.auth.sub);
    const own = ownOnly(req);
    const statuses = q.status?.split(',').filter((s): s is SaleBookingStatus => s in BOOKING_LABEL);
    const place = unitPlace(q);
    const where: Prisma.SaleBookingWhereInput = {
      ...(agent && { agentId: agent }), ...(statuses?.length && { status: { in: statuses } }), ...(place && { unit: place }),
      ...((q.mine === '1' || own) && { salesUserId: req.auth.sub }),
      ...(q.q?.trim() && { OR: [{ code: { contains: q.q.trim(), mode: 'insensitive' } }, { unit: { code: { contains: q.q.trim(), mode: 'insensitive' } } }, { customer: { name: { contains: q.q.trim(), mode: 'insensitive' } } }, { customer: { phone: { contains: q.q.trim() } } }, { customer: { code: { contains: q.q.trim(), mode: 'insensitive' } } }] }),
    };
    const page = await paged(
      this.prisma.saleBooking.findMany({ where, include: { unit: { select: { code: true, projectCode: true, block: true } }, customer: { select: { id: true, code: true, name: true, phone: true, idNo: true, idIssuedOn: true, idIssuedBy: true, address: true } }, agent: { select: { name: true } } }, ...pageArgs(q, ['createdAt', 'expiresAt', 'netPrice', 'code'], 'createdAt:desc') }),
      this.prisma.saleBooking.count({ where }),
    );
    // The cards count what the table can show: the same seller and project, every status.
    const counts = await this.prisma.saleBooking.groupBy({ by: ['status'], where: { ...(agent && { agentId: agent }), ...(own && { salesUserId: own }), ...(place && { unit: place }) }, _count: true, _sum: { netPrice: true } });
    // The «Tổng» row: every row the filters keep, not only this page; the price with VAT is worked out per row.
    const every = await this.prisma.saleBooking.findMany({ where, select: { netPrice: true, vatRate: true, total: true, maintFee: true, finishValue: true } });
    const unitValue = every.reduce((t, b) => t + (b.total === null ? withVat(big(b.netPrice as never), Number(b.vatRate)) : big(b.total)) + big(b.maintFee), 0n);
    const finish = every.reduce((t, b) => t + big(b.finishValue as never), 0n);
    const users = await this.prisma.user.findMany({ where: { id: { in: page.items.map((b) => b.salesUserId) } }, select: { id: true, fullName: true } });
    const ban = new Set((await this.prisma.saleSetting.findMany({ where: { owner: 'BAN', projectCode: { in: page.items.map((b) => b.unit.projectCode) } }, select: { projectCode: true } })).map((x) => x.projectCode));
    const pii = seesPii(req);
    const [notices, referrers] = await Promise.all([
      this.prisma.saleNotice.findMany({ where: { id: { in: page.items.flatMap((b) => (b.noticeId ? [b.noticeId] : [])) } }, select: { id: true, code: true, title: true } }),
      this.prisma.saleCustomer.findMany({ where: { id: { in: page.items.flatMap((b) => (b.referrerId ? [b.referrerId] : [])) } }, select: { id: true, name: true } }),
    ]);
    const blockList = q.project ? (await this.prisma.saleUnit.findMany({ where: { projectCode: q.project, bookings: { some: {} } }, distinct: ['block'], select: { block: true }, orderBy: { block: 'asc' } })).map((u) => u.block).filter(Boolean) : [];
    return {
      ...page,
      items: page.items.map((b) => ({ ...this.view(b), unit: b.unit, customer: { ...b.customer, idNo: pii ? b.customer.idNo : maskId(b.customer.idNo) }, agent: b.agent?.name ?? null, salesUser: users.find((u) => u.id === b.salesUserId)?.fullName ?? '', ban: ban.has(b.unit.projectCode),
        notice: notices.find((x) => x.id === b.noticeId) ?? null, referrer: referrers.find((x) => x.id === b.referrerId)?.name ?? null })),
      counts: Object.fromEntries(counts.map((c) => [c.status, { count: c._count, value: (c._sum.netPrice ?? 0).toString() }])),
      canDeal: can(req.auth, 'sale.deal', 'sale.agent'), canDeposit: can(req.auth, 'sale.deal', 'sale.receipts'), canConfirm: can(req.auth, 'sale.confirm'), canExtend: headOfSales(req), blocks: blockList,
      totals: { unitValue: unitValue.toString(), finish: finish.toString(), total: (unitValue + finish).toString() },
    };
  }

  @Get(':id')
  @Need('sale.view', 'sale.agent')
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.catchUp();
    const b = await this.visible(id, req);
    const policies = await this.prisma.salePolicy.findMany({ where: { id: { in: [...b.policyIds, ...(b.planId ? [b.planId] : [])] } } });
    const receipts = await this.prisma.saleReceipt.findMany({ where: { bookingId: id }, orderBy: { paidOn: 'asc' } });
    const s = await settingOf(this.prisma, b.unit.projectCode);
    return {
      ...this.view(b), unit: b.unit, customer: b.customer, agent: b.agent?.name ?? null, contractId: b.contract?.id ?? null, ban: s.owner === 'BAN',
      notice: b.noticeId ? await this.prisma.saleNotice.findUnique({ where: { id: b.noticeId }, select: { id: true, code: true, title: true } }) : null,
      referrer: b.referrerId ? (await this.prisma.saleCustomer.findUnique({ where: { id: b.referrerId }, select: { name: true } }))?.name ?? null : null,
      contractSigned: !!b.contract && ['SIGNED', 'LIQUIDATING', 'LIQUIDATED'].includes(b.contract.status),
      policies: policies.map((p) => ({ id: p.id, kind: p.kind, name: p.name, percent: n(p.percent), amount: n(p.amount), gift: p.gift, plan: p.plan })),
      receipts: receipts.map((r) => ({ id: r.id, code: r.code, kind: r.kind, amount: r.amount.toString(), paidOn: day(r.paidOn), method: r.method, bankRef: r.bankRef })),
    };
  }

  /** What the deal would cost before it is booked, for the form. */
  @Post('quote')
  @Need('sale.deal', 'sale.agent')
  async quote(@Body(body(BookDto)) dto: BookDto, @Req() req: AuthedRequest) {
    const p = await this.price(dto);
    const route = await this.route(p);
    return {
      basePrice: p.base.toString(), policyDiscount: p.policy.toString(), extraDiscount: p.extra.toString(), extraPercent: p.extraPercent, netPrice: p.net.toString(), vatRate: p.vatRate, total: p.total.toString(),
      maintFee: p.maintFee.toString(), unitValue: (p.total + p.maintFee).toString(), finishValue: p.finishValue?.toString() ?? null, deposit: p.deposit.toString(), needsApproval: p.extra > 0n,
      approver: route?.approver ?? null, belowFloor: route?.belowFloor ?? false, ...(can(req.auth, 'sale.cost', 'sale.cost.view') && { belowCost: route?.belowCost ?? false }),
    };
  }

  @Post()
  @Need('sale.deal', 'sale.agent')
  async create(@Body(body(BookDto)) dto: BookDto, @Req() req: AuthedRequest) {
    const agent = await agentOf(this.prisma, req.auth.sub);
    const agentOnly = !!agent && !can(req.auth, 'sale.deal');
    const found = await this.findBuyer(dto);
    if (agentOnly && found && found.agentId !== agent) throw new ForbiddenException('Đại lý chỉ giữ chỗ cho khách do mình đăng ký.');
    if (dto.leadId && !(await this.prisma.saleLead.findUnique({ where: { id: dto.leadId } }))) throw new BadRequestException('Không tìm thấy khách hàng tiềm năng.');
    await expireHolds(this.prisma);
    const p = await this.price(dto);
    const register = await this.register(dto, p.unit.projectCode);
    const ban = (await settingOf(this.prisma, p.unit.projectCode)).owner === 'BAN';
    if (!ban) {
      // BR-KD-30 / AC-KD-09: a Khối booking only on a unit of the sale notice in force, and it files under that notice.
      const live = await noticeOfUnit(this.prisma, p.unit.projectCode, p.unit.id);
      if (!live) throw new ConflictException(`Căn ${p.unit.code} chưa thuộc thông báo mở bán đang áp dụng (đã phát hành, còn hạn nhận hồ sơ): chưa lập được phiếu đăng ký mua.`);
      register.noticeId = live.id;
    }
    // BR-KD-34: a sàn / CTV sale names its partner, taken from the customer's card when the form leaves it out.
    if (!ban && !agent && (register.sellerSource === 'CTV' || register.sellerSource === 'AGENCY') && !register.agentId) {
      register.agentId = found?.agentId ?? null;
      if (!register.agentId) throw new BadRequestException('Nguồn bán đại lý / CTV cần chọn đối tác.');
    }
    const seller = agent ? (register.sellerSource === 'CTV' ? 'CTV' : 'AGENCY') : register.sellerSource;
    // BR-KD-23: the policy in force names the sellers it serves.
    if (!servesSeller(p.list, seller, agent ?? register.agentId)) throw new ConflictException(`Chính sách ${p.list.code} không áp dụng cho nguồn bán «${SELLER_SOURCE[seller as SellerSource]}»${p.list.sellerIds.length ? ' hoặc đối tác này' : ''}.`);
    if (agent && !can(req.auth, 'sale.deal')) {
      const open = await opened(this.prisma, req.auth.sub);
      if ((open?.projects.length && !open.projects.includes(p.unit.projectCode)) || (open?.groups.length && !open.groups.includes(p.unit.group ?? ''))) throw new ForbiddenException('Căn này chưa mở cho đại lý.');
    }
    if (p.extra > 0n && !dto.extraReason) throw new BadRequestException('Ghi lý do chiết khấu bổ sung.');
    dto.customerId = await this.fileBuyer(dto, found, register, agentOnly ? agent : null, req.auth.sub);
    const s = await settingOf(this.prisma, p.unit.projectCode);
    const route = await this.route(p);
    // QT-02 (a): a price approved for this customer buying several units replaces the band and the hold limit for those units.
    const customerId = dto.customerId;
    const bulk = route ? await bulkPrice(this.prisma, customerId, dto.unitId) : null;
    const preApproved = bulk !== null && p.net >= bulk;
    if (route) {
      const why = await banSaleBlock(this.prisma, p.unit);
      if (why) throw new ConflictException(why);
      const live = await this.prisma.saleBooking.count({ where: { customerId, status: { in: ['PENDING_APPROVAL', 'HELD'] } } });
      if (bulk === null && live >= s.maxHolds) throw new ConflictException(`Mỗi khách giữ tối đa ${s.maxHolds} sản phẩm cùng lúc.`);
    }
    const code = await nextCode(this.prisma.saleBooking, 'GC');
    const booking = await this.prisma.$transaction(async (tx) => {
      // The status guard on the update is the lock: two people tapping the same unit, only one gets it.
      const taken = await tx.saleUnit.updateMany({ where: { id: dto.unitId, status: 'AVAILABLE' }, data: { status: 'RESERVED' } });
      if (!taken.count) throw new ConflictException(`Căn ${p.unit.code} vừa có người giữ chỗ hoặc không còn mở bán.`);
      return tx.saleBooking.create({
        data: {
          code, unitId: dto.unitId, customerId, leadId: dto.leadId ?? null, salesUserId: req.auth.sub, priceListId: p.list.id, ...register,
          // An agent's own booking is always its own; staff name the sàn / CTV that brought the buyer.
          ...(agent && { agentId: agent, sellerSource: register.sellerSource === 'CTV' ? 'CTV' : 'AGENCY' }),
          policyIds: p.policies.map((x) => x.id), planId: dto.planId, basePrice: p.base.toString(), policyDiscount: p.policy.toString(), extraDiscount: p.extra.toString(), extraReason: dto.extraReason ?? '',
          netPrice: p.net.toString(), vatRate: p.vatRate, total: p.listTotal?.toString() ?? null, maintFee: p.maintFee.toString(), ...(p.finishValue !== null && { finishValue: p.finishValue.toString() }), holdAmount: s.holdAmount, depositAmount: p.deposit.toString(), expiresAt: new Date(Date.now() + s.holdHours * 3_600_000),
          status: p.extra > 0n && !preApproved ? 'PENDING_APPROVAL' : 'HELD', note: dto.note ?? '', ...(preApproved && p.extra > 0n && { discountApprovedAt: new Date() }),
        },
      });
    });
    if (p.extra > 0n && !preApproved) {
      const flags = [route?.belowFloor && 'dưới giá sàn', route?.belowCost && 'dưới giá vốn'].filter(Boolean).join(', ');
      const request = await this.approvals.submit({
        ruleCode: route?.rule ?? DISCOUNT_RULE, docRef: `SALE_DISCOUNT/${code}`, title: `${code} · căn ${p.unit.code} · chiết khấu bổ sung ${money(p.extra)} (${p.extraPercent} %)${flags ? ` · ${flags}` : ''}`.slice(0, 300), link: `/booking?id=${booking.id}`,
        amount: Number(p.extra), percent: p.extraPercent, projectCode: p.unit.projectCode, createdById: req.auth.sub,
        payload: { bookingId: booking.id, ...(route?.dueAt && { dueAt: route.dueAt.toISOString() }) },
      });
      await this.prisma.saleBooking.update({ where: { id: booking.id }, data: { approvalRequestId: request.id } });
    }
    if (dto.leadId) await this.prisma.saleLead.updateMany({ where: { id: dto.leadId, status: { in: ['NEW', 'ASSIGNED', 'CONTACTED'] } }, data: { status: 'QUALIFIED', customerId } });
    return this.prisma.saleBooking.findUniqueOrThrow({ where: { id: booking.id } }).then((b) => this.view(b));
  }

  /** QT-KD-02 step 2: the deposit lands in the project account; the unit is no longer released by the clock. */
  @Post(':id/deposit')
  @Need('sale.deal', 'sale.receipts', 'sale.confirm')
  async deposit(@Param('id', ParseUUIDPipe) id: string, @Body(body(DepositDto)) dto: DepositDto, @Req() req: AuthedRequest) {
    await this.catchUp();
    const b = await this.visible(id, req);
    const s = await settingOf(this.prisma, b.unit.projectCode);
    const ban = s.owner === 'BAN';
    // QT-04 step 5 and Quy chế Ban Điều 8: Kế toán Ban confirms the transfer; the Ban never takes cash.
    if (ban && !can(req.auth, 'sale.confirm')) throw new ForbiddenException('Tiền cọc dự án của Ban do Kế toán Ban xác nhận.');
    if (!ban && !can(req.auth, 'sale.deal', 'sale.receipts')) throw new ForbiddenException('Bạn không có quyền ghi nhận cọc.');
    if (ban && dto.method !== 'BANK') throw new BadRequestException('Dự án của Ban chỉ nhận cọc chuyển khoản vào tài khoản công ty.');
    if (b.status !== 'HELD') throw new ConflictException(b.status === 'PENDING_APPROVAL' ? 'Chiết khấu bổ sung chưa được duyệt.' : 'Giữ chỗ đã chuyển sang bước khác.');
    if (ban && big(b.extraDiscount) > 0n && b.discountApprovedAt && Date.now() > b.discountApprovedAt.getTime() + s.discountValidDays * 86_400_000) {
      throw new ConflictException(`Chiết khấu đã duyệt chỉ có giá trị ${s.discountValidDays} ngày; hủy giữ chỗ và đề nghị lại.`);
    }
    if (BigInt(dto.amount) < big(b.depositAmount)) throw new BadRequestException(`Tiền cọc tối thiểu theo bảng giá là ${money(big(b.depositAmount))}.`);
    if (dto.on > vnDay(new Date())) throw new BadRequestException('Ngày nhận cọc không được sau hôm nay.');
    await assertBanOpen(this.prisma, b.unit.projectCode, dto.on, req.auth.sub);
    const code = await nextCode(this.prisma.saleReceipt, 'PT');
    await this.prisma.$transaction([
      this.prisma.saleBooking.update({ where: { id }, data: { status: 'DEPOSITED', depositAmount: dto.amount, depositOn: new Date(dto.on), ...(ban && { signBy: new Date(addDays(dto.on, s.signDays)) }) } }),
      this.prisma.saleUnit.update({ where: { id: b.unitId }, data: { status: 'DEPOSITED' } }),
      this.prisma.saleReceipt.create({ data: { code, bookingId: id, kind: 'DEPOSIT', amount: dto.amount, paidOn: new Date(dto.on), method: dto.method, account: dto.account || s.account, bankRef: dto.bankRef ?? '', createdById: req.auth.sub } }),
      ...(b.leadId ? [this.prisma.saleLead.update({ where: { id: b.leadId }, data: { status: 'CONVERTED', customerId: b.customerId } })] : []),
    ]);
    return this.get(id, req);
  }

  /** «Giải phóng / Hủy đăng ký», before the contract only; a cancelled deposit counts in the cancellation rate of BC-M-02. */
  @Post(':id/cancel')
  @Need('sale.deal', 'sale.agent', 'sale.view')
  async cancel(@Param('id', ParseUUIDPipe) id: string, @Body(body(CancelDto)) dto: CancelDto, @Req() req: AuthedRequest) {
    const b = await this.visible(id, req);
    const ban = (await settingOf(this.prisma, b.unit.projectCode)).owner === 'BAN';
    if (!ban && !headOfSales(req)) throw new ForbiddenException('Trưởng phòng Kinh doanh hoặc Giám đốc Khối giải phóng, hủy phiếu đăng ký.');
    if (ban && !can(req.auth, 'sale.deal', 'sale.agent')) throw new ForbiddenException('Bạn không có quyền hủy giữ chỗ.');
    // AC-KD-12: a hold already on a contract is undone on «Hủy giao dịch – đổi căn», never by cancelling the hold.
    if (b.status === 'CONVERTED') {
      const k = await this.prisma.saleContract.findUnique({ where: { bookingId: id }, select: { code: true, contractNo: true, status: true } });
      const no = k ? k.contractNo ?? k.code : '';
      throw new ConflictException(k?.status === 'SIGNED' || k?.status === 'LIQUIDATING' ? `Phiếu đã ký hợp đồng ${no} — hủy qua Hủy giao dịch – đổi căn.` : `Phiếu đã chuyển hợp đồng ${no} — hủy hợp đồng dự thảo hoặc lập đề nghị ở Hủy giao dịch – đổi căn.`);
    }
    if (!LIVE.includes(b.status) && !(b.status === 'EXPIRED' && !ban)) throw new ConflictException('Giữ chỗ đã kết thúc.');
    if (ban && b.status === 'DEPOSITED' && !can(req.auth, 'sale.deal')) throw new ForbiddenException('Hủy cọc do phòng Kinh doanh thực hiện.');
    if (ban && b.status === 'DEPOSITED') throw new ConflictException('Hủy cọc dự án của Ban cần lập đề nghị hủy cọc để Tổng giám đốc duyệt.');
    if (b.extendRequestId) await this.approvals.cancel(b.extendRequestId, req.auth.sub).catch(() => undefined);
    if (b.approvalRequestId && b.status === 'PENDING_APPROVAL') await this.approvals.cancel(b.approvalRequestId, req.auth.sub).catch(() => undefined);
    await this.prisma.$transaction([
      this.prisma.saleBooking.update({ where: { id }, data: { status: 'CANCELLED', cancelReason: dto.reason, cancelledAt: new Date() } }),
      this.prisma.saleUnit.updateMany({ where: { id: b.unitId, status: { in: ['RESERVED', 'DEPOSITED'] }, bookings: { none: { id: { not: id }, status: { in: LIVE } } } }, data: { status: 'AVAILABLE' } }),
    ]);
    return { ok: true };
  }

  /** QT-04 step 3, Ban projects: one extension of the hold, approved by the Giám đốc Ban before it runs out. */
  @Post(':id/extend')
  @Need('sale.deal', 'sale.view')
  async extend(@Param('id', ParseUUIDPipe) id: string, @Body(body(ExtendDto)) dto: ExtendDto, @Req() req: AuthedRequest) {
    await this.catchUp();
    const b = await this.visible(id, req);
    if ((await settingOf(this.prisma, b.unit.projectCode)).owner !== 'BAN') return this.extendKhoi(b, dto, req);
    if (!can(req.auth, 'sale.deal')) throw new ForbiddenException('Nhân viên Ban xin gia hạn giữ chỗ.');
    if (b.status !== 'HELD') throw new ConflictException('Chỉ gia hạn khi đang giữ chỗ.');
    if (b.extended || b.extendRequestId) throw new ConflictException('Giữ chỗ chỉ được gia hạn một lần.');
    const request = await this.approvals.submit({
      ruleCode: BAN_RULE.holdExtend, docRef: `SALE_HOLD_EXTEND/${b.code}`, title: `Gia hạn giữ chỗ ${b.code} · căn ${b.unit.code} · ${dto.reason}`.slice(0, 300), link: `/booking?id=${id}`,
      amount: 0, projectCode: b.unit.projectCode, createdById: req.auth.sub, payload: { bookingId: id },
    });
    await this.prisma.saleBooking.update({ where: { id }, data: { extendRequestId: request.id } });
    return this.get(id, req);
  }

  /** GD-01 «Gia hạn giữ chỗ», Khối projects: the head of sales moves the hold end, also on a hold that just lapsed while the unit is still free. */
  private async extendKhoi(b: Awaited<ReturnType<SaleBookingsController['visible']>>, dto: ExtendDto, req: AuthedRequest) {
    if (!headOfSales(req)) throw new ForbiddenException('Trưởng phòng Kinh doanh hoặc Giám đốc Khối gia hạn giữ chỗ.');
    if (!dto.to) throw new BadRequestException('Chọn hạn giữ chỗ mới.');
    const to = new Date(dto.to);
    if (Number.isNaN(to.getTime()) || to.getTime() <= Date.now()) throw new BadRequestException('Hạn giữ chỗ mới phải sau thời điểm hiện tại.');
    if (b.status !== 'HELD' && b.status !== 'EXPIRED') throw new ConflictException('Chỉ gia hạn phiếu đang giữ chỗ hoặc quá hạn giữ chỗ.');
    const note = `${b.note ? `${b.note}\n` : ''}Gia hạn giữ chỗ đến ${to.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}: ${dto.reason}`.slice(0, 2000);
    await this.prisma.$transaction(async (tx) => {
      if (b.status === 'EXPIRED') {
        // A hold that lapsed before BR-KD-32 freed its unit; it comes back only if nobody took the unit since.
        const taken = await tx.saleUnit.updateMany({ where: { id: b.unitId, status: { in: ['AVAILABLE', 'RESERVED'] }, bookings: { none: { id: { not: b.id }, status: { in: LIVE } } } }, data: { status: 'RESERVED' } });
        if (taken.count !== 1) throw new ConflictException('Căn đã được giữ chỗ hoặc bán cho khách khác.');
      }
      await tx.saleBooking.update({ where: { id: b.id }, data: { status: 'HELD', expiresAt: to, note } });
    });
    return this.get(b.id, req);
  }

  /** QT-04 (c), Ban projects: a buyer waiting on a bank loan gets the signing deadline moved once, approved by the Giám đốc Ban. */
  @Post(':id/sign-extension')
  @Need('sale.deal')
  async signExtension(@Param('id', ParseUUIDPipe) id: string, @Body(body(SignExtendDto)) dto: SignExtendDto, @Req() req: AuthedRequest) {
    await this.catchUp();
    const b = await this.visible(id, req);
    if ((await settingOf(this.prisma, b.unit.projectCode)).owner !== 'BAN' || !b.signBy) throw new ConflictException('Gia hạn ký chỉ áp dụng cho giao dịch đã cọc của dự án Ban.');
    if (!['DEPOSITED', 'CONVERTED'].includes(b.status) || (b.contract && b.contract.status !== 'DRAFT' && b.contract.status !== 'LEGAL_REVIEW' && b.contract.status !== 'READY')) throw new ConflictException('Giao dịch không còn chờ ký hợp đồng.');
    if (b.signExtended || b.signRequestId) throw new ConflictException('Hạn ký hợp đồng chỉ được gia hạn một lần.');
    if (dto.to <= day(b.signBy)!) throw new BadRequestException('Hạn ký mới phải sau hạn hiện tại.');
    const request = await this.approvals.submit({
      ruleCode: BAN_RULE.signExtend, docRef: `SALE_SIGN_EXTEND/${b.code}`, title: `Gia hạn ký hợp đồng ${b.code} · căn ${b.unit.code} đến ${vnDate(dto.to)} · ${dto.reason}`.slice(0, 300), link: `/booking?id=${id}`,
      amount: 0, projectCode: b.unit.projectCode, createdById: req.auth.sub, payload: { bookingId: id, to: dto.to },
    });
    await this.prisma.saleBooking.update({ where: { id }, data: { signRequestId: request.id } });
    return this.get(id, req);
  }

  /** The deposit agreement drawn from Pháp chế's DEPOSIT template, for printing. */
  @Get(':id/agreement')
  @Need('sale.view', 'sale.agent')
  async agreement(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const b = await this.visible(id, req);
    const t = (await templates(this.prisma)).find((x) => x.kind === 'DEPOSIT' && x.active);
    if (!t) throw new ConflictException('Pháp chế chưa ban hành mẫu thỏa thuận đặt cọc.');
    const gifts = await this.prisma.salePolicy.findMany({ where: { id: { in: b.policyIds }, kind: 'GIFT' } });
    const project = await this.prisma.project.findUnique({ where: { code: b.unit.projectCode }, select: { name: true } });
    const vat = withVat(big(b.netPrice), Number(b.vatRate)) - big(b.netPrice);
    return {
      title: `${t.name} ${b.code}`,
      body: render(t.body, {
        ten_khach: b.customer.name, cccd: b.customer.idNo, ngay_cap: vnDate(day(b.customer.idIssuedOn)), noi_cap: b.customer.idIssuedBy, dia_chi: b.customer.address, dien_thoai: b.customer.phone,
        du_an: project?.name ?? b.unit.projectCode, ma_can: b.unit.code, loai: b.unit.kind, dien_tich: `${n(b.unit.floorArea) ?? n(b.unit.landArea) ?? ''} m²`,
        gia_ban: money(big(b.basePrice)), chiet_khau: money(big(b.policyDiscount) + big(b.extraDiscount)), thue_vat: money(vat), tong_gia: money(big(b.netPrice) + vat),
        tien_coc: money(big(b.depositAmount)), qua_tang: gifts.map((g) => g.gift).join('; ') || 'không',
      }),
    };
  }

  private async price(dto: BookDto) {
    const unit = await this.prisma.saleUnit.findUnique({ where: { id: dto.unitId } });
    if (!unit) throw new NotFoundException('Không tìm thấy sản phẩm.');
    const list = await activeList(this.prisma, unit.projectCode);
    if (!list) throw new ConflictException('Dự án chưa có bảng giá được duyệt.');
    const item = await this.prisma.salePriceItem.findUnique({ where: { priceListId_unitId: { priceListId: list.id, unitId: unit.id } } });
    if (!item) throw new ConflictException(`Căn ${unit.code} chưa có giá trên bảng giá đang áp dụng.`);
    // A policy scoped to some units (their «Căn hộ áp dụng») does not apply to the others.
    const chosen = await this.prisma.salePolicy.findMany({ where: { priceListId: list.id, id: { in: [...(dto.policyIds ?? []), dto.planId] }, OR: [{ unitIds: { isEmpty: true } }, { unitIds: { has: unit.id } }] } });
    const plan = chosen.find((p) => p.id === dto.planId && p.kind === 'PAYMENT_PLAN');
    if (!plan) throw new BadRequestException('Chọn tiến độ thanh toán của bảng giá đang áp dụng.');
    const policies = chosen.filter((p) => p.id !== dto.planId && p.kind !== 'PAYMENT_PLAN');
    if (policies.length !== new Set(dto.policyIds ?? []).size) throw new BadRequestException('Có chính sách không thuộc bảng giá đang áp dụng.');
    const base = big(item.price);
    const extra = BigInt(dto.extraDiscount ?? 0);
    try {
      const r = dealPrice(base, policies.map((p): PolicyLike => ({ id: p.id, kind: p.kind, percent: n(p.percent), amount: n(p.amount) })), extra);
      const total = afterVat(r.net, base, Number(item.vatRate), item.total === null ? null : big(item.total));
      return {
        unit, list, plan, policies, base, extra, vatRate: Number(item.vatRate), deposit: big(item.deposit), floor: item.floor ? big(item.floor) : null, ...r,
        total, listTotal: item.total === null || total !== big(item.total) ? null : total, maintFee: big(item.maintFee), finishValue: item.finishValue === null ? null : big(item.finishValue),
      };
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
  }

  /**
   * QT-02 step 5 for a Ban project: within the group's band the Giám đốc Ban decides in a few working hours; over the band
   * or under the floor price the CEO does, after the Giám đốc Ban's opinion. Null for a Khối project.
   */
  private async route(p: Awaited<ReturnType<SaleBookingsController['price']>>) {
    const s = await settingOf(this.prisma, p.unit.projectCode);
    if (s.owner !== 'BAN') return null;
    const cost = (await costsOf(this.prisma, [p.unit.id])).get(p.unit.id);
    const belowFloor = !!p.floor && p.net < p.floor;
    const over = belowFloor || p.extraPercent > bandOf(s.bands, p.unit.group);
    const dueAt = !over && p.extra > 0n ? addWorkHours(new Date(), s.discountHours, await workCalendar(this.prisma), s.workFrom, s.workTo) : null;
    return { rule: over ? BAN_RULE.discountOver : BAN_RULE.discount, approver: p.extra > 0n ? (over ? 'Tổng giám đốc' : 'Giám đốc Ban') : null, belowFloor, belowCost: cost !== undefined && p.net < cost, dueAt };
  }

  /** A rejected or withdrawn extra discount: the hold stays at the policy price, and the clock starts again. */
  private async catchUp() {
    await expireHolds(this.prisma);
    const waiting = await this.prisma.saleBooking.findMany({ where: { status: 'PENDING_APPROVAL' }, select: { id: true, approvalRequestId: true, basePrice: true, policyDiscount: true, salesUserId: true, code: true, unit: { select: { projectCode: true } } } });
    const gone = await lapsed(this.prisma, waiting.map((w) => w.approvalRequestId));
    for (const w of waiting) {
      if (!w.approvalRequestId || !gone.has(w.approvalRequestId)) continue;
      const s = await settingOf(this.prisma, w.unit.projectCode);
      await this.prisma.saleBooking.update({ where: { id: w.id }, data: { status: 'HELD', extraDiscount: 0, netPrice: (big(w.basePrice) - big(w.policyDiscount)).toString(), approvalRequestId: null, expiresAt: new Date(Date.now() + s.holdHours * 3_600_000) } });
      await this.notifications.notify([w.salesUserId], { title: `Chiết khấu bổ sung ${w.code} không được duyệt`, body: 'Giữ chỗ tiếp tục theo giá chính sách.', link: `/booking?id=${w.id}` });
    }
    const asked = await this.prisma.saleBooking.findMany({ where: { OR: [{ extendRequestId: { not: null } }, { signRequestId: { not: null } }] }, select: { id: true, extendRequestId: true, signRequestId: true } });
    const dropped = await lapsed(this.prisma, asked.flatMap((a) => [a.extendRequestId, a.signRequestId]));
    for (const a of asked) {
      const data = { ...(a.extendRequestId && dropped.has(a.extendRequestId) && { extendRequestId: null }), ...(a.signRequestId && dropped.has(a.signRequestId) && { signRequestId: null }) };
      if (Object.keys(data).length) await this.prisma.saleBooking.update({ where: { id: a.id }, data });
    }
  }

  private async visible(id: string, req: AuthedRequest) {
    const b = await this.prisma.saleBooking.findUnique({ where: { id }, include: { unit: true, customer: true, agent: { select: { name: true } }, contract: { select: { id: true, status: true } } } });
    if (!b) throw new NotFoundException('Không tìm thấy giữ chỗ.');
    const agent = await agentOf(this.prisma, req.auth.sub);
    if (agent && b.agentId !== agent) throw new NotFoundException('Không tìm thấy giữ chỗ.');
    const own = ownOnly(req);
    if (own && b.salesUserId !== own) throw new ForbiddenException(OTHER_STAFF);
    return b;
  }

  /** BR-KD-33: the customer picked, else the one with the typed code, else the same CCCD, else the same phone. */
  private async findBuyer(dto: BookDto) {
    const pick = { id: true, agentId: true, idNo: true, bankAccount: true } as const;
    if (dto.customerId) {
      const c = await this.prisma.saleCustomer.findUnique({ where: { id: dto.customerId }, select: pick });
      if (!c) throw new BadRequestException('Không tìm thấy khách hàng.');
      return c;
    }
    const b = dto.buyer;
    if (!b) throw new BadRequestException('Chọn khách hàng hoặc nhập họ tên và số điện thoại.');
    const code = b.code?.toUpperCase();
    const idNo = b.idNo && !b.idNo.includes('•') ? b.idNo : '';
    const phone = phoneKey(b.phone);
    return (code && (await this.prisma.saleCustomer.findFirst({ where: { code: { equals: code, mode: 'insensitive' } }, select: pick })))
      || (idNo && (await this.prisma.saleCustomer.findFirst({ where: { idNo: { equals: idNo, mode: 'insensitive' } }, orderBy: { createdAt: 'asc' }, select: pick })))
      || (await this.prisma.saleCustomer.findFirst({ where: { OR: [{ phone }, { phone2: phone }] }, orderBy: { createdAt: 'asc' }, select: pick }))
      || null;
  }

  /** Files a new customer from the form, or writes the typed details back to the one found, as their sign-up form does. */
  private async fileBuyer(dto: BookDto, found: Awaited<ReturnType<SaleBookingsController['findBuyer']>>, register: { sellerSource: string; agentId: string | null }, agent: string | null, by: string) {
    const b = dto.buyer;
    if (found && !b) return found.id;
    const fields = b && {
      name: b.name, phone: phoneKey(b.phone), idNo: unmasked(b.idNo, found?.idNo ?? ''), idIssuedOn: b.idIssuedOn ? new Date(b.idIssuedOn) : undefined, idIssuedBy: b.idIssuedBy, address: b.address,
      taxCode: b.taxCode, bankAccount: unmasked(b.bankAccount, found?.bankAccount ?? ''),
    };
    const typed = Object.fromEntries(Object.entries(fields ?? {}).filter(([, v]) => v !== undefined && v !== ''));
    if (found) {
      await this.prisma.saleCustomer.update({ where: { id: found.id }, data: typed });
      return found.id;
    }
    const code = b?.code?.toUpperCase() || (await nextCode(this.prisma.saleCustomer, 'KH'));
    const source = register.sellerSource === 'REFERRAL' ? 'REFERRAL' : register.sellerSource === 'CTV' || register.sellerSource === 'AGENCY' ? 'AGENT' : 'WALK_IN';
    const c = await this.prisma.saleCustomer.create({
      data: { ...typed, name: b!.name, code, source, agentId: agent ?? register.agentId, ownerId: by, createdById: by, note: 'Tự tạo từ phiếu đăng ký căn hộ', search: searchText(code, b!.name, phoneKey(b!.phone), '', String(typed.idNo ?? '')) },
    });
    return c.id;
  }

  /** Checks the picked notice, sàn and referrer, and turns the register fields into columns. */
  private async register(dto: RegisterDto, projectCode: string) {
    if (dto.noticeId) {
      const n = await this.prisma.saleNotice.findUnique({ where: { id: dto.noticeId }, select: { projectCode: true, status: true } });
      if (!n || n.projectCode !== projectCode) throw new BadRequestException('Thông báo mở bán không thuộc dự án của căn.');
      if (n.status !== 'ISSUED') throw new BadRequestException('Thông báo mở bán chưa phát hành hoặc đã hủy.');
    }
    if (dto.agentId && !(await this.prisma.saleAgent.findUnique({ where: { id: dto.agentId }, select: { id: true } }))) throw new BadRequestException('Không tìm thấy đơn vị sàn / cộng tác viên.');
    if (dto.referrerId && !(await this.prisma.saleCustomer.findUnique({ where: { id: dto.referrerId }, select: { id: true } }))) throw new BadRequestException('Không tìm thấy khách hàng giới thiệu.');
    const source = dto.sellerSource ?? (dto.agentId ? 'AGENCY' : 'DIRECT');
    const byAgent = source === 'CTV' || source === 'AGENCY';
    return {
      ...(dto.noticeId !== undefined && { noticeId: dto.noticeId }),
      sellerSource: source,
      agentId: byAgent ? dto.agentId ?? null : null,
      referrerId: source === 'REFERRAL' ? dto.referrerId ?? null : null,
      referrerStaff: source === 'STAFF' ? dto.referrerStaff ?? '' : '',
      ...(dto.finishValue !== undefined && { finishValue: String(dto.finishValue) }),
      ...(dto.docsDueOn !== undefined && { docsDueOn: dto.docsDueOn ? new Date(dto.docsDueOn) : null }),
      ...(dto.papersReturnedOn !== undefined && { papersReturnedOn: dto.papersReturnedOn ? new Date(dto.papersReturnedOn) : null }),
      ...(dto.note !== undefined && { note: dto.note }),
    };
  }

  /** Their sign-up stays editable: source, referrer, finishing value, papers due and returned, note. */
  @Patch(':id')
  @Need('sale.deal')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(RegisterDto)) dto: RegisterDto, @Req() req: AuthedRequest) {
    const b = await this.visible(id, req);
    // Fields left out keep their value, so a form that sends only the papers' dates does not clear the referrer.
    const data = await this.register({ sellerSource: b.sellerSource as SellerSource, agentId: b.agentId, referrerId: b.referrerId, referrerStaff: b.referrerStaff, ...Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)) }, b.unit.projectCode);
    return this.prisma.saleBooking.update({ where: { id }, data }).then((x) => this.view(x));
  }

  private view<T extends { status: SaleBookingStatus; basePrice: unknown; policyDiscount: unknown; extraDiscount: unknown; netPrice: unknown; vatRate: unknown; total: unknown; maintFee: unknown; holdAmount: unknown; depositAmount: unknown; depositOn: Date | null; expiresAt: Date; signBy: Date | null; finishValue: unknown; docsDueOn: Date | null; papersReturnedOn: Date | null; sellerSource: string }>(b: T) {
    const net = big(b.netPrice as never);
    const total = b.total === null ? withVat(net, Number(b.vatRate)) : big(b.total as never);
    return {
      ...b, statusLabel: BOOKING_LABEL[b.status], basePrice: String(b.basePrice), policyDiscount: String(b.policyDiscount), extraDiscount: String(b.extraDiscount), netPrice: net.toString(),
      // Their «Giá trị căn hộ» on the sign-up form: after VAT plus the maintenance fee.
      vatRate: Number(b.vatRate), total: total.toString(), maintFee: String(b.maintFee), unitValue: (total + big(b.maintFee as never)).toString(), holdAmount: String(b.holdAmount), depositAmount: String(b.depositAmount), depositOn: day(b.depositOn), signBy: day(b.signBy),
      finishValue: String(b.finishValue), docsDueOn: day(b.docsDueOn), papersReturnedOn: day(b.papersReturnedOn), sellerSourceLabel: SELLER_SOURCE[b.sellerSource as SellerSource] ?? '',
    };
  }
}
