import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, fold, lines, searchText, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { nextSpendCode } from '../finance/spends.controller';
import type { Prisma, Purchase, PurchaseState } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { nextNumber } from '../common/codes';

const BUYER = 'ops.purchase' as const;
export const PURCHASE_RULE = 'PURCHASE';
const M = 1_000_000;
/** QC-13 Điều 3: up to 50 million one quote is enough; above it three. */
export const ONE_QUOTE = 50 * M;
/** QT-HC-02 SLA from approval to the order: 3 days up to 50 million, 10 days up to 500 million. */
export const orderDays = (amount: number) => (amount <= ONE_QUOTE ? 3 : 10);
export const quotesNeeded = (amount: number) => (amount <= ONE_QUOTE ? 1 : 3);
/** QC-13 Điều 2: requests of one department within this many days are added up to catch a purchase split to stay under a threshold. */
const SPLIT_DAYS = 30;
/** QC-13 Điều 5: a supplier whose average falls below this is left out for 12 months. */
export const SUPPLIER_BAR = 3;
const BAN_DAYS = 365;

class LineDto {
  @Transform(trim) @IsString() @Length(2, 300) item!: string;
  @Transform(trim) @IsString() @Length(1, 30) unit!: string;
  @IsNumber() @Min(0.01) @Max(1_000_000) qty!: number;
  @IsInt() @Min(0) @Max(100_000_000_000) price!: number;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) note?: string;
}

class PurchaseDto {
  @IsOptional() @IsUUID() budgetLineId?: string | null;
  @Transform(lines) @IsString() @Length(5, 2000) reason!: string;
  @IsDateString({ strict: true }) neededBy!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => LineDto) lines!: LineDto[];
}

class SendDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @IsUUID('all', { each: true }) ids!: string[];
  @Transform(trim) @IsString() @Length(2, 60) procureRef!: string;
}

class OrderDto {
  @Transform(trim) @IsString() @Length(2, 60) orderNo!: string;
  @Transform(trim) @IsString() @Length(2, 300) supplier!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) supplierTaxCode?: string;
  @IsInt() @Min(1) @Max(100_000_000_000) amount!: number;
  @IsInt() @Min(1) @Max(20) quotes!: number;
  @IsDateString({ strict: true }) orderedOn!: string;
}

class ReceiveDto {
  @IsDateString({ strict: true }) receivedOn!: string;
  @IsBoolean() ok!: boolean;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}

class RateDto {
  @IsInt() @Min(1) @Max(5) quality!: number;
  @IsInt() @Min(1) @Max(5) delivery!: number;
  @IsInt() @Min(1) @Max(5) price!: number;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) note?: string;
}

const supplierKey = (name: string, taxCode: string) => (taxCode ? `mst:${taxCode}` : `ten:${fold(name)}`);
const avg = (r: { quality: number; delivery: number; price: number }) => (r.quality + r.delivery + r.price) / 3;

/**
 * OP-06 / QT-HC-02, QC-13: an admin purchase. The requester asks with lines and a budget line, the head approves; the
 * office sends approved requests to CTG-PROCURE (several under one reference to pool them), records the order that comes
 * back, the requester (never the buyer) receives it, the office makes the FI-02 spend request and scores the supplier.
 */
