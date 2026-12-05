import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import type { AuthedRequest } from '../auth/auth.guard';
import { AuthService } from '../auth/auth.service';
import { friendlyWriteError, pageArgs, paged, type ListQuery } from '../common/list';
import type { Permission } from '../access/permissions';
import type { Prisma, PrismaClient, SaleContract, SaleContractStatus } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { daysBetween } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { unitPlace } from './place';
import { contractIn, khoiScope, asSource } from './khoi-scope';
import { APPENDIX_RULE, decideOn, mayDecide, SALE_RULE } from './approval';
import { big, holdersOf, maintOf, maskId, nextCode, seesPii } from './common';
import { DEFAULT_TEMPLATES, money, PLACEHOLDERS, render, schedule, vnDate, withVat, type PlanStep } from './deal';
import { launchState, settingOf } from './products.controller';
import { isBan } from './ban';

export const TRANSFER_RULE = 'SALE_TRANSFER';
export const LIQUIDATION_RULE = 'SALE_LIQUIDATION';
export const LIQUIDATION_OFF_RULE = 'SALE_LIQUIDATION_OFF';
export const CONTRACT_LABEL: Record<SaleContractStatus, string> = { DRAFT: 'Đang soạn', LEGAL_REVIEW: 'Pháp chế rà soát', READY: 'Chờ ký', SIGNED: 'Đã ký', LIQUIDATING: 'Chờ duyệt thanh lý', LIQUIDATED: 'Đã thanh lý', CANCELLED: 'Đã hủy' };
/** QT-KD-02: the contract is out within 3 days of the deposit. */
export const CONTRACT_DAYS = 3;
/** AC-KD-18: how far the rows set by amount may be from the contract total before the schedule is refused. */
export const AMOUNT_SLACK = 2500;

const text = (max = 300) => [IsOptional(), Transform(trim), IsString(), Length(0, max)];
const amount = () => [IsOptional(), IsNumber(), Min(0), Max(1_000_000_000_000_000)];
const on = () => [IsOptional(), IsDateString({ strict: true })];
const apply = (...ds: PropertyDecorator[]) => (target: object, key: string) => ds.forEach((d) => d(target, key));
export const SIGN_STATUS = ['NOT_CONTACTED', 'CONTACTED', 'BOOKED', 'NEED_PAPERS', 'SIGNED'] as const;
/** Their contract record sections «Bên mua nhà ở», «Bên bán nhà ở», «Thông tin chi tiết» and the signing appointment. */
class TermsDto {
  @apply(...text(500)) permanentAddress?: string;
  @apply(...text(500)) tempAddress?: string;
  @apply(...on()) requestOn?: string;
  @IsOptional() @IsBoolean() coSpouse?: boolean;
  @apply(...text(200)) coName?: string;
  @apply(...text(20)) coIdNo?: string;
  @apply(...on()) coIdOn?: string;
  @apply(...text(200)) coIdBy?: string;
  @apply(...text(100)) jointDocNo?: string;
  @apply(...on()) jointDocOn?: string;
  @apply(...text(300)) sellerName?: string;
  @apply(...text(500)) sellerAddress?: string;
  @apply(...text(30)) sellerPhone?: string;
  @apply(...text(20)) sellerTaxCode?: string;
  @apply(...text(40)) sellerBankAccount?: string;
  @apply(...text(200)) sellerBank?: string;
  @apply(...text(200)) sellerRep?: string;
  @apply(...text(200)) sellerRepTitle?: string;
  @apply(...text(100)) sellerProxyNo?: string;
  @apply(...text(40)) buyerBankAccount?: string;
  @apply(...text(200)) buyerBank?: string;
  @apply(...text(20)) buyerTaxCode?: string;
  @apply(...amount()) commissionAmount?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(100) commissionPct?: number;
  @IsOptional() @IsBoolean() allSigned?: boolean;
  @IsOptional() @IsBoolean() lateMaint?: boolean;
  @apply(...text(100)) payMethod?: string;
  @apply(...amount()) areaLand?: number;
  @apply(...amount()) landPrice?: number;
  @apply(...amount()) landAmount?: number;
  @apply(...amount()) areaBuild?: number;
  @apply(...amount()) buildPrice?: number;
  @apply(...amount()) buildAmount?: number;
  @apply(...amount()) basePricePerM2?: number;
  @apply(...amount()) areaNet?: number;
  @apply(...amount()) areaFloor?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(100) cornerPct?: number;
  @apply(...amount()) cornerAmount?: number;
  @apply(...amount()) maintFee?: number;
  @apply(...amount()) finishValue?: number;
  @apply(...amount()) fireInsurance?: number;
  @apply(...amount()) commonArea?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(100) lateInterestPct?: number;
  @apply(...on()) planSignOn?: string;
  @apply(...text(300)) signPlace?: string;
  @IsOptional() @IsIn(SIGN_STATUS) signStatus?: string;
}
// A signed contract keeps its parties and price; the signing appointment stays editable, as their soft lock allows.
// BR-KD-79: the late-interest rate stays editable after signing.
const AFTER_SIGNING: (keyof TermsDto)[] = ['planSignOn', 'signPlace', 'signStatus', 'lateInterestPct', 'lateMaint', 'allSigned'];

class StepDto {
  @Transform(trim) @IsString() @Length(1, 300) title!: string;
  @IsNumber() @Min(0) @Max(100) percent!: number;
  /** A row set by amount (AC-KD-18) is taken first; the percent rows share what is left. */
  @IsOptional() @IsInt() @Min(1) @Max(1_000_000_000_000_000) amount?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(3650) days?: number | null;
  @IsOptional() @IsDateString({ strict: true }) dueOn?: string | null;
}
class ScheduleDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => StepDto) rows!: StepDto[];
}

class CreateDto {
  @IsUUID() bookingId!: string;
}

class BodyDto {
  @IsString() @Length(20, 200_000) body!: string;
}

class ReviewDto {
  @IsBoolean() ok!: boolean;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}

class SignDto {
  @Transform(trim) @IsString() @Length(3, 80) contractNo!: string;
  @IsDateString({ strict: true }) signedOn!: string;
  @IsIn(['PAPER', 'DIGITAL']) method!: 'PAPER' | 'DIGITAL';
}
/** «Duyệt & chuyển Đã ký»: the date is the approval day; an empty number is issued then. */
class ApproveSignDto {
  @IsOptional() @Transform(trim) @IsString() @Length(0, 80) contractNo?: string;
  @IsOptional() @IsIn(['PAPER', 'DIGITAL']) method?: 'PAPER' | 'DIGITAL';
}
class ReturnDto {
  @Transform(lines) @IsString() @Length(3, 1000) note!: string;
}

export const APPENDIX_LEVEL: Record<string, string> = { HEAD_SALES: 'Trưởng phòng Kinh doanh', BLOCK_DIRECTOR: 'Giám đốc Khối', CHAIRMAN: 'Chủ tịch HĐQT' };
class AppendixDto {
  @Transform(trim) @IsString() @Length(3, 300) title!: string;
  @IsString() @Length(0, 100_000) body!: string;
  @IsOptional() @IsDateString({ strict: true }) signedOn?: string | null;
  @apply(...text(60)) requestNo?: string;
  @apply(...amount()) valueBefore?: number | null;
  @apply(...amount()) valueAfter?: number | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 4000) newSchedule?: string;
  @IsIn(Object.keys(APPENDIX_LEVEL)) approvalLevel!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) reason?: string;
}

