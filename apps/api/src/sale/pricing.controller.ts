import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import type { AuthedRequest } from '../auth/auth.guard';
import type { SalePolicy, SalePolicyKind, SalePriceList } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { liveNotice } from './notices.controller';
import { assertSameUnit, BAN_RULE, costsOf, isBan } from './ban';
import { big } from './common';

export const PRICE_RULE = 'SALE_PRICE';
/** SELLER_SOURCE keys of a booking; kept here so the booking screen and the policy agree on «Đối tượng áp dụng». */
export const SELLER_TYPES = ['DIRECT', 'REFERRAL', 'CTV', 'STAFF', 'AGENCY'] as const;

/** BR-KD-23: a policy serves a booking only when its seller source is ticked and, when partners are named, the partner is one. */
export function servesSeller(list: Pick<SalePriceList, 'sellerTypes' | 'sellerIds'>, source: string, agentId: string | null) {
  return list.sellerTypes.includes(source) && (!list.sellerIds.length || (!!agentId && list.sellerIds.includes(agentId)));
}

/** The policy fields both the new-round dialog and the header form send. */
class PolicyHead {
  @IsOptional() @IsIn(['SALE', 'LEASE']) kind?: 'SALE' | 'LEASE';
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) docNo?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20000) content?: string;
  @IsOptional() @IsArray() @IsIn(SELLER_TYPES, { each: true }) sellerTypes?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(200) @IsUUID('all', { each: true }) sellerIds?: string[];
  @IsOptional() @IsObject() rentTerms?: Record<string, unknown>;
}

class ListDto extends PolicyHead {
  @IsString() @Length(1, 20) projectCode!: string;
  @Transform(trim) @IsString() @Length(2, 200) name!: string;
  @IsOptional() @IsDateString({ strict: true }) effectiveFrom?: string | null;
  @IsOptional() @IsDateString({ strict: true }) effectiveTo?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) note?: string;
  /** LAST: the newest round's prices; LIST: the units' list price. */
  @IsOptional() @IsIn(['LAST', 'LIST']) prices?: 'LAST' | 'LIST';
  @IsOptional() @IsBoolean() copyPolicies?: boolean;
}

class HeaderDto extends PolicyHead {
  @Transform(trim) @IsString() @Length(2, 200) name!: string;
  @IsOptional() @IsDateString({ strict: true }) effectiveFrom?: string | null;
  @IsOptional() @IsDateString({ strict: true }) effectiveTo?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) note?: string;
}

class ItemDto {
  @IsUUID() unitId!: string;
  @IsInt() @Min(1) @Max(1_000_000_000_000) price!: number;
  @IsNumber() @Min(0) @Max(20) vatRate!: number;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000_000_000) deposit?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(1_000_000_000_000) floorPrice?: number | null;
  /** Their «Giá trị hoàn thiện» of the unit under this policy; null clears it. */
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000_000_000) finishValue?: number | null;
}

class ItemsDto {
  @IsArray() @ArrayMaxSize(3000) @ValidateNested({ each: true }) @Type(() => ItemDto) items!: ItemDto[];
}

class AdjustDto {
  @IsNumber() @Min(-50) @Max(100) percent!: number;
  @IsOptional() @IsString() @Length(0, 80) block?: string;
  @IsOptional() @IsString() @Length(0, 40) kind?: string;
}

class Step {
  @Transform(trim) @IsString() @Length(1, 200) title!: string;
  @IsNumber() @Min(0) @Max(100) percent!: number;
  /** A row by amount instead of percent: whole đồng, taken before the percent rows share the rest. */
  @IsOptional() @IsInt() @Min(1) @Max(1_000_000_000_000) amount?: number | null;
  /** Null on an event row until the event's notice dates it. */
  @IsOptional() @IsInt() @Min(0) @Max(3650) days!: number | null;
  /** An event row: due some days after the hand-over or certificate notice, which re-dates it (handover-notices). */
  @IsOptional() @IsIn(['HANDOVER', 'GCN']) event?: 'HANDOVER' | 'GCN' | null;
}

class PolicyDto {
  @IsIn(['DISCOUNT', 'PAYMENT_PLAN', 'GIFT']) kind!: SalePolicyKind;
  @Transform(trim) @IsString() @Length(2, 200) name!: string;
  @IsOptional() @IsNumber() @Min(0) @Max(50) percent?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000_000) amount?: number | null;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => Step) plan?: Step[];
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) gift?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) condition?: string;
}

