import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { pageArgs, paged, type ListQuery } from '../common/list';
import type { Prisma, SaleLeaseOffer } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { BAN_LEASE } from './ban';
import { big, holdersOf, nextCode, vnToday } from './common';
import { money, vnDate } from './deal';
import { LEASE_RULES, monthsBetween, rulesOf } from './lease';
import { refillPeriods } from './leases.controller';
import { settingOf } from './products.controller';

export const PLAN_LABEL: Record<string, string> = { INHERIT: 'Người mua kế thừa hợp đồng thuê', LIQUIDATE: 'Thanh lý hợp đồng thuê trước khi bán' };
const REPLY_LABEL: Record<string, string> = { ACCEPT: 'Người thuê mua', DECLINE: 'Người thuê không mua', NONE: 'Hết hạn không trả lời' };

class CreateDto {
  @IsUUID() unitId!: string;
}
class ReviewDto {
  @Transform(lines) @IsString() @Length(0, 2000) note!: string;
}
class OfferDto {
  @IsInt() @Min(1) @Max(1_000_000_000_000) price!: number;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) perk?: string;
  @IsDateString({ strict: true }) sentOn!: string;
  @IsDateString({ strict: true }) replyBy!: string;
}
class ReplyDto {
  @IsIn(Object.keys(REPLY_LABEL)) reply!: string;
  @IsDateString({ strict: true }) replyOn!: string;
}
class ViewingDto {
  @IsDateString({ strict: true }) at!: string;
  @IsDateString({ strict: true }) noticedOn!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) note?: string;
}
class PlanDto {
  @IsIn(Object.keys(PLAN_LABEL)) plan!: string;
  @IsOptional() @IsBoolean() tenantAgreed?: boolean;
  @Transform(lines) @IsString() @Length(5, 2000) note!: string;
}
class ReconcileDto {
  @IsDateString({ strict: true }) transferOn!: string;
  @IsInt() @Min(0) rentDue!: number;
  @IsInt() @Min(0) toBuyer!: number;
  @IsInt() @Min(0) refund!: number;
  @IsInt() @Min(0) offset!: number;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) note?: string;
}

type Viewing = { at: string; noticedOn: string; note: string };

/**
 * QT-06: a leased unit sold without breaking the lease. The lease manager reviews the lease, the salesperson offers it to the
 * tenant first with a reply date; a refusal or silence moves the unit to group B and both answers open it for sale with its
 * lease. Viewings are announced to the tenant ahead. Pháp chế confirms the plan (buyer takes the lease over, or it is
 * liquidated) and the sale contract is not signed without it (contracts.controller, line «lease»). Kế toán Ban reconciles
 * deposit and rent to the transfer day, which takes the unit off the lease.
 */