class TransferDto {
  @IsUUID() toCustomerId!: string;
  @IsInt() @Min(0) @Max(10_000_000_000) fee!: number;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}

class CheckDto {
  @IsIn(['identity', 'price', 'plan']) key!: CheckKey;
  @IsBoolean() done!: boolean;
}

class LiquidateDto {
  @Transform(lines) @IsString() @Length(5, 2000) reason!: string;
  @IsInt() @Min(0) @Max(1_000_000_000_000) refund!: number;
  @IsBoolean() offTerms!: boolean;
}

const n = (v: { toString(): string } | null | undefined) => (v === null || v === undefined ? null : Number(v));

type CheckKey = 'identity' | 'price' | 'plan';
/** BM-07 «nội dung kiểm tra trước khi ký»: who ticks each line. The deposit and Pháp chế's review are read from the record. */
const CHECKS: { key: CheckKey | 'legal' | 'deposit' | 'lease'; label: string; checker: string; perm: Permission | null }[] = [
  { key: 'identity', label: 'Thông tin khách hàng khớp giấy tờ nhân thân', checker: 'Tư vấn viên', perm: 'sale.deal' },
  { key: 'price', label: 'Giá và chiết khấu khớp phê duyệt trên hệ thống', checker: 'Kế toán Ban', perm: 'sale.confirm' },
  { key: 'plan', label: 'Tiến độ thanh toán khớp chính sách hiệu lực', checker: 'Kế toán Ban', perm: 'sale.confirm' },
  { key: 'legal', label: 'Điều khoản khác mẫu đã có ý kiến Pháp chế', checker: 'Pháp chế', perm: null },
  { key: 'deposit', label: 'Tiền cọc đã về tài khoản', checker: 'Kế toán Ban', perm: null },
  // QT-06 step 5: read from the leased unit's sale file (lease-offers.controller), confirmed by Pháp chế there.
  { key: 'lease', label: 'Phương án hợp đồng thuê đã được xác nhận', checker: 'Pháp chế', perm: null },
];
type Ticks = Partial<Record<CheckKey, { byId: string; at: string }>>;

/** Pháp chế's issued templates; the first read of a new install writes the starting set in. */
export async function templates(db: PrismaClient) {
  if (!(await db.contractTemplate.count({ where: { group: 'A' } }))) await db.contractTemplate.createMany({ data: DEFAULT_TEMPLATES.map((t) => ({ ...t, code: t.kind, group: 'A' })) });
  return db.contractTemplate.findMany({ where: { group: 'A' }, orderBy: [{ kind: 'asc' }, { version: 'desc' }] });
}

/**
 * SL-04 / QT-KD-02 steps 3–5: the contract drawn from Pháp chế's template on a deposited booking; text changed away from
 * the template goes to Pháp chế first (Điều 13); signing needs the project's sale conditions confirmed (SL-02) and fixes
 * the payment schedule from the signing day. Appendices, transfer to a new buyer (SALE_TRANSFER) and liquidation
 * (SALE_LIQUIDATION, or the _OFF rule when outside the contract's terms) follow.
 */