const num = (v: { toString(): string } | null | undefined) => (v === null || v === undefined ? null : Number(v));
const nameKey = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
const policyView = (p: SalePolicy) => ({ ...p, percent: num(p.percent), amount: num(p.amount), warning: p.kind === 'PAYMENT_PLAN' ? planGap(p.plan as unknown as PlanRow[]) : null });
const EVENT_WORD = { HANDOVER: /b[àa]n\s*giao/i, GCN: /gi[ấa]y\s*ch[ứu]ng\s*nh[ậa]n|\bGCN\b/i };
/** The hand-over and GCN notices find their rows by these words (handover-notices EVENT), so an event row always carries them. */
const eventTitle = (s: Step) => (!s.event || EVENT_WORD[s.event].test(s.title) ? s.title
  : `${s.title} (trong ${s.days ?? 0} ngày kể từ ngày thông báo ${s.event === 'GCN' ? 'bàn giao giấy chứng nhận' : 'bàn giao'})`);
const headOf = (l: SalePriceList) => ({ kind: l.kind, docNo: l.docNo, content: l.content, sellerTypes: l.sellerTypes, sellerIds: l.sellerIds, rentTerms: l.rentTerms, rolledAt: l.rolledAt });
const headData = (dto: PolicyHead) => ({
  ...(dto.kind && { kind: dto.kind }), ...(dto.docNo !== undefined && { docNo: dto.docNo }), ...(dto.content !== undefined && { content: dto.content }),
  ...(dto.sellerTypes && { sellerTypes: dto.sellerTypes }), ...(dto.sellerIds && { sellerIds: dto.sellerIds }), ...(dto.rentTerms && { rentTerms: dto.rentTerms as object }),
});

type PlanRow = { title: string; percent: number; amount?: number | null; days: number | null; event?: string | null };

/** BR-KD-21 / AC-KD-07: the percent rows short of or over 100 %, worded as theirs; null when they add up. */
export function planGap(plan: PlanRow[], label = 'Tiến độ thu tiền') {
  const rows = plan.filter((x) => !x.amount);
  if (!rows.length) return null;
  const sum = Math.round(rows.reduce((s, x) => s + x.percent, 0) * 100) / 100;
  if (sum === 100) return null;
  const f = (v: number) => String(v).replace('.', ',');
  return `${label}: tổng tỷ lệ các đợt đang ${f(sum)}% — cần điều chỉnh ${sum > 100 ? 'giảm' : 'tăng'} ${f(Math.round(Math.abs(100 - sum) * 100) / 100)}% để đủ 100%`;
}

/** Each row has a share, rows after signing keep the order of their days; the 100 % is only checked on submit. */
export function checkPlan(plan: PlanRow[]) {
  if (!plan.length) throw new BadRequestException('Tiến độ thanh toán cần ít nhất một đợt.');
  plan.forEach((x, i) => { if (!x.amount && !(x.percent > 0)) throw new BadRequestException(`Tiến độ thu tiền đợt ${i + 1}: nhập tỷ lệ % (lớn hơn 0) hoặc số tiền.`); });
  const dated = plan.filter((x) => !x.event);
  for (let i = 1; i < dated.length; i++) if ((dated[i]!.days ?? 0) < (dated[i - 1]!.days ?? 0)) throw new BadRequestException(`Tiến độ thu tiền: «${dated[i]!.title}» có hạn sớm hơn đợt trước.`);
}

/**
 * SL-01 «bảng giá theo đợt»: each round is a price list with its discounts, payment plans and gifts. It is approved as
 * one document on SALE_PRICE (Quy chế tài chính Điều 12: FIN-01 and Pháp chế check, the board approves). Approval puts
 * it in force, retires the previous round, and moves the units' list price.
 */