@Controller('sale/lease-offers')
export class SaleLeaseOffersController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  @Get()
  @Need('sale.view')
  async list(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const where: Prisma.SaleLeaseOfferWhereInput = { ...(q.project && { projectCode: q.project }), ...(q.status && { status: { in: q.status.split(',') } }), ...(q.q?.trim() && { code: { contains: q.q.trim(), mode: 'insensitive' } }) };
    const page = await paged(this.prisma.saleLeaseOffer.findMany({ where, ...pageArgs(q, ['code', 'createdAt', 'replyBy?'], 'createdAt:desc') }), this.prisma.saleLeaseOffer.count({ where }));
    const units = await this.prisma.saleUnit.findMany({ where: { id: { in: page.items.map((o) => o.unitId) } }, select: { id: true, code: true, leasedTo: true } });
    const today = vnToday();
    return {
      ...page,
      items: page.items.map((o) => ({ ...this.view(o, today), unit: units.find((u) => u.id === o.unitId)?.code ?? '', tenant: units.find((u) => u.id === o.unitId)?.leasedTo ?? '' })),
      canCreate: can(req.auth, 'sale.lease', 'sale.deal'),
    };
  }

  @Get(':id')
  @Need('sale.view')
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const o = await this.find(id);
    const unit = await this.prisma.saleUnit.findUniqueOrThrow({ where: { id: o.unitId }, select: { code: true, kind: true, status: true, group: true, leasedTo: true } });
    const lease = await this.prisma.saleLease.findUniqueOrThrow({ where: { id: o.leaseId }, select: { id: true, code: true, tenantName: true, tenantPhone: true, legacy: true, saleClause: true } });
    const open = o.status === 'OPEN';
    return {
      ...this.view(o, vnToday()), unit, lease, facts: await this.facts(o.leaseId, o.unitId),
      can: {
        review: open && can(req.auth, 'sale.lease'), offer: open && !!o.reviewAt && !o.reply && can(req.auth, 'sale.deal'), reply: open && !!o.sentOn && !o.reply && can(req.auth, 'sale.deal'),
        viewing: open && can(req.auth, 'sale.lease'), plan: open && can(req.auth, 'sale.launch'), reconcile: open && !!o.planAt && can(req.auth, 'sale.confirm'), cancel: open && can(req.auth, 'sale.lease', 'sale.deal'),
      },
    };
  }

  @Post()
  @Need('sale.lease', 'sale.deal')
  async create(@Body(body(CreateDto)) dto: CreateDto, @Req() req: AuthedRequest) {
    const line = await this.prisma.saleLeaseLine.findFirst({ where: { unitId: dto.unitId, endedOn: null, lease: { status: { in: ['ACTIVE', 'SIGNED'] } } }, include: { lease: { select: { id: true, projectCode: true } } } });
    if (!line) throw new ConflictException('Căn không có hợp đồng thuê đang hiệu lực.');
    if (await this.prisma.saleLeaseOffer.count({ where: { unitId: dto.unitId, status: 'OPEN' } })) throw new ConflictException('Căn đã có hồ sơ bán căn đang thuê đang mở.');
    const o = await this.prisma.saleLeaseOffer.create({ data: { code: await nextCode(this.prisma.saleLeaseOffer, 'BCT'), projectCode: line.lease.projectCode, unitId: dto.unitId, leaseId: line.lease.id, createdById: req.auth.sub } });
    await this.notifications.notify((await holdersOf(this.prisma, BAN_LEASE)).filter((u) => u !== req.auth.sub), { title: `Rà soát hợp đồng thuê để bán căn: ${o.code}`, body: 'Lập phiếu rà soát trong 3 ngày.', link: this.link(o.id) });
    return this.get(o.id, req);
  }

  @Delete(':id')
  @Need('sale.lease', 'sale.deal')
  async cancel(@Param('id', ParseUUIDPipe) id: string) {
    const o = await this.open(id);
    if (o.reconcile) throw new ConflictException('Đã đối chiếu tiền, không hủy được.');
    await this.prisma.saleLeaseOffer.update({ where: { id }, data: { status: 'CANCELLED' } });
    return { ok: true };
  }

  /** Step 1: remaining term, rent, deposit, payments and whether the lease has the sale clause, with the lease manager's note. */
  @Post(':id/review')
  @Need('sale.lease')
  async review(@Param('id', ParseUUIDPipe) id: string, @Body(body(ReviewDto)) dto: ReviewDto, @Req() req: AuthedRequest) {
    const o = await this.open(id);
    const f = await this.facts(o.leaseId, o.unitId);
    const text = [`Thời hạn còn lại: ${f.monthsLeft === null ? 'chưa rõ ngày hết hạn' : `${f.monthsLeft} tháng (đến ${vnDate(f.toOn)})`}`, `Giá thuê: ${money(BigInt(f.rent))}/tháng`, `Tiền cọc: ${money(BigInt(f.deposit))}`,
      `Tình trạng thanh toán: ${BigInt(f.owed) > 0n ? `còn nợ ${money(BigInt(f.owed))}` : 'không nợ'}`, `Điều khoản bán: ${f.saleClause ? 'có' : 'không có (hợp đồng cũ)'}`, dto.note].filter(Boolean).join('\n');
    await this.prisma.saleLeaseOffer.update({ where: { id }, data: { review: text, reviewAt: new Date(), reviewById: req.auth.sub } });
    return this.get(id, req);
  }

  /** Step 2 printed: the offer letter to the tenant once the price and reply date are set. */
  @Get(':id/letter')
  @Need('sale.view')
  async letter(@Param('id', ParseUUIDPipe) id: string) {
    const o = await this.prisma.saleLeaseOffer.findUnique({ where: { id } });
    if (!o) throw new NotFoundException('Không tìm thấy hồ sơ chào bán.');
    if (!o.sentOn || !o.replyBy || o.price === null) throw new ConflictException('Ghi giá chào và hạn trả lời trước khi in thư.');
    const [l, u] = await Promise.all([
      this.prisma.saleLease.findUniqueOrThrow({ where: { id: o.leaseId }, select: { code: true, tenantName: true, tenantAddress: true } }),
      this.prisma.saleUnit.findUniqueOrThrow({ where: { id: o.unitId }, select: { code: true, kind: true, floorArea: true } }),
    ]);
    return {
      title: `Thư chào bán ${o.code}`,
      body: [
        'THƯ CHÀO BÁN SẢN PHẨM CHO NGƯỜI ĐANG THUÊ', '', `Số: ${o.code}`, `Ngày: ${vnDate(day(o.sentOn))}`, `Kính gửi: ${l.tenantName}`, `Địa chỉ: ${l.tenantAddress || '—'}`, '',
        `Căn cứ hợp đồng thuê số ${l.code}, Ban Dự án Kinh doanh trân trọng mời Quý khách mua sản phẩm đang thuê trước khi chào bán ra thị trường:`, '',
        `Sản phẩm: ${u.kind} ${u.code}${u.floorArea ? `, diện tích ${Number(u.floorArea)} m²` : ''}`, `Giá chào bán: ${money(big(o.price))}`, ...(o.perk ? [`Ưu đãi dành cho người đang thuê: ${o.perk}`] : []), '',
        `Đề nghị Quý khách trả lời trước ngày ${vnDate(day(o.replyBy))}. Quá thời hạn trên mà chưa nhận được trả lời, Ban sẽ chào bán sản phẩm kèm hợp đồng thuê hiện hành; quyền và nghĩa vụ của Quý khách theo hợp đồng thuê được giữ nguyên.`,
        '', 'GIÁM ĐỐC BAN DỰ ÁN KINH DOANH',
      ].join('\n'),
    };
  }

  /** Step 2: the offer letter to the tenant, with the price, the perk and the reply date. */
  @Post(':id/offer')
  @Need('sale.deal')
  async offer(@Param('id', ParseUUIDPipe) id: string, @Body(body(OfferDto)) dto: OfferDto, @Req() req: AuthedRequest) {
    const o = await this.open(id);
    if (!o.reviewAt) throw new ConflictException('Chưa có phiếu rà soát hợp đồng thuê.');
    if (o.reply) throw new ConflictException('Người thuê đã trả lời.');
    if (dto.replyBy < dto.sentOn) throw new BadRequestException('Hạn trả lời phải từ ngày gửi thư.');
    await this.prisma.saleLeaseOffer.update({ where: { id }, data: { price: dto.price, perk: dto.perk ?? '', sentOn: new Date(dto.sentOn), replyBy: new Date(dto.replyBy) } });
    return this.get(id, req);
  }

  /** Step 3: either way the unit goes on sale with its lease; a refusal or silence puts it in group B, a yes keeps group A. */
  @Post(':id/reply')
  @Need('sale.deal')
  async reply(@Param('id', ParseUUIDPipe) id: string, @Body(body(ReplyDto)) dto: ReplyDto, @Req() req: AuthedRequest) {
    const o = await this.open(id);
    if (!o.sentOn || !o.replyBy) throw new ConflictException('Chưa gửi thư chào bán.');
    if (o.reply) throw new ConflictException('Đã ghi trả lời.');
    if (dto.reply === 'NONE' && vnToday() <= day(o.replyBy)!) throw new ConflictException(`Chưa hết hạn trả lời (${vnDate(day(o.replyBy))}).`);
    if (dto.replyOn > vnToday()) throw new BadRequestException('Ngày trả lời không được sau hôm nay.');
    await this.prisma.$transaction([
      this.prisma.saleLeaseOffer.update({ where: { id }, data: { reply: dto.reply, replyOn: new Date(dto.replyOn) } }),
      this.prisma.saleUnit.update({ where: { id: o.unitId }, data: { group: dto.reply === 'ACCEPT' ? 'A' : 'B' } }),
      this.prisma.saleUnit.updateMany({ where: { id: o.unitId, status: 'LEASED' }, data: { status: 'AVAILABLE' } }),
    ]);
    return this.get(id, req);
  }

  /** Step 4: no visit before the tenant has been told the project's notice days ahead. */
  @Post(':id/viewings')
  @Need('sale.lease')
  async viewing(@Param('id', ParseUUIDPipe) id: string, @Body(body(ViewingDto)) dto: ViewingDto, @Req() req: AuthedRequest) {
    const o = await this.open(id);
    const rules = rulesOf((await settingOf(this.prisma, o.projectCode)).leaseRules, LEASE_RULES);
    if (addDays(dto.noticedOn, rules.viewNoticeDays) > dto.at) throw new BadRequestException(`Báo người thuê trước tối thiểu ${rules.viewNoticeDays} ngày.`);
    await this.prisma.saleLeaseOffer.update({ where: { id }, data: { viewings: [...(o.viewings as Viewing[]), { at: dto.at, noticedOn: dto.noticedOn, note: dto.note ?? '' }] } });
    return this.get(id, req);
  }

  /** Step 5, Pháp chế: a lease without the sale clause is sold with it, unless the tenant agreed in writing to end it. */
  @Post(':id/plan')
  @Need('sale.launch')
  async plan(@Param('id', ParseUUIDPipe) id: string, @Body(body(PlanDto)) dto: PlanDto, @Req() req: AuthedRequest) {
    const o = await this.open(id);
    const lease = await this.prisma.saleLease.findUniqueOrThrow({ where: { id: o.leaseId }, select: { saleClause: true } });
    if (dto.plan === 'LIQUIDATE' && !lease.saleClause && !dto.tenantAgreed) throw new ConflictException('Hợp đồng thuê cũ không có điều khoản bán: chỉ bán theo phương án người mua kế thừa, trừ khi người thuê đồng ý thanh lý bằng văn bản.');
    await this.prisma.saleLeaseOffer.update({ where: { id }, data: { plan: dto.plan, tenantAgreed: !!dto.tenantAgreed, planNote: dto.note, planAt: new Date(), planById: req.auth.sub } });
    return this.get(id, req);
  }

  /** Step 6, Kế toán Ban: rent and deposit to the transfer day; from then the unit is off the Ban's lease. */
  @Post(':id/reconcile')
  @Need('sale.confirm')
  async reconcile(@Param('id', ParseUUIDPipe) id: string, @Body(body(ReconcileDto)) dto: ReconcileDto, @Req() req: AuthedRequest) {
    const o = await this.open(id);
    if (!o.planAt) throw new ConflictException('Pháp chế chưa xác nhận phương án xử lý hợp đồng thuê.');
    const f = await this.facts(o.leaseId, o.unitId);
    if (dto.toBuyer + dto.refund + dto.offset > Number(f.deposit)) throw new BadRequestException(`Chuyển chủ mới, hoàn và đối trừ không vượt tiền cọc ${money(BigInt(f.deposit))}.`);
    await this.prisma.$transaction([
      this.prisma.saleLeaseOffer.update({ where: { id }, data: { status: 'DONE', reconcile: { ...dto, deposit: f.deposit, byId: req.auth.sub, at: new Date().toISOString() } } }),
      this.prisma.saleLeaseLine.updateMany({ where: { leaseId: o.leaseId, unitId: o.unitId, endedOn: null }, data: { endedOn: new Date(dto.transferOn) } }),
      this.prisma.saleUnit.update({ where: { id: o.unitId }, data: { leasedTo: '' } }),
    ]);
    await refillPeriods(this.prisma, o.leaseId);
    if (!(await this.prisma.saleLeaseLine.count({ where: { leaseId: o.leaseId, endedOn: null } }))) await this.prisma.saleLease.update({ where: { id: o.leaseId }, data: { status: 'ENDED' } });
    return this.get(id, req);
  }

  private async facts(leaseId: string, unitId: string) {
    const lease = await this.prisma.saleLease.findUniqueOrThrow({ where: { id: leaseId }, include: { lines: true, periods: { where: { paidOn: null, dueOn: { lt: new Date(vnToday()) } } } } });
    const line = lease.lines.find((x) => x.unitId === unitId);
    const total = lease.lines.filter((x) => !x.endedOn).reduce((s, x) => s + big(x.rent), 0n);
    const owed = lease.periods.reduce((s, p) => s + big(p.amount) - big(p.paidAmount), 0n);
    // A unit's share of the lease's arrears, by its rent.
    const share = total > 0n && line ? (owed * big(line.rent)) / total : 0n;
    return {
      toOn: day(lease.toOn), monthsLeft: lease.toOn ? monthsBetween(vnToday(), day(lease.toOn)!) : null, rent: (line ? big(line.rent) : 0n).toString(), deposit: (line ? big(line.deposit) : 0n).toString(),
      owed: share.toString(), saleClause: lease.saleClause,
    };
  }

  private link = (id: string) => `/cho-thue?tab=offers&id=${id}`;

  private async find(id: string) {
    const o = await this.prisma.saleLeaseOffer.findUnique({ where: { id } });
    if (!o) throw new NotFoundException('Không tìm thấy hồ sơ bán căn đang thuê.');
    return o;
  }

  private async open(id: string) {
    const o = await this.find(id);
    if (o.status !== 'OPEN') throw new ConflictException('Hồ sơ đã đóng.');
    return o;
  }

  private view(o: SaleLeaseOffer, today: string) {
    const step = o.status !== 'OPEN' ? (o.status === 'DONE' ? 'Đã đối chiếu, chuyển giao' : 'Đã hủy') : !o.reviewAt ? 'Chờ rà soát hợp đồng thuê' : !o.sentOn ? 'Chờ gửi thư chào bán' : !o.reply ? 'Chờ người thuê trả lời' : !o.planAt ? 'Chờ Pháp chế xác nhận phương án' : 'Chờ đối chiếu tiền cọc, tiền thuê';
    return {
      ...o, price: o.price?.toString() ?? null, sentOn: day(o.sentOn), replyBy: day(o.replyBy), replyOn: day(o.replyOn), replyLabel: o.reply ? REPLY_LABEL[o.reply] : null, planLabel: o.plan ? PLAN_LABEL[o.plan] : null, step,
      replyLate: o.status === 'OPEN' && !!o.replyBy && !o.reply && day(o.replyBy)! < today,
    };
  }
}