@Controller('sale')
export class SaleContractsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {
    approvals.onApproved(SALE_RULE.contractSign, async (r) => {
      const c = await this.prisma.saleContract.findFirst({ where: { approvalRequestId: r.id, status: 'READY' } });
      if (c) await this.signNow(c, { contractNo: c.contractNo || (await this.issueNo(c)), signedOn: vnDay(new Date()), method: (c.signMethod as 'PAPER' | 'DIGITAL' | null) ?? 'PAPER' }, r.createdById);
    });
    for (const rule of new Set(Object.values(APPENDIX_RULE))) {
      approvals.onApproved(rule, async (r) => {
        await this.prisma.saleAppendix.updateMany({ where: { approvalRequestId: r.id, status: 'PENDING' }, data: { status: 'APPROVED' } });
      });
    }
    approvals.onApproved(TRANSFER_RULE, async (r) => {
      const t = await this.prisma.saleTransfer.findFirst({ where: { approvalRequestId: r.id, status: 'IN_APPROVAL' } });
      if (!t) return;
      await this.prisma.$transaction([
        this.prisma.saleTransfer.update({ where: { id: t.id }, data: { status: 'DONE', doneOn: new Date(vnDay(new Date())) } }),
        this.prisma.saleContract.update({ where: { id: t.contractId }, data: { customerId: t.toCustomerId } }),
      ]);
    });
    const liquidated = async (r: { id: string }) => {
      const c = await this.prisma.saleContract.findFirst({ where: { approvalRequestId: r.id, status: 'LIQUIDATING' } });
      if (!c) return;
      await this.prisma.$transaction([
        this.prisma.saleContract.update({ where: { id: c.id }, data: { status: 'LIQUIDATED', liquidatedOn: new Date(vnDay(new Date())) } }),
        this.prisma.saleUnit.update({ where: { id: c.unitId }, data: { status: 'AVAILABLE' } }),
      ]);
      await this.notifications.notify([c.salesUserId], { title: `Thanh lý ${c.contractNo ?? c.code} đã được duyệt`, body: 'Sản phẩm đã trở lại giỏ hàng.', link: `/hop-dong-ban/${c.id}` });
    };
    approvals.onApproved(LIQUIDATION_RULE, liquidated);
    approvals.onApproved(LIQUIDATION_OFF_RULE, liquidated);
  }

  @Get('templates')
  @Need('sale.view')
  async listTemplates(@Req() req: AuthedRequest) {
    return { canEdit: can(req.auth, 'legal.templates'), placeholders: PLACEHOLDERS.map(([key, label]) => ({ key, label })), items: await templates(this.prisma) };
  }

  @Get('contracts')
  @Need('sale.view')
  async list(@Query() q: ListQuery, @Req() req: AuthedRequest, @Query('group') group?: string, @Query('source') source?: string) {
    await this.catchUp();
    // The Khối's registers (`source`): its projects, and the app's contracts or the debt-workbook history, never mixed.
    const scope = source ? await khoiScope(this.prisma, q.project, asSource(source)) : null;
    const statuses = q.status?.split(',').filter((s): s is SaleContractStatus => s in CONTRACT_LABEL);
    // The Khối's app files a row house or shophouse under «Hợp đồng nhà liền kề», every other unit under «căn hộ chung cư».
    const rowHouse: Prisma.SaleUnitWhereInput = { OR: [{ kind: { contains: 'liền kề', mode: 'insensitive' } }, { kind: { contains: 'shophouse', mode: 'insensitive' } }] };
    const byGroup: Prisma.SaleContractWhereInput = group === 'lien-ke' ? { unit: rowHouse } : group === 'can-ho' ? { unit: { NOT: rowHouse } } : {};
    const place = unitPlace(q);
    const byPlace: Prisma.SaleContractWhereInput = { ...byGroup, ...(place && { AND: [{ unit: place }] }), ...(q.mine === '1' && { salesUserId: req.auth.sub }), ...(scope && contractIn(scope)) };
    const where: Prisma.SaleContractWhereInput = {
      ...byPlace, ...(statuses?.length && { status: { in: statuses } }),
      ...(q.q?.trim() && { OR: [{ code: { contains: q.q.trim(), mode: 'insensitive' } }, { contractNo: { contains: q.q.trim(), mode: 'insensitive' } }, { unit: { code: { contains: q.q.trim(), mode: 'insensitive' } } }, { customer: { name: { contains: q.q.trim(), mode: 'insensitive' } } }, { customer: { phone: { contains: q.q.trim() } } }] }),
    };
    const page = await paged(
      this.prisma.saleContract.findMany({ where, include: { unit: { select: { code: true, block: true, floorArea: true, kind: true } }, customer: { select: { code: true, name: true, phone: true, email: true, idNo: true, idIssuedOn: true, idIssuedBy: true, address: true } }, booking: { select: { depositOn: true } }, installments: { select: { amount: true, paidAmount: true, dueOn: true } } }, ...pageArgs(q, ['createdAt', 'signedOn?', 'total', 'code'], 'createdAt:desc') }),
      this.prisma.saleContract.count({ where }),
    );
    const sums = await this.prisma.saleContract.aggregate({ where: { ...where, status: 'SIGNED' }, _sum: { total: true }, _count: true });
    const counts = await this.prisma.saleContract.groupBy({ by: ['status'], where: byPlace, _count: true });
    const blockList = q.project ? (await this.prisma.saleUnit.findMany({ where: { projectCode: q.project, contracts: { some: byGroup } }, distinct: ['block'], select: { block: true }, orderBy: { block: 'asc' } })).map((u) => u.block).filter(Boolean) : [];
    const pii = seesPii(req);
    const paid = await this.prisma.saleInstallment.aggregate({ where: { contract: { ...where, status: 'SIGNED' } }, _sum: { paidAmount: true } });
    // The «Tổng» row of their register: every row the filters keep, not only this page.
    const [all, allPaid, allTerms] = await Promise.all([
      this.prisma.saleContract.aggregate({ where, _sum: { price: true, discount: true, vatAmount: true, total: true } }),
      this.prisma.saleInstallment.aggregate({ where: { contract: where }, _sum: { paidAmount: true } }),
      this.prisma.saleContract.findMany({ where, select: { terms: true } }),
    ]);
    const allValue = BigInt((all._sum.total ?? 0).toString()) + allTerms.reduce((t, c) => t + maintOf(c.terms), 0n);
    const today = vnDay(new Date());
    const ledgerCount = scope?.legacy === false ? await this.prisma.saleContract.count({ where: { ...byPlace, legacy: true } }) : 0;
    return {
      ...page, ledgerCount,
      items: page.items.map((c) => {
        const paidAmount = c.installments.reduce((s, i) => s + big(i.paidAmount), 0n);
        const overdue = c.status === 'SIGNED' && c.installments.some((i) => big(i.amount) > big(i.paidAmount) && day(i.dueOn)! < today);
        const deposit = day(c.booking?.depositOn ?? null);
        return {
          id: c.id, code: c.code, contractNo: c.contractNo, status: c.status, statusLabel: CONTRACT_LABEL[c.status], unit: c.unit, projectCode: c.projectCode,
          customer: { ...c.customer, idNo: pii ? c.customer.idNo : maskId(c.customer.idNo), idIssuedOn: day(c.customer.idIssuedOn) },
          kind: c.kind, price: c.price.toString(), discount: c.discount.toString(), vatAmount: c.vatAmount.toString(), liquidatedOn: day(c.liquidatedOn), createdAt: c.createdAt, liquidation: c.liquidation as { reason?: string; refund?: string; offTerms?: boolean } | null,
          total: c.total.toString(), value: (big(c.total) + maintOf(c.terms)).toString(), paid: paidAmount.toString(), outstanding: (big(c.total) + maintOf(c.terms) - paidAmount).toString(), signedOn: day(c.signedOn), edited: c.edited, overdue,
          // QT-KD-02 SLA: still unsigned more than three days after the deposit.
          slow: !c.signedOn && ['DRAFT', 'LEGAL_REVIEW', 'READY'].includes(c.status) && !!deposit && daysBetween(deposit, today) > CONTRACT_DAYS,
        };
      }),
      signed: { count: sums._count, total: (sums._sum.total ?? 0).toString(), paid: (paid._sum.paidAmount ?? 0).toString() },
      counts: Object.fromEntries(counts.map((c) => [c.status, c._count])), blocks: blockList,
      totals: {
        price: (BigInt((all._sum.price ?? 0).toString()) - BigInt((all._sum.discount ?? 0).toString())).toString(), discount: (all._sum.discount ?? 0).toString(),
        vatAmount: (all._sum.vatAmount ?? 0).toString(), total: (all._sum.total ?? 0).toString(), value: allValue.toString(), paid: (allPaid._sum.paidAmount ?? 0).toString(),
        outstanding: (allValue - BigInt((allPaid._sum.paidAmount ?? 0).toString())).toString(),
      },
    };
  }

  @Get('contracts/:id')
  @Need('sale.view')
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.catchUp();
    await appendixCatchUp(this.prisma);
    const c = await this.prisma.saleContract.findUnique({
      where: { id },
      include: {
        unit: true, customer: true, agent: { select: { name: true } }, appendices: { orderBy: { no: 'asc' } }, transfers: { orderBy: { createdAt: 'desc' } },
        installments: { orderBy: { no: 'asc' } }, receipts: { orderBy: { paidOn: 'asc' } }, booking: { select: { code: true, depositOn: true, depositAmount: true } },
      },
    });
    if (!c) throw new NotFoundException('Không tìm thấy hợp đồng.');
    const [launch, people] = await Promise.all([
      launchState(this.prisma, c.projectCode),
      this.prisma.saleCustomer.findMany({ where: { id: { in: c.transfers.flatMap((t) => [t.fromCustomerId, t.toCustomerId]) } }, select: { id: true, name: true } }),
    ]);
    const paid = c.installments.reduce((s, i) => s + big(i.paidAmount), 0n);
    const ban = await isBan(this.prisma, c.projectCode);
    // Khối contracts are signed by «Duyệt & chuyển Đã ký» (BR-KD-55); Ban projects keep the sales office's own signing (QT-04).
    const signing = c.status === 'READY' && !ban ? await this.approvals.waitingOn(c.approvalRequestId, req.auth.sub, await this.auth.positionsOf(req.auth.sub)) : null;
    return {
      ...this.view(c), unit: { ...c.unit, landArea: n(c.unit.landArea), floorArea: n(c.unit.floorArea), listPrice: n(c.unit.listPrice) }, customer: c.customer, agent: c.agent?.name ?? null,
      booking: c.booking && { code: c.booking.code, depositOn: day(c.booking.depositOn), depositAmount: c.booking.depositAmount.toString() },
      prev: c.prevId ? await this.prisma.saleContract.findUnique({ where: { id: c.prevId }, select: { id: true, contractNo: true, code: true } }).then((k) => k && { id: k.id, no: k.contractNo ?? k.code }) : null,
      paid: paid.toString(), value: (big(c.total) + maintOf(c.terms)).toString(), outstanding: (big(c.total) + maintOf(c.terms) - paid).toString(), eligible: ban ? launch.eligible : true, plan: c.status === 'SIGNED' ? [] : await this.planOf(c),
      appendices: c.appendices.map((a) => ({ ...a, signedOn: day(a.signedOn), valueBefore: n(a.valueBefore), valueAfter: n(a.valueAfter), approvalLevelLabel: APPENDIX_LEVEL[a.approvalLevel] ?? '' })),
      transfers: c.transfers.map((t) => ({ ...t, fee: t.fee.toString(), doneOn: day(t.doneOn), from: people.find((p) => p.id === t.fromCustomerId)?.name ?? '', to: people.find((p) => p.id === t.toCustomerId)?.name ?? '' })),
      installments: c.installments.map((i) => ({ id: i.id, no: i.no, title: i.title, percent: n(i.percent), amount: i.amount.toString(), dueOn: day(i.dueOn), paidAmount: i.paidAmount.toString(), paidOn: day(i.paidOn), invoiceNo: i.invoiceNo })),
      receipts: c.receipts.map((r) => ({ id: r.id, code: r.code, kind: r.kind, amount: r.amount.toString(), paidOn: day(r.paidOn), method: r.method, bankRef: r.bankRef, installmentId: r.installmentId })),
      ban,
      checklist: ban ? await this.checklist(c, req) : null,
      signing: signing && { waitingOn: signing.label },
      can: {
        edit: c.status === 'DRAFT' && can(req.auth, 'sale.deal'), review: c.status === 'LEGAL_REVIEW' && can(req.auth, 'sale.launch'),
        sign: ban && c.status === 'READY' && can(req.auth, 'sale.deal'), after: c.status === 'SIGNED' && can(req.auth, 'sale.deal'),
        submit: !ban && c.status === 'READY' && !signing && can(req.auth, 'sale.deal'), approve: !!signing?.canDecide,
      },
    };
  }

  @Post('contracts')
  @Need('sale.deal')
  async create(@Body(body(CreateDto)) dto: CreateDto, @Req() req: AuthedRequest) {
    const b = await this.prisma.saleBooking.findUnique({ where: { id: dto.bookingId }, include: { unit: true, contract: true } });
    if (!b) throw new NotFoundException('Không tìm thấy giữ chỗ.');
    if (b.contract) throw new ConflictException('Giữ chỗ đã có hợp đồng.');
    const s = await settingOf(this.prisma, b.unit.projectCode);
    // BR-KD-38: the Khối drafts the contract straight from an active hold; Ban projects need the deposit first (QT-04).
    if (s.owner === 'BAN' ? b.status !== 'DEPOSITED' : b.status !== 'DEPOSITED' && b.status !== 'HELD') {
      throw new ConflictException(s.owner === 'BAN' ? 'Chỉ lập hợp đồng cho giữ chỗ đã cọc.' : 'Chỉ lập hợp đồng cho phiếu đang giữ chỗ hoặc đã cọc.');
    }
    const t = (await templates(this.prisma)).find((x) => x.kind === 'SPA' && x.active);
    if (!t) throw new ConflictException('Pháp chế chưa ban hành mẫu hợp đồng mua bán.');
    const net = big(b.netPrice);
    const total = b.total !== null ? big(b.total) : withVat(net, Number(b.vatRate));
    const code = await nextCode(this.prisma.saleContract, 'HDMB');
    const contract = await this.prisma.$transaction(async (tx) => {
      const c = await tx.saleContract.create({
        data: {
          code, bookingId: b.id, projectCode: b.unit.projectCode, unitId: b.unitId, customerId: b.customerId, agentId: b.agentId, salesUserId: b.salesUserId,
          templateId: t.id, templateVersion: t.version, price: b.basePrice, discount: (big(b.policyDiscount) + big(b.extraDiscount)).toString(), vatAmount: (total - net).toString(), total: total.toString(),
          lateRatePerDay: s.lateRatePerDay, graceDays: s.graceDays, createdById: req.auth.sub, ...(big(b.maintFee) > 0n && { terms: { maintFee: Number(b.maintFee) } }),
        },
      });
      await tx.saleBooking.update({ where: { id: b.id }, data: { status: 'CONVERTED' } });
      return c;
    });
    const draft = await this.drawn(contract.id);
    await this.prisma.saleContract.update({ where: { id: contract.id }, data: { body: draft } });
    return { id: contract.id, code };
  }

  /** The text as edited: if it no longer matches the template, Pháp chế must see it before signing. */
  @Put('contracts/:id/body')
  @Need('sale.deal')
  async edit(@Param('id', ParseUUIDPipe) id: string, @Body(body(BodyDto)) dto: BodyDto) {
    const c = await this.find(id);
    if (c.status !== 'DRAFT') throw new ConflictException('Chỉ sửa được hợp đồng đang soạn.');
    const drawn = await this.drawn(id);
    const text = dto.body.replace(/\r\n/g, '\n');
    return this.view(await this.prisma.saleContract.update({ where: { id }, data: { body: text, edited: text.trim() !== drawn.trim() } }));
  }

  /** The payment steps the signing will fix: the schedule set on the record, else the plan of the deal's policy. */
  private async planOf(c: SaleContract): Promise<PlanStep[]> {
    const own = (c.terms as { schedule?: PlanStep[] }).schedule;
    if (own?.length) return own;
    const b = c.bookingId ? await this.prisma.saleBooking.findUnique({ where: { id: c.bookingId }, select: { planId: true } }) : null;
    const plan = b?.planId ? await this.prisma.salePolicy.findUnique({ where: { id: b.planId } }) : null;
    return (plan?.plan ?? []) as unknown as PlanStep[];
  }

  /** Their «Lập lịch thanh toán» on the record, before signing: steps by percent, due some days after signing or on a date. */
  @Put('contracts/:id/schedule')
  @Need('sale.deal')
  async setSchedule(@Param('id', ParseUUIDPipe) id: string, @Body(body(ScheduleDto)) dto: ScheduleDto) {
    const c = await this.find(id);
    if (!['DRAFT', 'LEGAL_REVIEW', 'READY'].includes(c.status)) throw new ConflictException('Lịch thanh toán của hợp đồng đã ký điều chỉnh bằng phụ lục.');
    const byAmount = dto.rows.filter((r) => r.amount);
    const byPercent = dto.rows.filter((r) => !r.amount);
    if (byPercent.some((r) => r.percent < 0.001)) throw new BadRequestException('Mỗi đợt cần tỷ lệ hoặc số tiền.');
    if (dto.rows.some((r) => (r.days === null || r.days === undefined) && !r.dueOn)) throw new BadRequestException('Mỗi đợt cần số ngày sau khi ký hoặc ngày dự kiến.');
    const schedule: { title: string; percent: number; amount?: number; days: number | null; dueOn: string | null }[] = dto.rows.map((r) => ({ title: r.title, percent: r.amount ? 0 : r.percent, ...(r.amount && { amount: r.amount }), days: r.dueOn ? null : r.days ?? 0, dueOn: r.dueOn ?? null }));
    if (!byPercent.length) {
      // AC-KD-18: rows all by amount must add up to the contract total; up to 2 500 đ off is taken by the last row, more is refused.
      const off = Number(c.total) - byAmount.reduce((t, r) => t + r.amount!, 0);
      if (Math.abs(off) > AMOUNT_SLACK) throw new BadRequestException(`Tổng số tiền các đợt lệch giá trị hợp đồng ${Math.abs(off).toLocaleString('vi-VN')} đ, quá ${AMOUNT_SLACK.toLocaleString('vi-VN')} đ cho phép.`);
      schedule[schedule.length - 1]!.amount! += off;
    } else {
      const total = byPercent.reduce((t, r) => t + r.percent, 0);
      if (Math.abs(total - 100) > 0.001) throw new BadRequestException(`Tổng tỷ lệ các đợt còn lại phải bằng 100% (đang ${total.toLocaleString('vi-VN')}%).`);
      if (byAmount.reduce((t, r) => t + r.amount!, 0) >= Number(c.total)) throw new BadRequestException('Các đợt theo số tiền đã bằng hoặc vượt giá trị hợp đồng, không còn gì chia theo tỷ lệ.');
    }
    return this.view(await this.prisma.saleContract.update({ where: { id }, data: { terms: { ...(c.terms as object), schedule } } }));
  }

  /** Their contract record fields; before signing all of them, after signing only the appointment. */
  @Put('contracts/:id/terms')
  @Need('sale.deal')
  async terms(@Param('id', ParseUUIDPipe) id: string, @Body(body(TermsDto)) dto: TermsDto) {
    const c = await this.find(id);
    if (['LIQUIDATED', 'CANCELLED'].includes(c.status)) throw new ConflictException('Hợp đồng đã thanh lý hoặc đã hủy.');
    const stored = c.terms as Record<string, unknown>;
    const sent = Object.entries(dto).filter(([, v]) => v !== undefined);
    const open = ['DRAFT', 'LEGAL_REVIEW', 'READY'].includes(c.status);
    if (!open && sent.some(([k, v]) => !AFTER_SIGNING.includes(k as keyof TermsDto) && v !== stored[k])) throw new ConflictException('Hợp đồng đã ký: chỉ sửa được lịch ký; nội dung khác điều chỉnh bằng phụ lục.');
    const terms = { ...stored, ...Object.fromEntries(sent) };
    return this.view(await this.prisma.saleContract.update({ where: { id }, data: { terms } }));
  }

  /** Draw the text again from the template: drops edits, clears the review flag. */
  @Post('contracts/:id/redraw')
  @Need('sale.deal')
  async redraw(@Param('id', ParseUUIDPipe) id: string) {
    const c = await this.find(id);
    if (c.status !== 'DRAFT') throw new ConflictException('Chỉ soạn lại được hợp đồng đang soạn.');
    return this.view(await this.prisma.saleContract.update({ where: { id }, data: { body: await this.drawn(id), edited: false } }));
  }

  @Post('contracts/:id/ready')
  @Need('sale.deal')
  async ready(@Param('id', ParseUUIDPipe) id: string) {
    await this.catchUp();
    const c = await this.find(id);
    // A ready contract not yet with the approval centre (rejected, or ready before this step existed) is sent again.
    if (c.status === 'READY' && !c.approvalRequestId) return this.view(await this.askToSign(c));
    if (c.status !== 'DRAFT') throw new ConflictException('Hợp đồng không ở bước soạn.');
    if (!c.edited) return this.view(await this.askToSign(await this.prisma.saleContract.update({ where: { id }, data: { status: 'READY' } })));
    const updated = await this.prisma.saleContract.update({ where: { id }, data: { status: 'LEGAL_REVIEW' } });
    const legal = await holdersOf(this.prisma, 'HOME-ADM-02');
    await this.notifications.notify(legal, { title: `Rà soát hợp đồng ${c.code}`, body: 'Nội dung đã sửa khác mẫu.', link: `/hop-dong-ban/${id}` });
    return this.view(updated);
  }

  @Post('contracts/:id/review')
  @Need('sale.launch')
  async review(@Param('id', ParseUUIDPipe) id: string, @Body(body(ReviewDto)) dto: ReviewDto, @Req() req: AuthedRequest) {
    const c = await this.find(id);
    if (c.status !== 'LEGAL_REVIEW') throw new ConflictException('Hợp đồng không chờ Pháp chế rà soát.');
    if (!dto.ok && !dto.note) throw new BadRequestException('Ghi ý kiến khi trả lại.');
    let updated = await this.prisma.saleContract.update({ where: { id }, data: { status: dto.ok ? 'READY' : 'DRAFT', reviewedById: req.auth.sub, reviewedAt: new Date(), reviewNote: dto.note ?? '' } });
    if (dto.ok) updated = await this.askToSign(updated);
    await this.notifications.notify([c.salesUserId], { title: `Pháp chế ${dto.ok ? 'đã thông qua' : 'trả lại'} hợp đồng ${c.code}`, body: dto.note || (updated.approvalRequestId ? 'Đã trình duyệt ký.' : 'Có thể ký.'), link: `/hop-dong-ban/${id}` });
    return this.view(updated);
  }

  /**
   * SL-02: no signing until Pháp chế has confirmed every sale condition. The schedule is fixed from the signing day
   * and the deposit is put against the first installments.
   */
  @Post('contracts/:id/sign')
  @Need('sale.deal')
  async sign(@Param('id', ParseUUIDPipe) id: string, @Body(body(SignDto)) dto: SignDto, @Req() req: AuthedRequest) {
    const c = await this.find(id);
    if (c.status !== 'READY') throw new ConflictException('Hợp đồng chưa sẵn sàng để ký.');
    if (!(await isBan(this.prisma, c.projectCode))) throw new ConflictException('Hợp đồng của Khối được ký bằng «Duyệt & chuyển Đã ký» của Trưởng phòng Kinh doanh hoặc người được ủy quyền.');
    const open = (await this.checklist(c, req)).filter((x) => x.required && !x.done);
    if (open.length) throw new ConflictException(`Chưa đủ danh mục kiểm tra trước khi ký: ${open.map((x) => x.label.toLowerCase()).join('; ')}.`);
    if (dto.signedOn > vnDay(new Date())) throw new BadRequestException('Ngày ký không được sau hôm nay.');
    await this.signNow(c, dto, req.auth.sub);
    return this.get(id, req);
  }

  /** BR-KD-55 «Duyệt & chuyển Đã ký» from the contract page: decides the contract's request in the approval centre. */
  @Post('contracts/:id/approve-sign')
  @Need('sale.view')
  async approveSign(@Param('id', ParseUUIDPipe) id: string, @Body(body(ApproveSignDto)) dto: ApproveSignDto, @Req() req: AuthedRequest) {
    const c = await this.find(id);
    if (c.status !== 'READY' || !c.approvalRequestId) throw new ConflictException('Hợp đồng không chờ duyệt ký.');
    if (!(await mayDecide(this.approvals, this.auth, c.approvalRequestId, req.auth.sub))) throw new ForbiddenException('Bạn không có quyền duyệt và chuyển hợp đồng này sang Đã ký.');
    if (dto.contractNo || dto.method) {
      try {
        await this.prisma.saleContract.update({ where: { id }, data: { ...(dto.contractNo && { contractNo: dto.contractNo }), ...(dto.method && { signMethod: dto.method }) } });
      } catch (e) {
        friendlyWriteError(e, { unique: `Số hợp đồng ${dto.contractNo} đã dùng.` });
      }
    }
    await decideOn(this.approvals, c.approvalRequestId, req.auth.sub, true);
    return this.get(id, req);
  }

  @Post('contracts/:id/return-sign')
  @Need('sale.view')
  async returnSign(@Param('id', ParseUUIDPipe) id: string, @Body(body(ReturnDto)) dto: ReturnDto, @Req() req: AuthedRequest) {
    const c = await this.find(id);
    if (c.status !== 'READY' || !c.approvalRequestId) throw new ConflictException('Hợp đồng không chờ duyệt ký.');
    await decideOn(this.approvals, c.approvalRequestId, req.auth.sub, false, dto.note);
    return this.get(id, req);
  }

  /** A ready Khối contract goes to the head of sales' «Chờ tôi duyệt»; the drafter is the maker, so it never approves its own. */
  private async askToSign(c: SaleContract) {
    if (await isBan(this.prisma, c.projectCode)) return c;
    const unit = await this.prisma.saleUnit.findUniqueOrThrow({ where: { id: c.unitId }, select: { code: true } });
    const request = await this.approvals.submit({
      ruleCode: SALE_RULE.contractSign, docRef: `SALE_CONTRACT_SIGN/${c.code}`, title: `Duyệt & chuyển Đã ký ${c.contractNo ?? c.code} · căn ${unit.code}`.slice(0, 300), link: `/hop-dong-ban/${c.id}`,
      amount: Number(c.total), projectCode: c.projectCode, createdById: c.createdById, payload: { contractId: c.id },
    });
    return this.prisma.saleContract.update({ where: { id: c.id }, data: { approvalRequestId: request.id } });
  }

  /** BR-KD-50: HDCH (apartment) or HDLK (row house) . YYMM - running number of the month. */
  private async issueNo(c: SaleContract) {
    const unit = await this.prisma.saleUnit.findUniqueOrThrow({ where: { id: c.unitId }, select: { kind: true } });
    const today = vnDay(new Date());
    const head = `${/liền kề|shophouse/i.test(unit.kind) ? 'HDLK' : 'HDCH'}.${today.slice(2, 4)}${today.slice(5, 7)}-`;
    const last = await this.prisma.saleContract.findFirst({ where: { contractNo: { startsWith: head } }, orderBy: { contractNo: 'desc' }, select: { contractNo: true } });
    return `${head}${String((last ? Number(last.contractNo!.slice(head.length)) || 0 : 0) + 1).padStart(4, '0')}`;
  }

  /** BR-KD-45: an NOXH contract signs only on its file's SXD result «Đủ điều kiện» for the same buyer and unit. */
  private async noxhGate(c: SaleContract) {
    if (!c.noxhFileId) return;
    const f = await this.prisma.saleNoxhFile.findUnique({ where: { id: c.noxhFileId } });
    const state = !f ? 'không tìm thấy hồ sơ NOXH' : f.sxdResult === 'REFUSED' ? `Không đủ điều kiện${f.sxdDocNo ? `, công văn ${f.sxdDocNo}` : ''}` : f.sxdResult !== 'OK' ? 'Chưa có kết quả xét duyệt của Sở Xây dựng' : f.unitId !== c.unitId || f.customerId !== c.customerId ? 'hồ sơ không đúng khách hàng hoặc căn của hợp đồng' : null;
    if (state) throw new ConflictException(`Không duyệt chuyển Đã ký được hợp đồng ${c.contractNo ?? c.code}${f ? ` theo hồ sơ NOXH ${f.code}` : ''} (tình trạng hồ sơ: ${state}).`);
  }

  /** Fixes the schedule from the signing day and puts the deposit against the first installments. */
  private async signNow(c: SaleContract, dto: { contractNo: string; signedOn: string; method: 'PAPER' | 'DIGITAL' }, userId: string) {
    const id = c.id;
    // The Khối's own app and spec sign without the legal launch checklist; only the Ban's rules (QT-04) hold signing on it.
    if ((await isBan(this.prisma, c.projectCode)) && !(await launchState(this.prisma, c.projectCode)).eligible) throw new ConflictException('Dự án chưa đủ điều kiện mở bán theo xác nhận của Pháp chế: chưa được ký hợp đồng mua bán.');
    await this.noxhGate(c);
    const b = c.bookingId ? await this.prisma.saleBooking.findUnique({ where: { id: c.bookingId } }) : null;
    const steps = await this.planOf(c);
    if (!steps.length) throw new ConflictException('Không tìm thấy tiến độ thanh toán của giao dịch.');
    const rows = schedule(big(c.total), steps, dto.signedOn, BigInt(Math.round(Number((c.terms as { maintFee?: number }).maintFee ?? 0))));
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.saleContract.update({ where: { id }, data: { status: 'SIGNED', contractNo: dto.contractNo, signedOn: new Date(dto.signedOn), signMethod: dto.method, approvalRequestId: null, body: render(c.body, { so_hop_dong: dto.contractNo, ngay_ky: vnDate(dto.signedOn) }) } });
        await tx.saleUnit.update({ where: { id: c.unitId }, data: { status: 'CONTRACTED' } });
        await tx.saleInstallment.deleteMany({ where: { contractId: id } });
        const created = [];
        for (const r of rows) created.push(await tx.saleInstallment.create({ data: { contractId: id, no: r.no, title: r.title, percent: r.percent, amount: r.amount.toString(), dueOn: new Date(r.dueOn) } }));
        const deposits = b ? await tx.saleReceipt.findMany({ where: { bookingId: b.id, contractId: null } }) : [];
        for (const d of deposits) await allocate(tx as unknown as PrismaClient, id, created, d.id, big(d.amount), day(d.paidOn)!, userId);
      });
    } catch (e) {
      friendlyWriteError(e, { unique: `Số hợp đồng ${dto.contractNo} đã dùng.` });
    }
  }

  @Post('contracts/:id/appendices')
  @Need('sale.deal')
  async appendix(@Param('id', ParseUUIDPipe) id: string, @Body(body(AppendixDto)) dto: AppendixDto) {
    const c = await this.find(id);
    if (c.status !== 'SIGNED') throw new ConflictException('Chỉ lập phụ lục cho hợp đồng đã ký.');
    const no = (await this.prisma.saleAppendix.count({ where: { contractId: id } })) + 1;
    // FR-KD-34: drawn, sent for approval, then signed with the signed copy attached; never signed at drawing.
    return this.prisma.saleAppendix.create({
      data: {
        contractId: id, no, title: dto.title, body: dto.body, requestNo: dto.requestNo ?? '',
        valueBefore: dto.valueBefore ?? c.total, valueAfter: dto.valueAfter ?? null, newSchedule: dto.newSchedule ?? '', approvalLevel: dto.approvalLevel, reason: dto.reason ?? '',
      },
    });
  }

  @Post('appendices/:id/submit')
  @Need('sale.deal')
  async appendixSubmit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await appendixCatchUp(this.prisma);
    const a = await this.prisma.saleAppendix.findUnique({ where: { id }, include: { contract: { select: { id: true, code: true, contractNo: true, projectCode: true, total: true } } } });
    if (!a) throw new NotFoundException('Không tìm thấy phụ lục.');
    if (a.status !== 'DRAFT' && a.status !== 'REJECTED') throw new ConflictException('Phụ lục đã trình duyệt.');
    const k = a.contract;
    const request = await this.approvals.submit({
      ruleCode: APPENDIX_RULE[a.approvalLevel] ?? APPENDIX_RULE['']!, docRef: `SALE_APPENDIX/${k.code}/${a.no}`, title: `Phụ lục số ${a.no} hợp đồng ${k.contractNo ?? k.code}: ${a.title}`.slice(0, 300), link: `/hop-dong-ban/${k.id}`,
      amount: Number(a.valueAfter ?? k.total), projectCode: k.projectCode, createdById: req.auth.sub, payload: { appendixId: id },
    });
    return this.prisma.saleAppendix.update({ where: { id }, data: { status: 'PENDING', approvalRequestId: request.id } });
  }

  @Post('contracts/:id/transfer')
  @Need('sale.deal')
  async transfer(@Param('id', ParseUUIDPipe) id: string, @Body(body(TransferDto)) dto: TransferDto, @Req() req: AuthedRequest) {
    const c = await this.find(id);
    if (c.status !== 'SIGNED') throw new ConflictException('Chỉ chuyển nhượng hợp đồng đã ký.');
    if (dto.toCustomerId === c.customerId) throw new BadRequestException('Bên nhận chuyển nhượng phải là khách hàng khác.');
    if (await this.prisma.saleTransfer.count({ where: { contractId: id, status: 'IN_APPROVAL' } })) throw new ConflictException('Hợp đồng đang có một đề nghị chuyển nhượng chờ duyệt.');
    const to = await this.prisma.saleCustomer.findUnique({ where: { id: dto.toCustomerId } });
    if (!to) throw new NotFoundException('Không tìm thấy khách hàng nhận chuyển nhượng.');
    const t = await this.prisma.saleTransfer.create({ data: { contractId: id, fromCustomerId: c.customerId, toCustomerId: to.id, fee: dto.fee, note: dto.note ?? '', createdById: req.auth.sub } });
    const request = await this.approvals.submit({
      ruleCode: TRANSFER_RULE, docRef: `SALE_TRANSFER/${c.code}/${t.id.slice(0, 8)}`, title: `Chuyển nhượng ${c.contractNo ?? c.code} sang ${to.name}`.slice(0, 300), link: `/hop-dong-ban/${id}`,
      amount: Number(c.total), projectCode: c.projectCode, createdById: req.auth.sub, payload: { transferId: t.id },
    });
    return this.prisma.saleTransfer.update({ where: { id: t.id }, data: { approvalRequestId: request.id } });
  }

  /** Điều 13: the refund goes back to the account the buyer paid from; outside the contract's terms it goes up to the group CEO. */
  @Post('contracts/:id/liquidate')
  @Need('sale.deal')
  async liquidate(@Param('id', ParseUUIDPipe) id: string, @Body(body(LiquidateDto)) dto: LiquidateDto, @Req() req: AuthedRequest) {
    const c = await this.find(id);
    if (c.status !== 'SIGNED') throw new ConflictException('Chỉ thanh lý hợp đồng đã ký.');
    if (await isBan(this.prisma, c.projectCode)) throw new ConflictException('Thanh lý hợp đồng dự án của Ban cần lập đề nghị thanh lý để Tổng giám đốc duyệt.');
    const paid = (await this.prisma.saleInstallment.aggregate({ where: { contractId: id }, _sum: { paidAmount: true } }))._sum.paidAmount ?? 0;
    if (BigInt(dto.refund) > big(paid)) throw new BadRequestException(`Số hoàn trả không vượt số đã thu ${money(big(paid))}.`);
    const request = await this.approvals.submit({
      ruleCode: dto.offTerms ? LIQUIDATION_OFF_RULE : LIQUIDATION_RULE, docRef: `SALE_LIQUIDATION/${c.code}`, title: `Thanh lý ${c.contractNo ?? c.code} · hoàn ${money(BigInt(dto.refund))}`.slice(0, 300), link: `/hop-dong-ban/${id}`,
      amount: dto.refund, projectCode: c.projectCode, createdById: req.auth.sub, payload: { contractId: id },
    });
    return this.view(await this.prisma.saleContract.update({ where: { id }, data: { status: 'LIQUIDATING', approvalRequestId: request.id, liquidation: { reason: dto.reason, refund: String(dto.refund), offTerms: dto.offTerms } } }));
  }

  /** BM-07, Ban projects: each line is ticked by the seat it belongs to, any time before signing. */
  @Post('contracts/:id/checklist')
  @Need('sale.deal', 'sale.confirm', 'sale.launch')
  async check(@Param('id', ParseUUIDPipe) id: string, @Body(body(CheckDto)) dto: CheckDto, @Req() req: AuthedRequest) {
    const c = await this.find(id);
    if (!(await isBan(this.prisma, c.projectCode))) throw new ConflictException('Danh mục kiểm tra trước ký áp dụng cho dự án của Ban.');
    if (!['DRAFT', 'LEGAL_REVIEW', 'READY'].includes(c.status)) throw new ConflictException('Hợp đồng đã ký, không sửa danh mục kiểm tra.');
    const line = CHECKS.find((x) => x.key === dto.key)!;
    if (!can(req.auth, line.perm!)) throw new ForbiddenException(`Dòng này do ${line.checker} kiểm tra.`);
    const ticks = { ...(c.checklist as Ticks) };
    if (dto.done) ticks[dto.key] = { byId: req.auth.sub, at: new Date().toISOString() };
    else delete ticks[dto.key];
    await this.prisma.saleContract.update({ where: { id }, data: { checklist: ticks } });
    return this.get(id, req);
  }

  /** A draft never signed: the booking goes back to deposited so a new contract can be drawn. */
  @Delete('contracts/:id')
  @Need('sale.deal')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const c = await this.find(id);
    if (!['DRAFT', 'READY', 'LEGAL_REVIEW'].includes(c.status)) throw new ConflictException('Chỉ xoá được hợp đồng chưa ký.');
    if (c.status === 'READY' && c.approvalRequestId) await this.approvals.cancel(c.approvalRequestId, c.createdById).catch(() => undefined);
    await this.prisma.$transaction([
      this.prisma.saleContract.delete({ where: { id } }),
      ...(c.bookingId ? [this.prisma.saleBooking.update({ where: { id: c.bookingId }, data: { status: 'DEPOSITED' } })] : []),
    ]);
    return { ok: true };
  }

  /** The contract text from the template it was drawn on, with this deal's figures. */
  private drawn(id: string) {
    return drawContract(this.prisma, id);
  }

  private async checklist(c: SaleContract, req: AuthedRequest) {
    const ticks = c.checklist as Ticks;
    const unit = await this.prisma.saleUnit.findUniqueOrThrow({ where: { id: c.unitId }, select: { leasedTo: true } });
    const deposit = c.bookingId ? await this.prisma.saleReceipt.findFirst({ where: { bookingId: c.bookingId, kind: 'DEPOSIT' }, select: { createdById: true, createdAt: true } }) : null;
    const plan = unit.leasedTo ? await this.prisma.saleLeaseOffer.findFirst({ where: { unitId: c.unitId, status: { not: 'CANCELLED' }, planAt: { not: null } }, orderBy: { planAt: 'desc' }, select: { planById: true, planAt: true } }) : null;
    const people = await this.prisma.user.findMany({ where: { id: { in: [...Object.values(ticks).map((t) => t!.byId), c.reviewedById, deposit?.createdById, plan?.planById].filter((x): x is string => !!x) } }, select: { id: true, fullName: true } });
    const name = (id?: string | null) => people.find((p) => p.id === id)?.fullName ?? null;
    return CHECKS.map((x) => {
      const auto = x.key === 'legal' ? (!c.edited ? { by: null, at: null } : c.reviewedAt && c.status !== 'DRAFT' && c.status !== 'LEGAL_REVIEW' ? { by: name(c.reviewedById), at: c.reviewedAt.toISOString() } : null)
        : x.key === 'deposit' ? (deposit ? { by: name(deposit.createdById), at: deposit.createdAt.toISOString() } : null)
          : x.key === 'lease' ? (plan ? { by: name(plan.planById), at: plan.planAt!.toISOString() } : null) : undefined;
      const tick = auto === undefined ? ticks[x.key as CheckKey] : undefined;
      return {
        key: x.key, label: x.label, checker: x.checker, auto: auto !== undefined, required: x.key !== 'lease' || !!unit.leasedTo,
        done: auto !== undefined ? !!auto : !!tick, by: auto ? auto.by : name(tick?.byId), at: auto ? auto.at : tick?.at ?? null,
        canTick: !!x.perm && can(req.auth, x.perm) && ['DRAFT', 'LEGAL_REVIEW', 'READY'].includes(c.status),
      };
    });
  }

  private async catchUp() {
    const asked = await this.prisma.saleContract.findMany({ where: { status: 'READY', approvalRequestId: { not: null } }, select: { id: true, approvalRequestId: true } });
    const back = await lapsed(this.prisma, asked.map((a) => a.approvalRequestId));
    // Rejected: back to the drafter to fix; withdrawn: stays ready, to be sent again.
    for (const a of asked) if (back.has(a.approvalRequestId!)) await this.prisma.saleContract.update({ where: { id: a.id }, data: { approvalRequestId: null, ...(back.get(a.approvalRequestId!) === 'REJECTED' && { status: 'DRAFT' }) } });
    const waiting = await this.prisma.saleContract.findMany({ where: { status: 'LIQUIDATING' }, select: { id: true, approvalRequestId: true } });
    const gone = await lapsed(this.prisma, waiting.map((w) => w.approvalRequestId));
    for (const w of waiting) if (w.approvalRequestId && gone.has(w.approvalRequestId)) await this.prisma.saleContract.update({ where: { id: w.id }, data: { status: 'SIGNED', approvalRequestId: null } });
    const transfers = await this.prisma.saleTransfer.findMany({ where: { status: 'IN_APPROVAL' }, select: { id: true, approvalRequestId: true } });
    const dropped = await lapsed(this.prisma, transfers.map((t) => t.approvalRequestId));
    for (const t of transfers) if (t.approvalRequestId && dropped.has(t.approvalRequestId)) await this.prisma.saleTransfer.update({ where: { id: t.id }, data: { status: dropped.get(t.approvalRequestId) === 'REJECTED' ? 'REJECTED' : 'CANCELLED' } });
  }

  private async find(id: string) {
    const c = await this.prisma.saleContract.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không tìm thấy hợp đồng.');
    return c;
  }

  private view(c: SaleContract) {
    return { ...c, statusLabel: c.status === 'READY' && c.approvalRequestId ? 'Chờ duyệt & chuyển Đã ký' : CONTRACT_LABEL[c.status], price: c.price.toString(), discount: c.discount.toString(), vatAmount: c.vatAmount.toString(), total: c.total.toString(), lateRatePerDay: Number(c.lateRatePerDay), signedOn: day(c.signedOn), liquidatedOn: day(c.liquidatedOn) };
  }
}