@Controller('sale')
export class SalePricingController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {
    const approved = async (r: { id: string }) => {
      const list = await this.prisma.salePriceList.findFirst({ where: { approvalRequestId: r.id, status: 'IN_APPROVAL' }, include: { items: true } });
      if (!list) return;
      const today = vnDay(new Date());
      const from = day(list.effectiveFrom) ?? today;
      await this.prisma.$transaction([
        this.prisma.salePriceList.updateMany({ where: { projectCode: list.projectCode, status: 'ACTIVE' }, data: { status: 'RETIRED', effectiveTo: new Date(addDays(from, -1)) } }),
        this.prisma.salePriceList.update({ where: { id: list.id }, data: { status: 'ACTIVE', effectiveFrom: new Date(from) } }),
        ...list.items.map((i) => this.prisma.saleUnit.update({ where: { id: i.unitId }, data: { listPrice: i.price } })),
      ]);
      // BR-KD-26 / AC-KD-08: in force today, it moves the open bookings and draft contracts of its units at once.
      if (from <= today) await this.roll(list.id);
      await this.notifications.notify([list.createdById], { title: `Bảng giá ${list.name} đã được duyệt`, body: 'Bảng giá và chính sách đã có hiệu lực.', link: `/bang-gia?id=${list.id}` });
    };
    approvals.onApproved(PRICE_RULE, approved);
    approvals.onApproved(BAN_RULE.price, approved);
  }

  @Get('price-lists')
  @Need('sale.view')
  async lists(@Query('project') project: string | undefined, @Req() req: AuthedRequest) {
    // No project: every project's policies, newest first, as the old KD app lists them.
    if (project) await this.catchUp(project);
    const lists = await this.prisma.salePriceList.findMany({ where: project ? { projectCode: project } : {}, orderBy: project ? { version: 'desc' } : [{ createdAt: 'desc' }, { version: 'desc' }], include: { _count: { select: { items: true } }, policies: { orderBy: { sortOrder: 'asc' } } } });
    const totals = await this.prisma.salePriceItem.groupBy({ by: ['priceListId'], where: { priceListId: { in: lists.map((l) => l.id) } }, _sum: { price: true } });
    const units = project ? await this.prisma.saleUnit.count({ where: { projectCode: project } }) : 0;
    // Their «Chính sách bán hàng / cho thuê» lists rent policies too; ours live in Cho thuê › Bảng giá thuê and show here read-only.
    const leases = await this.prisma.saleLeasePrice.findMany({ where: project ? { projectCode: project } : {}, orderBy: { createdAt: 'desc' } });
    const quarterStart = (q: string) => { const m = /^(\d{4})-Q([1-4])$/.exec(q); return m ? `${m[1]}-${String((Number(m[2]) - 1) * 3 + 1).padStart(2, '0')}-01` : null; };
    return {
      canEdit: can(req.auth, 'sale.products'), units,
      items: [...lists.map((l) => ({
        id: l.id, projectCode: l.projectCode, code: l.code, name: l.name, version: l.version, status: l.status, effectiveFrom: day(l.effectiveFrom), effectiveTo: day(l.effectiveTo), note: l.note,
        approvalRequestId: l.approvalRequestId, count: l._count.items, total: (totals.find((t) => t.priceListId === l.id)?._sum.price ?? 0).toString(), ...headOf(l),
        policies: l.policies.map(policyView),
      })), ...leases.map((p) => ({
        id: p.id, lease: true, projectCode: p.projectCode, code: p.code, name: p.note.replace(/^Theo /, '') || `Bảng giá thuê ${p.quarter}`, version: 1, status: p.status,
        effectiveFrom: quarterStart(p.quarter), effectiveTo: null, note: '', approvalRequestId: p.approvalRequestId, count: (p.lines as unknown[]).length, total: '0',
        kind: 'LEASE', docNo: '', content: '', sellerTypes: [], sellerIds: [], rentTerms: {}, policies: [],
      }))],
    };
  }

  @Get('price-lists/:id')
  @Need('sale.view')
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const l = await this.list(id);
    await this.catchUp(l.projectCode);
    const fresh = await this.list(id);
    const [units, items, policies] = await Promise.all([
      this.prisma.saleUnit.findMany({ where: { projectCode: l.projectCode }, orderBy: [{ block: 'asc' }, { floor: 'asc' }, { code: 'asc' }] }),
      this.prisma.salePriceItem.findMany({ where: { priceListId: id } }),
      this.prisma.salePolicy.findMany({ where: { priceListId: id }, orderBy: { sortOrder: 'asc' } }),
    ]);
    const at = new Map(items.map((i) => [i.unitId, i]));
    const ban = await isBan(this.prisma, l.projectCode);
    const seeCost = ban && can(req.auth, 'sale.cost', 'sale.cost.view');
    const costs = seeCost ? await costsOf(this.prisma, units.map((u) => u.id)) : new Map<string, bigint>();
    return {
      ban, seeCost,
      id: fresh.id, code: fresh.code, name: fresh.name, version: fresh.version, status: fresh.status, projectCode: fresh.projectCode,
      effectiveFrom: day(fresh.effectiveFrom), effectiveTo: day(fresh.effectiveTo), note: fresh.note, approvalRequestId: fresh.approvalRequestId, ...headOf(fresh),
      canEdit: fresh.status === 'DRAFT' && can(req.auth, 'sale.products'), canManage: can(req.auth, 'sale.products'),
      rows: units.map((u) => {
        const i = at.get(u.id);
        const area = num(u.floorArea) ?? num(u.landArea);
        return {
          unitId: u.id, code: u.code, block: u.block, floor: u.floor, kind: u.kind, area, direction: u.direction, status: u.status,
          price: i ? Number(i.price) : null, vatRate: i ? Number(i.vatRate) : 10, deposit: num(i?.deposit), perM2: i && area ? Math.round(Number(i.price) / area) : null,
          floorPrice: num(i?.floor), group: u.group, finishValue: num(i?.finishValue), position: u.position ?? '',
          ...(seeCost && { cost: costs.has(u.id) ? Number(costs.get(u.id)) : null, belowCost: !!i && costs.has(u.id) && big(i.floor ?? i.price) < costs.get(u.id)! }),
        };
      }),
      policies: policies.map(policyView),
    };
  }

  /** A new round starts from the newest round's prices and policies unless asked otherwise; the first one from the units' list price. */
  @Post('price-lists')
  @Need('sale.products')
  async create(@Body(body(ListDto)) dto: ListDto, @Req() req: AuthedRequest) {
    if (!(await this.prisma.project.findUnique({ where: { code: dto.projectCode } }))) throw new NotFoundException('Không có dự án này.');
    await assertSameUnit(this.prisma, req.auth, dto.projectCode);
    if (await this.prisma.salePriceList.count({ where: { projectCode: dto.projectCode, status: { in: ['DRAFT', 'IN_APPROVAL'] } } })) throw new ConflictException('Dự án đang có một bảng giá chưa duyệt; hoàn tất bảng đó trước.');
    this.checkDates(dto.effectiveFrom, dto.effectiveTo);
    const last = await this.prisma.salePriceList.findFirst({ where: { projectCode: dto.projectCode }, orderBy: { version: 'desc' }, include: { items: true, policies: true } });
    const version = (last?.version ?? 0) + 1;
    const items = last?.items.length && dto.prices !== 'LIST'
      ? last.items.map((i) => ({ unitId: i.unitId, price: i.price, vatRate: i.vatRate, deposit: i.deposit, floor: i.floor, total: i.total, maintFee: i.maintFee, finishValue: i.finishValue }))
      : (await this.prisma.saleUnit.findMany({ where: { projectCode: dto.projectCode, listPrice: { not: null } } })).map((u) => ({ unitId: u.id, price: u.listPrice!, vatRate: 10, deposit: null }));
    return this.prisma.salePriceList.create({
      data: {
        projectCode: dto.projectCode, code: `BG-${dto.projectCode}-${String(version).padStart(2, '0')}`, name: dto.name, version,
        effectiveFrom: dto.effectiveFrom ? new Date(dto.effectiveFrom) : null, effectiveTo: dto.effectiveTo ? new Date(dto.effectiveTo) : null, note: dto.note ?? '', createdById: req.auth.sub, ...headData(dto),
        items: { create: items },
        policies: { create: (dto.copyPolicies === false ? [] : last?.policies ?? []).map(({ kind, name, percent, amount, plan, gift, condition, sortOrder, unitIds }) => ({ kind, name, percent, amount, plan: plan ?? [], gift, condition, sortOrder, unitIds })) },
      },
    });
  }

  @Put('price-lists/:id')
  @Need('sale.products')
  async header(@Param('id', ParseUUIDPipe) id: string, @Body(body(HeaderDto)) dto: HeaderDto) {
    await this.draft(id);
    this.checkDates(dto.effectiveFrom, dto.effectiveTo);
    if (dto.sellerTypes && !dto.sellerTypes.length) throw new BadRequestException('Tích ít nhất một đối tượng áp dụng.');
    return this.prisma.salePriceList.update({ where: { id }, data: { name: dto.name, effectiveFrom: dto.effectiveFrom ? new Date(dto.effectiveFrom) : null, effectiveTo: dto.effectiveTo ? new Date(dto.effectiveTo) : null, note: dto.note ?? '', ...headData(dto) } });
  }

  @Delete('price-lists/:id')
  @Need('sale.products')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.draft(id);
    await this.prisma.salePriceList.delete({ where: { id } });
    return { ok: true };
  }

  @Put('price-lists/:id/items')
  @Need('sale.products')
  async items(@Param('id', ParseUUIDPipe) id: string, @Body(body(ItemsDto)) dto: ItemsDto) {
    const l = await this.draft(id);
    const ids = dto.items.map((i) => i.unitId);
    if ((await this.prisma.saleUnit.count({ where: { id: { in: ids }, projectCode: l.projectCode } })) !== new Set(ids).size) throw new BadRequestException('Có sản phẩm không thuộc dự án của bảng giá.');
    if (dto.items.some((i) => i.floorPrice && i.floorPrice > i.price)) throw new BadRequestException('Giá sàn không được cao hơn giá niêm yết.');
    // A client that does not send the floor keeps the one already set.
    await this.prisma.$transaction(dto.items.map((i) => this.prisma.salePriceItem.upsert({
      where: { priceListId_unitId: { priceListId: id, unitId: i.unitId } },
      create: { priceListId: id, unitId: i.unitId, price: i.price, vatRate: i.vatRate, deposit: i.deposit ?? null, floor: i.floorPrice ?? null, finishValue: i.finishValue ?? null },
      update: { price: i.price, vatRate: i.vatRate, deposit: i.deposit ?? null, ...(i.floorPrice !== undefined && { floor: i.floorPrice }), ...(i.finishValue !== undefined && { finishValue: i.finishValue }) },
    })));
    return { saved: dto.items.length };
  }

  /** Raise or lower a whole block or kind by a percent, rounded to the thousand đồng. */
  @Post('price-lists/:id/adjust')
  @Need('sale.products')
  async adjust(@Param('id', ParseUUIDPipe) id: string, @Body(body(AdjustDto)) dto: AdjustDto) {
    await this.draft(id);
    const rows = await this.prisma.salePriceItem.findMany({ where: { priceListId: id, unit: { ...(dto.block && { block: dto.block }), ...(dto.kind && { kind: dto.kind }) } } });
    const factor = BigInt(Math.round((100 + dto.percent) * 1000));
    await this.prisma.$transaction(rows.map((r) => this.prisma.salePriceItem.update({
      where: { priceListId_unitId: { priceListId: id, unitId: r.unitId } },
      data: { price: ((((big(r.price) * factor) / 100_000n + 500n) / 1000n) * 1000n).toString(), ...(r.floor && { floor: ((((big(r.floor) * factor) / 100_000n + 500n) / 1000n) * 1000n).toString() }) },
    })));
    return { changed: rows.length };
  }

  @Post('price-lists/:id/policies')
  @Need('sale.products')
  async addPolicy(@Param('id', ParseUUIDPipe) id: string, @Body(body(PolicyDto)) dto: PolicyDto) {
    await this.draft(id);
    await this.uniqueName(id, dto.name);
    const sortOrder = (await this.prisma.salePolicy.count({ where: { priceListId: id } })) + 1;
    return policyView(await this.prisma.salePolicy.create({ data: { priceListId: id, sortOrder, ...this.policy(dto) } }));
  }

  @Put('policies/:id')
  @Need('sale.products')
  async editPolicy(@Param('id', ParseUUIDPipe) id: string, @Body(body(PolicyDto)) dto: PolicyDto) {
    const p = await this.prisma.salePolicy.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('Không tìm thấy chính sách.');
    await this.draft(p.priceListId);
    await this.uniqueName(p.priceListId, dto.name, id);
    return policyView(await this.prisma.salePolicy.update({ where: { id }, data: this.policy(dto) }));
  }

  @Delete('policies/:id')
  @Need('sale.products')
  async dropPolicy(@Param('id', ParseUUIDPipe) id: string) {
    const p = await this.prisma.salePolicy.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('Không tìm thấy chính sách.');
    await this.draft(p.priceListId);
    await this.prisma.salePolicy.delete({ where: { id } });
    return { ok: true };
  }

  @Post('price-lists/:id/submit')
  @Need('sale.products')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const l = await this.draft(id);
    await assertSameUnit(this.prisma, req.auth, l.projectCode);
    const [sum, policies] = await Promise.all([
      this.prisma.salePriceItem.aggregate({ where: { priceListId: id }, _sum: { price: true }, _count: true }),
      this.prisma.salePolicy.count({ where: { priceListId: id, kind: 'PAYMENT_PLAN' } }),
    ]);
    if (!sum._count) throw new ConflictException('Bảng giá chưa có sản phẩm nào.');
    if (!policies) throw new ConflictException('Bảng giá cần ít nhất một tiến độ thanh toán để lập lịch thu tiền.');
    // AC-KD-07: a schedule short of 100 % saves as a draft but is not submitted.
    const gaps = (await this.prisma.salePolicy.findMany({ where: { priceListId: id, kind: 'PAYMENT_PLAN' } })).map((p) => planGap(p.plan as unknown as PlanRow[], `Tiến độ «${p.name}»`)).filter(Boolean);
    if (gaps.length) throw new ConflictException(gaps.join('; '));
    if (!l.sellerTypes.length) throw new ConflictException('Chính sách chưa tích đối tượng áp dụng nào.');
    const names = (await this.prisma.salePolicy.findMany({ where: { priceListId: id }, select: { name: true } })).map((x) => nameKey(x.name));
    const twice = [...new Set(names.filter((n, i) => names.indexOf(n) !== i))];
    if (twice.length) throw new ConflictException(`Bảng giá có chính sách trùng tên: ${twice.join(', ')}. Xoá bản thừa trước khi trình.`);
    const ban = await isBan(this.prisma, l.projectCode);
    // BR-KD-20 / AC-KD-06: a Khối sale policy follows a sale notice in force.
    if (!ban && !(await this.prisma.saleNotice.count({ where: { projectCode: l.projectCode, ...liveNotice('SALE') } }))) throw new ConflictException('Dự án chưa có thông báo mở bán đang áp dụng: chưa trình được chính sách bán hàng.');
    let note = '';
    if (ban) {
      // QT-02: the Giám đốc Ban proposes; Kế toán Ban checks cost and the CEO approves on the matrix.
      if (!can(req.auth, 'sale.ban')) throw new ForbiddenException('Bảng giá của Ban do Giám đốc Ban trình.');
      const items = await this.prisma.salePriceItem.findMany({ where: { priceListId: id }, include: { unit: { select: { code: true } } } });
      const noFloor = items.filter((i) => !i.floor);
      if (noFloor.length) throw new ConflictException(`Chưa có giá sàn: ${noFloor.slice(0, 10).map((i) => i.unit.code).join(', ')}${noFloor.length > 10 ? '…' : ''}.`);
      const costs = await costsOf(this.prisma, items.map((i) => i.unitId));
      const below = items.filter((i) => costs.has(i.unitId) && big(i.floor) < costs.get(i.unitId)!).length;
      if (below) note = ` · ${below} căn giá sàn dưới giá vốn`;
    }
    const request = await this.approvals.submit({
      ruleCode: ban ? BAN_RULE.price : PRICE_RULE, docRef: `SALE_PRICE/${l.code}`, title: `${l.code} · ${l.name} · ${sum._count} sản phẩm${note}`.slice(0, 300), link: `/bang-gia?id=${l.id}`,
      amount: Number(sum._sum.price ?? 0), projectCode: l.projectCode, createdById: req.auth.sub, payload: { priceListId: l.id },
    });
    return this.prisma.salePriceList.update({ where: { id }, data: { status: 'IN_APPROVAL', approvalRequestId: request.id } });
  }

  /** BR-KD-25: an issued policy changes only through a new draft version, copied whole; it replaces this one once approved. */
  @Post('price-lists/:id/new-version')
  @Need('sale.products')
  async newVersion(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const l = await this.prisma.salePriceList.findUnique({ where: { id }, include: { items: true, policies: true } });
    if (!l) throw new NotFoundException('Không tìm thấy bảng giá.');
    if (l.status !== 'ACTIVE') throw new ConflictException('Chỉ tạo phiên bản mới từ chính sách đã phát hành.');
    await assertSameUnit(this.prisma, req.auth, l.projectCode);
    const open = await this.prisma.salePriceList.findFirst({ where: { projectCode: l.projectCode, status: { in: ['DRAFT', 'IN_APPROVAL'] } }, select: { code: true } });
    if (open) throw new ConflictException(`Dự án đang có phiên bản ${open.code} chưa duyệt; hoàn tất bản đó trước.`);
    const version = ((await this.prisma.salePriceList.aggregate({ where: { projectCode: l.projectCode }, _max: { version: true } }))._max.version ?? 0) + 1;
    const copy = await this.prisma.salePriceList.create({
      data: {
        projectCode: l.projectCode, code: `BG-${l.projectCode}-${String(version).padStart(2, '0')}`, name: l.name, version, effectiveFrom: l.effectiveFrom, effectiveTo: l.effectiveTo, note: l.note,
        createdById: req.auth.sub, ...headData({ ...l, kind: l.kind as 'SALE' | 'LEASE', rentTerms: l.rentTerms as Record<string, unknown> }), marketComps: l.marketComps ?? [],
        items: { create: l.items.map(({ unitId, price, vatRate, deposit, floor, total, maintFee, finishValue }) => ({ unitId, price, vatRate, deposit, floor, total, maintFee, finishValue })) },
        policies: { create: l.policies.map(({ kind, name, percent, amount, plan, gift, condition, sortOrder, unitIds }) => ({ kind, name, percent, amount, plan: plan ?? [], gift, condition, sortOrder, unitIds })) },
      },
    });
    return { id: copy.id, code: copy.code, version };
  }

  /** «Áp lại cho căn chưa bán»: only while the policy is in force. */
  @Post('price-lists/:id/apply')
  @Need('sale.products')
  async apply(@Param('id', ParseUUIDPipe) id: string) {
    const l = await this.list(id);
    if (l.status !== 'ACTIVE') throw new ConflictException('Chỉ áp chính sách đã phát hành.');
    const today = vnDay(new Date());
    if (day(l.effectiveFrom) && day(l.effectiveFrom)! > today) throw new ConflictException(`Chính sách bắt đầu từ ${day(l.effectiveFrom)!.split('-').reverse().join('/')} — tới ngày mới áp.`);
    if (day(l.effectiveTo) && day(l.effectiveTo)! < today) throw new ConflictException('Chính sách đã hết hạn.');
    return this.roll(id);
  }

  /**
   * BR-KD-26 / AC-KD-08: the open bookings of the policy's units take this policy (plan and discounts matched by name,
   * finishing value of the unit); their draft contracts get the new payment rows. Signed contracts keep theirs, and the
   * price of a booking does not move.
   */
  async roll(id: string) {
    const l = await this.prisma.salePriceList.findUniqueOrThrow({ where: { id }, include: { items: true, policies: true } });
    const items = new Map(l.items.map((i) => [i.unitId, i]));
    const bookings = await this.prisma.saleBooking.findMany({
      where: { unitId: { in: [...items.keys()] }, priceListId: { not: id }, status: { in: ['PENDING_APPROVAL', 'HELD', 'DEPOSITED', 'CONVERTED'] } },
      include: { contract: { select: { id: true, status: true, terms: true } } },
    });
    const old = new Map((await this.prisma.salePolicy.findMany({ where: { id: { in: bookings.flatMap((b) => [...b.policyIds, ...(b.planId ? [b.planId] : [])]) } }, select: { id: true, name: true } })).map((p) => [p.id, nameKey(p.name)]));
    let moved = 0;
    let drafts = 0;
    for (const b of bookings) {
      if (b.status === 'CONVERTED' && b.contract?.status !== 'DRAFT') continue;
      if (!servesSeller(l, b.sellerSource, b.agentId)) continue;
      const covers = l.policies.filter((p) => !p.unitIds.length || p.unitIds.includes(b.unitId));
      const plans = covers.filter((p) => p.kind === 'PAYMENT_PLAN');
      const plan = plans.find((p) => b.planId && nameKey(p.name) === old.get(b.planId)) ?? plans[0];
      if (!plan) continue;
      const policyIds = b.policyIds.map((x) => covers.find((p) => p.kind !== 'PAYMENT_PLAN' && nameKey(p.name) === old.get(x))?.id).filter((x): x is string => !!x);
      const finish = items.get(b.unitId)!.finishValue;
      await this.prisma.$transaction([
        this.prisma.saleBooking.update({ where: { id: b.id }, data: { priceListId: id, planId: plan.id, policyIds, ...(finish !== null && { finishValue: finish }) } }),
        ...(b.contract?.status === 'DRAFT' ? [this.prisma.saleContract.update({ where: { id: b.contract.id }, data: { terms: { ...(b.contract.terms as object), schedule: plan.plan ?? [] } } })] : []),
      ]);
      moved++;
      if (b.contract?.status === 'DRAFT') drafts++;
    }
    await this.prisma.salePriceList.update({ where: { id }, data: { rolledAt: new Date() } });
    return { bookings: moved, contracts: drafts };
  }

  @Post('price-lists/:id/withdraw')
  @Need('sale.products')
  async withdraw(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const l = await this.list(id);
    if (l.status !== 'IN_APPROVAL' || !l.approvalRequestId) throw new ConflictException('Bảng giá không ở bước chờ duyệt.');
    await this.approvals.cancel(l.approvalRequestId, req.auth.sub);
    return this.prisma.salePriceList.update({ where: { id }, data: { status: 'DRAFT', approvalRequestId: null } });
  }

  /**
   * A new round starts as a copy of the last one's policies, so adding one again by name would let a booking tick the same
   * discount twice and stack it without the extra-discount approval.
   */
  private async uniqueName(priceListId: string, name: string, exceptId?: string) {
    const taken = await this.prisma.salePolicy.findMany({ where: { priceListId, ...(exceptId && { id: { not: exceptId } }) }, select: { name: true } });
    if (taken.some((t) => nameKey(t.name) === nameKey(name))) throw new ConflictException(`Bảng giá đã có chính sách «${name.trim()}». Sửa chính sách đó thay vì thêm mới.`);
  }

  private policy(dto: PolicyDto) {
    if (dto.kind === 'DISCOUNT' && !dto.percent === !dto.amount) throw new BadRequestException('Chiết khấu ghi một trong hai: phần trăm hoặc số tiền.');
    if (dto.kind === 'PAYMENT_PLAN') checkPlan((dto.plan ?? []) as PlanRow[]);
    if (dto.kind === 'GIFT' && !dto.gift) throw new BadRequestException('Ghi quà tặng.');
    return {
      kind: dto.kind, name: dto.name, percent: dto.kind === 'DISCOUNT' ? dto.percent || null : null, amount: dto.kind === 'DISCOUNT' ? dto.amount || null : null,
      plan: dto.kind === 'PAYMENT_PLAN' ? (dto.plan ?? []).map((s) => ({ title: eventTitle(s), percent: s.amount ? 0 : s.percent, days: s.event ? s.days ?? null : s.days ?? 0, ...(s.amount && { amount: s.amount }), ...(s.event && { event: s.event }) })) : [], gift: dto.kind === 'GIFT' ? dto.gift ?? '' : '', condition: dto.condition ?? '',
    };
  }

  private checkDates(from?: string | null, to?: string | null) {
    if (from && to && to < from) throw new BadRequestException('Ngày hết hiệu lực phải sau ngày bắt đầu.');
  }

  private async catchUp(project: string) {
    const waiting = await this.prisma.salePriceList.findMany({ where: { projectCode: project, status: 'IN_APPROVAL' }, select: { id: true, approvalRequestId: true } });
    const gone = await lapsed(this.prisma, waiting.map((w) => w.approvalRequestId));
    for (const w of waiting) if (w.approvalRequestId && gone.has(w.approvalRequestId)) await this.prisma.salePriceList.update({ where: { id: w.id }, data: { status: 'DRAFT', approvalRequestId: null } });
  }

  private async list(id: string) {
    const l = await this.prisma.salePriceList.findUnique({ where: { id } });
    if (!l) throw new NotFoundException('Không tìm thấy bảng giá.');
    return l;
  }

  private async draft(id: string) {
    const l = await this.list(id);
    if (l.status !== 'DRAFT') throw new ConflictException('Chỉ sửa được bảng giá đang soạn.');
    return l;
  }
}