@Controller('purchases')
@UseGuards(AccessTokenGuard)
export class PurchaseController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {
    approvals.onApproved(PURCHASE_RULE, async (r) => {
      const id = (r.payload as { id: string }).id;
      const moved = await this.prisma.purchase.updateMany({ where: { id, state: 'PENDING' }, data: { state: 'APPROVED', approvedAt: new Date() } });
      if (!moved.count) throw new ConflictException('Đề nghị mua không còn chờ duyệt.');
      const buyers = await this.notifications.holdersOf('HOME-ADM-03');
      await this.notifications.notify(buyers, { title: `Đề nghị mua đã duyệt: ${r.title}`, body: 'Chuyển sang phòng Mua hàng', link: `/mua-sam/${id}` });
    });
  }

  @Get()
  async list(@Query('q') q: string | undefined, @Req() req: AuthedRequest) {
    await this.catchUp();
    const buyer = can(req.auth, BUYER);
    const all = can(req.auth, BUYER, 'ops.purchase.view');
    const words = fold(q ?? '').split(/\s+/).filter(Boolean);
    const rows = await this.prisma.purchase.findMany({
      where: { AND: [all ? {} : { createdById: req.auth.sub }, ...words.map((w) => ({ search: { contains: w } }))] },
      orderBy: { createdAt: 'desc' },
      take: 1000,
    });
    const names = await this.names(rows.map((r) => r.createdById));
    const today = vnDay(new Date());
    return { canBuy: buyer, canSeeAll: all, rows: rows.map((r) => ({ ...this.view(r), createdBy: names.get(r.createdById) ?? '—', mine: r.createdById === req.auth.sub, late: this.late(r, today) })) };
  }

  /** QC-13 Điều 5: every supplier scored so far, with the date it may be used again when below the bar. */
  @Get('suppliers')
  @Need(BUYER, 'ops.purchase.view')
  async suppliers() {
    const rows = await this.prisma.supplierRating.findMany({ orderBy: { createdAt: 'desc' } });
    const by = new Map<string, typeof rows>();
    for (const r of rows) by.set(supplierKey(r.supplier, r.taxCode), [...(by.get(supplierKey(r.supplier, r.taxCode)) ?? []), r]);
    const today = vnDay(new Date());
    return [...by.values()].map((rs) => {
      const recent = rs.filter((r) => day(r.createdAt)! >= addDays(today, -BAN_DAYS));
      const score = recent.length ? recent.reduce((s, r) => s + avg(r), 0) / recent.length : null;
      return {
        supplier: rs[0]!.supplier, taxCode: rs[0]!.taxCode, orders: rs.length, score: score === null ? null : Math.round(score * 10) / 10,
        quality: rs.reduce((s, r) => s + r.quality, 0) / rs.length, delivery: rs.reduce((s, r) => s + r.delivery, 0) / rs.length, price: rs.reduce((s, r) => s + r.price, 0) / rs.length,
        lastOn: vnDay(rs[0]!.createdAt), bannedUntil: score !== null && score < SUPPLIER_BAR ? addDays(vnDay(rs[0]!.createdAt), BAN_DAYS) : null,
      };
    }).sort((a, b) => a.supplier.localeCompare(b.supplier, 'vi'));
  }

  @Get(':id')
  async one(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.catchUp();
    const p = await this.visible(id, req);
    const [lineRows, budget, rating, names, split] = await Promise.all([
      this.prisma.purchaseLine.findMany({ where: { purchaseId: id }, orderBy: { sortOrder: 'asc' } }),
      p.budgetLineId ? this.prisma.budgetLine.findUnique({ where: { id: p.budgetLineId }, select: { name: true, category: true, departmentCode: true } }) : null,
      this.prisma.supplierRating.findUnique({ where: { purchaseId: id } }),
      this.names([p.createdById, p.sentById, p.orderedById, p.receivedById]),
      this.split(p),
    ]);
    const me = req.auth.sub;
    const buyer = can(req.auth, BUYER);
    const mine = p.createdById === me;
    const spend = p.spendId ? await this.prisma.spendRequest.findUnique({ where: { id: p.spendId }, select: { id: true, code: true, status: true } }) : null;
    return {
      ...this.view(p),
      late: this.late(p, vnDay(new Date())),
      lines: lineRows.map((l) => ({ item: l.item, unit: l.unit, qty: Number(l.qty), price: Number(l.price), note: l.note })),
      budget: budget && `${budget.departmentCode} · ${budget.category} · ${budget.name}`,
      createdBy: names.get(p.createdById) ?? '—', sentBy: p.sentById ? names.get(p.sentById) ?? '—' : null, orderedBy: p.orderedById ? names.get(p.orderedById) ?? '—' : null, receivedBy: p.receivedById ? names.get(p.receivedById) ?? '—' : null,
      quotesNeeded: quotesNeeded(Number(p.orderAmount ?? p.amount)),
      split,
      rating: rating && { quality: rating.quality, delivery: rating.delivery, price: rating.price, note: rating.note },
      spend,
      waiting: p.requestId ? await this.approvals.waitingOn(p.requestId, me, req.auth.positions) : null,
      canAsset: can(req.auth, 'ops.assets'),
      can: {
        edit: mine && p.state === 'DRAFT',
        submit: mine && p.state === 'DRAFT',
        cancel: (mine && ['DRAFT', 'PENDING', 'APPROVED'].includes(p.state)) || (buyer && ['APPROVED', 'SENT'].includes(p.state)),
        send: buyer && p.state === 'APPROVED',
        order: buyer && p.state === 'SENT',
        receive: mine && p.state === 'ORDERED' && p.orderedById !== me,
        bill: buyer && p.state === 'RECEIVED',
        rate: buyer && ['RECEIVED', 'BILLED'].includes(p.state) && !rating,
      },
    };
  }

  @Post()
  async create(@Body(body(PurchaseDto)) dto: PurchaseDto, @Req() req: AuthedRequest) {
    if (!req.auth.positions.length) throw new ForbiddenException('Chỉ người giữ vị trí trong Khối lập đề nghị mua.');
    const seat = await this.prisma.position.findUnique({ where: { code: req.auth.positions[0]! }, select: { department: true } });
    const year = vnDay(new Date()).slice(0, 4);
    const p = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`purchase:${year}`}))`;
      const last = await tx.purchase.findFirst({ where: { code: { startsWith: `MSHC-${year}-` } }, orderBy: { code: 'desc' }, select: { code: true } });
      const code = `MSHC-${year}-${String(nextNumber(last, `MSHC-${year}-`)).padStart(3, '0')}`;
      return tx.purchase.create({ data: { ...this.data(dto, code), code, departmentCode: seat?.department ?? null, createdById: req.auth.sub, lines: { create: this.lines(dto) } } });
    });
    return { id: p.id, code: p.code };
  }

  @Put(':id')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(PurchaseDto)) dto: PurchaseDto, @Req() req: AuthedRequest) {
    const cur = await this.draft(id, req);
    await this.prisma.$transaction([
      this.prisma.purchaseLine.deleteMany({ where: { purchaseId: id } }),
      this.prisma.purchase.update({ where: { id }, data: { ...this.data(dto, cur.code), lines: { create: this.lines(dto) } } }),
    ]);
    return { ok: true };
  }

  @Delete(':id')
  async remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.draft(id, req);
    await this.prisma.purchase.delete({ where: { id } });
    return { ok: true };
  }

  /** Step 1: the head approves the need; a request that, with its department's last 30 days, crosses 50 million says so to the approver. */
  @Post(':id/submit')
  @HttpCode(200)
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const p = await this.draft(id, req);
    const split = await this.split(p);
    const approval = await this.approvals.submit({
      ruleCode: PURCHASE_RULE, docRef: p.code, title: `${p.code} · ${p.reason.split('\n')[0]}${split ? ` (cộng dồn ${SPLIT_DAYS} ngày của bộ phận ${Math.round(split / M)} triệu)` : ''}`.slice(0, 300),
      amount: Number(p.amount), link: `/mua-sam/${id}`, createdById: req.auth.sub, payload: { id },
    });
    await this.prisma.purchase.update({ where: { id }, data: { state: 'PENDING', requestId: approval.id } });
    return { ok: true };
  }

  @Post(':id/cancel')
  @HttpCode(200)
  async cancel(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const p = await this.find(id);
    const mine = p.createdById === req.auth.sub && ['DRAFT', 'PENDING', 'APPROVED'].includes(p.state);
    if (!mine && !(can(req.auth, BUYER) && ['APPROVED', 'SENT'].includes(p.state))) throw new ConflictException('Đề nghị đã có đơn hàng, không huỷ được ở đây.');
    if (p.state === 'PENDING' && p.requestId) await this.approvals.cancel(p.requestId, req.auth.sub);
    await this.prisma.purchase.update({ where: { id }, data: { state: 'CANCELLED' } });
    return { ok: true };
  }

  /** Step 2: approved requests go to CTG-PROCURE; several sent under one reference are pooled into one order there. */
  @Post('send')
  @HttpCode(200)
  @Need(BUYER)
  async send(@Body(body(SendDto)) dto: SendDto, @Req() req: AuthedRequest) {
    const ids = [...new Set(dto.ids)];
    const moved = await this.prisma.purchase.updateMany({ where: { id: { in: ids }, state: 'APPROVED' }, data: { state: 'SENT', procureRef: dto.procureRef, sentAt: new Date(), sentById: req.auth.sub } });
    if (moved.count !== ids.length) throw new ConflictException('Có đề nghị chưa duyệt hoặc đã chuyển; tải lại danh sách.');
    return { sent: moved.count };
  }

  /** Steps 3–4: the order CTG-PROCURE approved, with the quotes QC-13 asks for and a supplier not left out. */
  @Post(':id/order')
  @HttpCode(200)
  @Need(BUYER)
  async order(@Param('id', ParseUUIDPipe) id: string, @Body(body(OrderDto)) dto: OrderDto, @Req() req: AuthedRequest) {
    const p = await this.find(id);
    if (p.state !== 'SENT') throw new ConflictException('Đề nghị chưa chuyển phòng Mua hàng hoặc đã có đơn hàng.');
    const need = quotesNeeded(dto.amount);
    if (dto.quotes < need) throw new BadRequestException(`Đơn hàng trên 50 triệu cần ít nhất ${need} báo giá (Quy chế mua sắm Điều 3).`);
    const ban = (await this.suppliers()).find((s) => s.bannedUntil && s.bannedUntil > vnDay(new Date()) && supplierKey(s.supplier, s.taxCode) === supplierKey(dto.supplier, dto.supplierTaxCode ?? ''));
    if (ban) throw new ConflictException(`${ban.supplier} bị đánh giá dưới chuẩn, chưa được chọn lại trước ${ban.bannedUntil!.split('-').reverse().join('/')}.`);
    const r = await this.prisma.purchase.update({
      where: { id },
      data: { state: 'ORDERED', orderNo: dto.orderNo, supplier: dto.supplier, supplierTaxCode: dto.supplierTaxCode ?? '', orderAmount: dto.amount, quotes: dto.quotes, orderedOn: new Date(dto.orderedOn), orderedById: req.auth.sub, search: searchText(p.code, p.reason, dto.orderNo, dto.supplier, p.procureRef) },
    });
    if (r.createdById !== req.auth.sub) await this.notifications.notify([r.createdById], { title: `Đã đặt hàng ${r.code}: ${dto.supplier}`, body: `Đơn ${dto.orderNo} · nghiệm thu khi nhận hàng`, link: `/mua-sam/${id}` });
    return this.view(r);
  }

  /** Step 4: the requester receives and accepts; the buyer may not (QC-13 Điều 2). A problem goes back to the buyer. */
  @Post(':id/receive')
  @HttpCode(200)
  async receive(@Param('id', ParseUUIDPipe) id: string, @Body(body(ReceiveDto)) dto: ReceiveDto, @Req() req: AuthedRequest) {
    const p = await this.find(id);
    if (p.state !== 'ORDERED') throw new ConflictException('Đề nghị chưa có đơn hàng hoặc đã nghiệm thu.');
    if (p.createdById !== req.auth.sub) throw new ForbiddenException('Người đề nghị nghiệm thu hàng.');
    if (p.orderedById === req.auth.sub) throw new ForbiddenException('Người mua không tự nghiệm thu; nhờ trưởng bộ phận nhận hàng.');
    if (!dto.ok && !dto.note?.trim()) throw new BadRequestException('Ghi rõ hàng thiếu, hỏng hay sai.');
    const note = [p.receiptNote, `${dto.receivedOn.split('-').reverse().join('/')}: ${dto.ok ? 'Đạt' : 'Chưa đạt'}${dto.note ? ` · ${dto.note}` : ''}`].filter(Boolean).join('\n');
    await this.prisma.purchase.update({ where: { id }, data: dto.ok ? { state: 'RECEIVED', receivedOn: new Date(dto.receivedOn), receivedById: req.auth.sub, receiptOk: true, receiptNote: note } : { receiptOk: false, receiptNote: note } });
    if (p.orderedById) await this.notifications.notify([p.orderedById], { title: dto.ok ? `Đã nghiệm thu ${p.code}, lập đề nghị thanh toán` : `Hàng ${p.code} chưa đạt`, body: dto.note || undefined, link: `/mua-sam/${id}` });
    return { ok: true };
  }

  /** Step 5: the FI-02 spend request, drafted from the order for the office to attach the invoice and submit. */
  @Post(':id/bill')
  @HttpCode(200)
  @Need(BUYER)
  async bill(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const p = await this.find(id);
    if (p.state !== 'RECEIVED') throw new ConflictException('Chỉ lập đề nghị thanh toán khi hàng đã nghiệm thu.');
    const code = await nextSpendCode(this.prisma);
    const purpose = `Thanh toán đơn hàng ${p.orderNo} (${p.code}): ${p.reason.split('\n')[0]}`.slice(0, 2000);
    const spend = await this.prisma.$transaction(async (tx) => {
      const s = await tx.spendRequest.create({
        data: { code, kind: 'EXPENSE', budgetLineId: p.budgetLineId, payee: p.supplier, purpose, amount: p.orderAmount ?? p.amount, dueOn: new Date(addDays(vnDay(new Date()), 7)), createdById: req.auth.sub, search: searchText(code, p.supplier, purpose) },
      });
      const moved = await tx.purchase.updateMany({ where: { id, state: 'RECEIVED' }, data: { state: 'BILLED', spendId: s.id } });
      if (!moved.count) throw new ConflictException('Đề nghị vừa được người khác xử lý, hãy tải lại.');
      return s;
    });
    return { spendId: spend.id, code: spend.code };
  }

  @Post(':id/rate')
  @HttpCode(200)
  @Need(BUYER)
  async rate(@Param('id', ParseUUIDPipe) id: string, @Body(body(RateDto)) dto: RateDto, @Req() req: AuthedRequest) {
    const p = await this.find(id);
    if (!['RECEIVED', 'BILLED'].includes(p.state)) throw new ConflictException('Đánh giá nhà cung cấp sau khi nhận hàng.');
    if (await this.prisma.supplierRating.findUnique({ where: { purchaseId: id } })) throw new ConflictException('Đơn hàng này đã đánh giá.');
    await this.prisma.supplierRating.create({ data: { purchaseId: id, supplier: p.supplier, taxCode: p.supplierTaxCode, quality: dto.quality, delivery: dto.delivery, price: dto.price, note: dto.note ?? '', byId: req.auth.sub } });
    return { ok: true, belowBar: avg(dto) < SUPPLIER_BAR };
  }

  /** A request rejected or withdrawn in the approvals screen goes back to its maker as a draft. */
  private async catchUp() {
    const pending = await this.prisma.purchase.findMany({ where: { state: 'PENDING', requestId: { not: null } }, select: { id: true, requestId: true } });
    const moved = await lapsed(this.prisma, pending.map((p) => p.requestId));
    const back = pending.filter((p) => moved.has(p.requestId!)).map((p) => p.id);
    if (back.length) await this.prisma.purchase.updateMany({ where: { id: { in: back } }, data: { state: 'DRAFT' } });
  }

  /** What the department asked for in the last 30 days with this one, when that crosses the one-quote threshold this one stays under. */
  private async split(p: Purchase): Promise<number | null> {
    if (!p.departmentCode || Number(p.amount) > ONE_QUOTE || !['DRAFT', 'PENDING'].includes(p.state)) return null;
    const since = new Date(addDays(vnDay(new Date()), -SPLIT_DAYS));
    const others = await this.prisma.purchase.aggregate({ where: { id: { not: p.id }, departmentCode: p.departmentCode, createdAt: { gte: since }, state: { notIn: ['DRAFT', 'CANCELLED'] } }, _sum: { amount: true } });
    const total = Number(others._sum.amount ?? 0) + Number(p.amount);
    return total > ONE_QUOTE ? total : null;
  }

  private late(p: Purchase, today: string) {
    if (['APPROVED', 'SENT'].includes(p.state) && p.approvedAt) return addDays(day(p.approvedAt)!, orderDays(Number(p.amount))) < today;
    if (p.state === 'ORDERED') return day(p.neededBy)! < today;
    return false;
  }

  private async visible(id: string, req: AuthedRequest) {
    const p = await this.find(id);
    if (p.createdById === req.auth.sub || can(req.auth, BUYER, 'ops.purchase.view')) return p;
    // The approver reads what they are asked to approve.
    if (p.requestId && (await this.prisma.approvalStep.count({ where: { requestId: p.requestId, positionCode: { in: req.auth.positions } } }))) return p;
    throw new NotFoundException('Không tìm thấy đề nghị mua.');
  }

  private async draft(id: string, req: AuthedRequest) {
    const p = await this.find(id);
    if (p.createdById !== req.auth.sub) throw new ForbiddenException('Chỉ người lập sửa đề nghị này.');
    if (p.state !== 'DRAFT') throw new ConflictException('Đề nghị đã trình, không sửa được.');
    return p;
  }

  private async find(id: string) {
    const p = await this.prisma.purchase.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('Không tìm thấy đề nghị mua.');
    return p;
  }

  private data(dto: PurchaseDto, code: string): Omit<Prisma.PurchaseUncheckedCreateInput, 'code' | 'createdById'> {
    const amount = dto.lines.reduce((s, l) => s + Math.round(l.qty * l.price), 0);
    return { budgetLineId: dto.budgetLineId || null, reason: dto.reason, neededBy: new Date(dto.neededBy), amount, search: searchText(code, dto.reason, ...dto.lines.map((l) => l.item)) };
  }

  private lines(dto: PurchaseDto) {
    return dto.lines.map((l, i) => ({ item: l.item, unit: l.unit, qty: l.qty, price: l.price, note: l.note ?? '', sortOrder: i }));
  }

  private view(p: Purchase) {
    return {
      id: p.id, code: p.code, departmentCode: p.departmentCode, budgetLineId: p.budgetLineId, reason: p.reason, neededBy: day(p.neededBy)!, amount: Number(p.amount), state: p.state as PurchaseState,
      requestId: p.requestId, approvedAt: p.approvedAt, procureRef: p.procureRef, sentAt: p.sentAt, orderNo: p.orderNo, supplier: p.supplier, supplierTaxCode: p.supplierTaxCode,
      orderAmount: p.orderAmount === null ? null : Number(p.orderAmount), quotes: p.quotes, orderedOn: day(p.orderedOn), receivedOn: day(p.receivedOn), receiptOk: p.receiptOk, receiptNote: p.receiptNote,
      spendId: p.spendId, createdAt: p.createdAt,
    };
  }

  private async names(ids: (string | null)[]) {
    const set = [...new Set(ids.filter((x): x is string => !!x))];
    return new Map((await this.prisma.user.findMany({ where: { id: { in: set } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
  }
}