/** A request rejected or withdrawn in the approval centre sends its appendix back to be edited. */
export async function appendixCatchUp(prisma: PrismaService) {
  const waiting = await prisma.saleAppendix.findMany({ where: { status: 'PENDING' }, select: { id: true, approvalRequestId: true } });
  const gone = await lapsed(prisma, waiting.map((w) => w.approvalRequestId));
  for (const w of waiting) if (w.approvalRequestId && gone.has(w.approvalRequestId)) await prisma.saleAppendix.update({ where: { id: w.id }, data: { status: gone.get(w.approvalRequestId)!, approvalRequestId: null } });
}

type Installment = { id: string; amount: unknown; paidAmount: unknown };

/**
 * Puts money received against the installments in order, oldest first: one receipt per installment touched, the
 * first keeping the original receipt row. Refuses more than the contract still owes.
 */
export async function allocate(tx: PrismaClient, contractId: string, installments: Installment[], receiptId: string | null, amount: bigint, paidOn: string, userId: string, base?: { kind?: string; method?: string; account?: string; bankRef?: string; note?: string; bankLineId?: string | null; source?: string }) {
  const fresh = await tx.saleInstallment.findMany({ where: { id: { in: installments.map((i) => i.id) } }, orderBy: { no: 'asc' } });
  const owed = fresh.reduce((s, i) => s + big(i.amount) - big(i.paidAmount), 0n);
  if (amount > owed) throw new BadRequestException(`Số tiền vượt số còn phải thu ${money(owed)}.`);
  let left = amount;
  let first = true;
  const ids: string[] = [];
  for (const i of fresh) {
    if (left <= 0n) break;
    const room = big(i.amount) - big(i.paidAmount);
    if (room <= 0n) continue;
    const part = left < room ? left : room;
    left -= part;
    const full = part === room;
    await tx.saleInstallment.update({ where: { id: i.id }, data: { paidAmount: (big(i.paidAmount) + part).toString(), ...(full && { paidOn: new Date(paidOn) }) } });
    if (first && receiptId) {
      await tx.saleReceipt.update({ where: { id: receiptId }, data: { contractId, installmentId: i.id, amount: part.toString() } });
      ids.push(receiptId);
    } else {
      const src = receiptId ? await tx.saleReceipt.findUniqueOrThrow({ where: { id: receiptId } }) : null;
      const r = await tx.saleReceipt.create({
        data: {
          code: await nextCode(tx.saleReceipt, 'PT'), contractId, installmentId: i.id, bookingId: src?.bookingId ?? null, kind: src?.kind ?? base?.kind ?? 'INSTALLMENT', amount: part.toString(), paidOn: new Date(paidOn),
          method: src?.method ?? base?.method ?? 'BANK', account: src?.account ?? base?.account ?? '', bankRef: src?.bankRef ?? base?.bankRef ?? '', note: base?.note ?? '',
          bankLineId: first ? base?.bankLineId ?? null : null, source: src?.source ?? base?.source ?? 'KD', createdById: userId,
        },
      });
      ids.push(r.id);
    }
    first = false;
  }
  return ids;
}

/** The contract text from its template and the deal: on creation, and to tell whether someone edited it. */
export async function drawContract(db: PrismaService, id: string) {
  const c = await db.saleContract.findUniqueOrThrow({ where: { id }, include: { unit: true, customer: true, booking: true } });
  const t = c.templateId ? await db.contractTemplate.findUnique({ where: { id: c.templateId } }) : null;
  if (!t) throw new ConflictException('Không tìm thấy mẫu hợp đồng.');
  const plan = c.booking?.planId ? await db.salePolicy.findUnique({ where: { id: c.booking.planId } }) : null;
  const gifts = c.booking ? await db.salePolicy.findMany({ where: { id: { in: c.booking.policyIds }, kind: 'GIFT' } }) : [];
  const project = await db.project.findUnique({ where: { code: c.projectCode }, select: { name: true } });
  const steps = ((plan?.plan ?? []) as unknown as PlanStep[]).filter((s) => !s.maint);
  const rows = schedule(big(c.total), steps, '2000-01-01');
  return render(t.body, {
    ten_khach: c.customer.name, cccd: c.customer.idNo, ngay_cap: vnDate(day(c.customer.idIssuedOn)), noi_cap: c.customer.idIssuedBy, dia_chi: c.customer.address, dien_thoai: c.customer.phone,
    du_an: project?.name ?? c.projectCode, ma_can: c.unit.code, loai: c.unit.kind, dien_tich: `${n(c.unit.floorArea) ?? n(c.unit.landArea) ?? ''} m²`,
    gia_ban: money(big(c.price)), chiet_khau: money(big(c.discount)), thue_vat: money(big(c.vatAmount)), tong_gia: money(big(c.total)), tien_coc: money(big(c.booking?.depositAmount)),
    tien_do_thanh_toan: rows.map((r, i) => `- Đợt ${r.no}: ${steps[i]!.title}, ${r.percent} % = ${money(r.amount)}, ${steps[i]!.days ? `trong ${steps[i]!.days} ngày kể từ ngày ký` : 'khi ký hợp đồng'}`).join('\n'),
    phat_cham: `chậm quá ${c.graceDays} ngày chịu phạt ${Number(c.lateRatePerDay)} %/ngày trên số tiền chậm trả`, qua_tang: gifts.map((g) => g.gift).join('; ') || 'không',
  });
}

