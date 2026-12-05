import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import { can, holdsAny } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsObject, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import { AuthService } from '../auth/auth.service';
import type { AuthedRequest } from '../auth/auth.guard';
import { pageArgs, paged, type ListQuery } from '../common/list';
import type { Prisma, PrismaClient, SaleNotice } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { decideOn, mayDecide, SALE_RULE } from './approval';
import { vnDay } from '../positions/positions';
import { nextCode } from './common';
import { activeList, banSaleBlock, settingOf } from './products.controller';
import { placeUnits } from './place';

class NoticeDto {
  @IsString() @Length(1, 20) projectCode!: string;
  @IsIn(['SALE', 'LEASE']) deal!: 'SALE' | 'LEASE';
  @Transform(trim) @IsString() @Length(3, 300) title!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) docNo?: string;
  @IsOptional() @IsDateString({ strict: true }) noticeOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) openOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) closeOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) channels?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(2000) @IsUUID('all', { each: true }) unitIds!: string[];
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
  @IsOptional() @IsUUID() policyId?: string | null;
  @IsOptional() @IsObject() unitPlans?: Record<string, string>;
}
class DecideDto {
  @IsIn(['APPROVE', 'REJECT']) decision!: 'APPROVE' | 'REJECT';
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) note?: string;
}
class ReasonDto {
  @Transform(lines) @IsString() @Length(3, 1000) reason!: string;
}
class WithdrawDto extends ReasonDto {
  @IsUUID() unitId!: string;
}

export const NOTICE_STATUS = ['DRAFT', 'PENDING', 'ISSUED', 'REJECTED', 'CANCELLED'] as const;
// Their «Đã đăng ký / giữ chỗ»: a unit on the round that somebody has taken.
const UNIT_PLANS = ['LEASE', 'SELL'] as const;
type UnitPlan = (typeof UNIT_PLANS)[number];
const TAKEN = ['RESERVED', 'DEPOSITED', 'CONTRACTED', 'HANDED_OVER', 'TITLED', 'LEASED'];
// The head of sales or the director issues a notice; never the person who drafted it.
const APPROVERS = ['HOME-SAL-01', 'HOME-BOD-01'];
type Withdrawn = { unitId: string; code: string; reason: string; at: string; byId: string };
const date = (v?: string | null) => (v ? new Date(v) : null);

/** BR-KD-13/16: an issued notice is «đang áp dụng» until the end of its last day for papers (VN time); no end date, it runs on. */
export const liveNotice = (deal: 'SALE' | 'LEASE', now = new Date()): Prisma.SaleNoticeWhereInput => ({ deal, status: 'ISSUED', OR: [{ closeOn: null }, { closeOn: { gte: new Date(vnDay(now)) } }] });
const isLive = (n: Pick<SaleNotice, 'status' | 'closeOn'>, now = new Date()) => n.status === 'ISSUED' && (!n.closeOn || day(n.closeOn)! >= vnDay(now));

/** The notice in force for a unit: the latest issued one still taking papers. */
export async function noticeOfUnit(db: Pick<PrismaClient, 'saleNotice'>, projectCode: string, unitId: string, deal: 'SALE' | 'LEASE' = 'SALE') {
  return db.saleNotice.findFirst({ where: { projectCode, unitIds: { has: unitId }, ...liveNotice(deal) }, orderBy: [{ decidedAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }], select: { id: true, code: true, title: true } });
}

/**
 * GD-03 «Thông báo mở bán / cho thuê căn hộ» of the Khối's app: a round drafted on named units, sent for approval and
 * issued by the head of sales. Issuing a sale round puts its unlaunched units on sale (priced on the round in force);
 * a unit nobody has taken can be withdrawn, and cancelling the notice takes back the units it put on sale.
 */
@Controller('sale/notices')
export class SaleNoticesController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {
    // Thrown here, a clash or a missing price stops the approval and tells the approver why.
    approvals.onApproved(SALE_RULE.notice, async (r) => {
      const n = await this.prisma.saleNotice.findFirst({ where: { approvalRequestId: r.id, status: 'PENDING' } });
      if (!n) return;
      await this.check({ ...n, deal: n.deal as 'SALE' | 'LEASE', openOn: day(n.openOn), closeOn: day(n.closeOn) }, n.id);
      const launched = n.deal === 'SALE' ? await this.launch(n) : [];
      await this.prisma.saleNotice.update({ where: { id: n.id }, data: { status: 'ISSUED', launchedIds: launched, decidedAt: new Date() } });
    });
  }

  /** A request rejected or withdrawn in the approval centre sends its notice back to be edited. */
  private async catchUp() {
    const waiting = await this.prisma.saleNotice.findMany({ where: { status: 'PENDING' }, select: { id: true, approvalRequestId: true } });
    const gone = await lapsed(this.prisma, waiting.map((w) => w.approvalRequestId));
    for (const w of waiting) if (w.approvalRequestId && gone.has(w.approvalRequestId)) await this.prisma.saleNotice.update({ where: { id: w.id }, data: { status: gone.get(w.approvalRequestId)!, approvalRequestId: null } });
  }

  /** Editing or deleting a notice waiting for approval takes it back from the approval centre. */
  private async withdrawRequest(n: SaleNotice) {
    if (n.status === 'PENDING' && n.approvalRequestId) await this.approvals.cancel(n.approvalRequestId, n.createdById).catch(() => undefined);
  }

  @Get()
  @Need('sale.view')
  async list(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    await this.catchUp();
    const text = q.q?.trim();
    // «Tòa» / «Căn» of the toolbar keep the notices that carry at least one unit there.
    const inPlace = (await placeUnits(this.prisma, q))?.map((u) => u.id);
    const base: Prisma.SaleNoticeWhereInput = {
      ...(q.project && { projectCode: q.project }), ...(inPlace && { unitIds: { hasSome: inPlace } }), ...((q.deal === 'SALE' || q.deal === 'LEASE') && { deal: q.deal }),
      ...(text && { OR: [{ code: { contains: text, mode: 'insensitive' } }, { title: { contains: text, mode: 'insensitive' } }, { docNo: { contains: text, mode: 'insensitive' } }] }),
    };
    const where = { ...base, ...(q.status && (NOTICE_STATUS as readonly string[]).includes(q.status) && { status: q.status }) };
    const [page, counts] = await Promise.all([
      paged(this.prisma.saleNotice.findMany({ where, ...pageArgs(q, ['createdAt', 'code', 'noticeOn?', 'openOn?'], 'createdAt:desc', 'code') }), this.prisma.saleNotice.count({ where })),
      this.prisma.saleNotice.groupBy({ by: ['status'], where: base, _count: true }),
    ]);
    const units = await this.prisma.saleUnit.findMany({ where: { id: { in: page.items.flatMap((n) => n.unitIds) } }, select: { id: true, status: true } });
    const state = new Map(units.map((u) => [u.id, u.status as string]));
    return {
      ...page,
      counts: Object.fromEntries(counts.map((c) => [c.status, c._count])),
      canEdit: can(req.auth, 'sale.products', 'sale.deal'), canDecide: this.approver(req),
      items: page.items.map((n) => ({
        ...this.view(n),
        units: n.unitIds.length, taken: n.unitIds.filter((id) => TAKEN.includes(state.get(id) ?? '')).length, free: n.unitIds.filter((id) => state.get(id) === 'AVAILABLE').length,
      })),
    };
  }

  @Get(':id')
  @Need('sale.view')
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.catchUp();
    const n = await this.find(id);
    const units = await this.prisma.saleUnit.findMany({
      where: { id: { in: n.unitIds } }, orderBy: { code: 'asc' },
      select: { id: true, code: true, block: true, floor: true, kind: true, floorArea: true, status: true, contracts: { where: { status: { in: ['SIGNED', 'LIQUIDATING'] } }, select: { contractNo: true, code: true }, take: 1 } },
    });
    return {
      // Their «Trạng thái / Ghi chú» reads the signed contract, which a unit status loaded from the old books can miss.
      ...this.view(n), unitList: units.map(({ contracts, ...u }) => ({ ...u, plan: (n.unitPlans as Record<string, UnitPlan>)[u.id] ?? null, status: contracts[0] ? 'CONTRACTED' as const : u.status, contract: contracts[0] ? contracts[0].contractNo ?? contracts[0].code : null, floorArea: u.floorArea === null ? null : Number(u.floorArea) })),
      canEdit: can(req.auth, 'sale.products', 'sale.deal'), canDecide: n.status === 'PENDING' && (await mayDecide(this.approvals, this.auth, n.approvalRequestId, req.auth.sub)), canWithdraw: this.approver(req),
    };
  }

  @Post()
  @Need('sale.products', 'sale.deal')
  async create(@Body(body(NoticeDto)) dto: NoticeDto, @Req() req: AuthedRequest) {
    await this.check(dto);
    const code = await nextCode(this.prisma.saleNotice, dto.deal === 'LEASE' ? 'TB-CHOTHUE' : 'TB-MOBAN');
    return this.view(await this.prisma.saleNotice.create({ data: { ...this.data(dto), code, createdById: req.auth.sub } }));
  }

  @Put(':id')
  @Need('sale.products', 'sale.deal')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoticeDto)) dto: NoticeDto, @Req() req: AuthedRequest) {
    const n = await this.find(id);
    // BR-KD-17: once sent, only its author, the head of sales or the director touch it; issued, only the note, end date and place.
    if (['PENDING', 'ISSUED'].includes(n.status) && n.createdById !== req.auth.sub && !this.approver(req)) throw new ForbiddenException('Chỉ người lập, Trưởng phòng Kinh doanh hoặc Giám đốc Khối sửa thông báo đã trình.');
    if (n.status === 'ISSUED') {
      if (dto.closeOn && n.openOn && dto.closeOn < day(n.openOn)!) throw new BadRequestException('Ngày kết thúc nhận hồ sơ phải sau ngày bắt đầu.');
      return this.view(await this.prisma.saleNotice.update({ where: { id }, data: { note: dto.note ?? '', closeOn: date(dto.closeOn), channels: dto.channels ?? '' } }));
    }
    if (!['DRAFT', 'REJECTED', 'PENDING'].includes(n.status)) throw new ConflictException('Thông báo đã hủy, không sửa được.');
    if (dto.projectCode !== n.projectCode) throw new BadRequestException('Không đổi dự án của thông báo.');
    await this.check(dto, id);
    // An edit sends a notice waiting for approval back to draft, to be sent again.
    await this.withdrawRequest(n);
    return this.view(await this.prisma.saleNotice.update({ where: { id }, data: { ...this.data(dto), status: 'DRAFT', approvalRequestId: null } }));
  }

  @Delete(':id')
  @HttpCode(204)
  @Need('sale.products', 'sale.deal')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const n = await this.find(id);
    if (!['DRAFT', 'REJECTED', 'PENDING'].includes(n.status)) throw new ConflictException('Chỉ xoá thông báo chưa phát hành.');
    await this.withdrawRequest(n);
    await this.prisma.saleNotice.delete({ where: { id } });
  }

  @Post(':id/submit')
  @HttpCode(200)
  @Need('sale.products', 'sale.deal')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const n = await this.find(id);
    if (n.status !== 'DRAFT' && n.status !== 'REJECTED') throw new ConflictException('Thông báo không ở bước nháp.');
    await this.check({ ...n, unitIds: n.unitIds, deal: n.deal as 'SALE' | 'LEASE', openOn: day(n.openOn), closeOn: day(n.closeOn) }, id);
    const request = await this.approvals.submit({
      ruleCode: SALE_RULE.notice, docRef: `SALE_NOTICE/${n.code}`, title: `${n.deal === 'LEASE' ? 'Thông báo cho thuê' : 'Thông báo mở bán'} ${n.code} · ${n.title} · ${n.unitIds.length} căn`.slice(0, 300), link: `/dieu-kien-mo-ban?notice=${id}`,
      amount: 0, projectCode: n.projectCode, createdById: req.auth.sub, payload: { noticeId: id },
    });
    return this.view(await this.prisma.saleNotice.update({ where: { id }, data: { status: 'PENDING', approvalRequestId: request.id } }));
  }

  @Post(':id/decide')
  @HttpCode(200)
  @Need('sale.view')
  async decide(@Param('id', ParseUUIDPipe) id: string, @Body(body(DecideDto)) dto: DecideDto, @Req() req: AuthedRequest) {
    const n = await this.find(id);
    if (n.status !== 'PENDING') throw new ConflictException('Thông báo không chờ duyệt.');
    await decideOn(this.approvals, n.approvalRequestId, req.auth.sub, dto.decision === 'APPROVE', dto.note);
    await this.catchUp();
    return this.view(await this.prisma.saleNotice.update({ where: { id }, data: { decidedById: req.auth.sub, decidedAt: new Date(), decisionNote: dto.note ?? '' } }));
  }

  /** «Rút căn khỏi thông báo» (TP, LĐ): a unit nobody has taken leaves the round; if the round put it on sale, it comes off sale. */
  @Post(':id/withdraw')
  @HttpCode(200)
  @Need('sale.view')
  async withdraw(@Param('id', ParseUUIDPipe) id: string, @Body(body(WithdrawDto)) dto: WithdrawDto, @Req() req: AuthedRequest) {
    if (!this.approver(req)) throw new ForbiddenException('Trưởng phòng Kinh doanh hoặc Giám đốc Khối rút căn khỏi thông báo.');
    const n = await this.find(id);
    if (n.status !== 'ISSUED') throw new ConflictException('Chỉ rút căn khỏi thông báo đã phát hành.');
    if (!n.unitIds.includes(dto.unitId)) throw new NotFoundException('Căn không thuộc thông báo này.');
    if (n.unitIds.length === 1) throw new ConflictException('Không rút căn cuối cùng của thông báo: hủy thông báo thay vì rút căn.');
    const u = await this.prisma.saleUnit.findUniqueOrThrow({ where: { id: dto.unitId }, select: { code: true, status: true } });
    if (u.status !== 'AVAILABLE' && u.status !== 'NOT_LAUNCHED' && u.status !== 'BLOCKED') throw new ConflictException(`Căn ${u.code} đã có giao dịch, không rút được.`);
    const gone: Withdrawn = { unitId: dto.unitId, code: u.code, reason: dto.reason, at: new Date().toISOString(), byId: req.auth.sub };
    await this.prisma.$transaction([
      ...(n.launchedIds.includes(dto.unitId) ? [this.prisma.saleUnit.updateMany({ where: { id: dto.unitId, status: 'AVAILABLE' }, data: { status: 'NOT_LAUNCHED' } })] : []),
      this.prisma.saleNotice.update({ where: { id }, data: { unitIds: n.unitIds.filter((x) => x !== dto.unitId), launchedIds: n.launchedIds.filter((x) => x !== dto.unitId), withdrawn: [...(n.withdrawn as Withdrawn[]), gone] as unknown as Prisma.InputJsonValue } }),
    ]);
    return this.get(id, req);
  }

  /** «Hủy thông báo»: the round ends; units it put on sale and nobody took come off sale. */
  @Post(':id/cancel')
  @HttpCode(200)
  @Need('sale.view')
  async cancel(@Param('id', ParseUUIDPipe) id: string, @Body(body(ReasonDto)) dto: ReasonDto, @Req() req: AuthedRequest) {
    if (!this.approver(req)) throw new ForbiddenException('Trưởng phòng Kinh doanh hoặc Giám đốc Khối hủy thông báo.');
    const n = await this.find(id);
    if (n.status !== 'ISSUED') throw new ConflictException('Chỉ hủy thông báo đã phát hành.');
    await this.prisma.$transaction([
      this.prisma.saleUnit.updateMany({ where: { id: { in: n.launchedIds }, status: 'AVAILABLE' }, data: { status: 'NOT_LAUNCHED' } }),
      this.prisma.saleNotice.update({ where: { id }, data: { status: 'CANCELLED', cancelReason: dto.reason } }),
    ]);
    return this.get(id, req);
  }

  private approver(req: AuthedRequest) {
    return req.auth.admin || holdsAny(req.auth, ...APPROVERS);
  }

  private async find(id: string) {
    const n = await this.prisma.saleNotice.findUnique({ where: { id } });
    if (!n) throw new NotFoundException('Không tìm thấy thông báo.');
    return n;
  }

  /** Their rules: units of the project only, no unit on another live round of the same kind, the window in order. */
  private async check(dto: { projectCode: string; deal: 'SALE' | 'LEASE'; unitIds: string[]; openOn?: string | null; closeOn?: string | null }, self?: string) {
    if (dto.openOn && dto.closeOn && dto.closeOn < dto.openOn) throw new BadRequestException('Ngày kết thúc nhận hồ sơ phải sau ngày bắt đầu.');
    const units = await this.prisma.saleUnit.findMany({ where: { id: { in: dto.unitIds }, projectCode: dto.projectCode }, select: { id: true, code: true } });
    if (units.length !== new Set(dto.unitIds).size) throw new BadRequestException('Có căn không thuộc dự án của thông báo.');
    if (dto.deal === 'SALE') {
      // BR-KD-14: a unit already sold is never offered again.
      const signed = await this.prisma.saleUnit.findMany({ where: { id: { in: dto.unitIds }, OR: [{ status: { in: ['CONTRACTED', 'HANDED_OVER', 'TITLED'] } }, { contracts: { some: { status: { in: ['SIGNED', 'LIQUIDATING'] } } } }] }, select: { code: true } });
      if (signed.length) throw new ConflictException(`Căn đã ký hợp đồng, không đưa vào thông báo mở bán: ${signed.slice(0, 10).map((u) => u.code).join(', ')}${signed.length > 10 ? '…' : ''}.`);
    }
    // BR-KD-13: a unit is locked by another round only while that round waits for approval or still takes papers.
    const others = await this.prisma.saleNotice.findMany({ where: { projectCode: dto.projectCode, deal: dto.deal, OR: [{ status: 'PENDING' }, liveNotice(dto.deal)], unitIds: { hasSome: dto.unitIds }, ...(self && { id: { not: self } }) }, select: { code: true, unitIds: true } });
    if (others.length) {
      const clash = units.filter((u) => others.some((o) => o.unitIds.includes(u.id))).map((u) => u.code);
      throw new ConflictException(`Có căn xung đột với thông báo ${others.map((o) => o.code).join(', ')}: ${clash.slice(0, 10).join(', ')}${clash.length > 10 ? '…' : ''}.`);
    }
  }

  /** The unlaunched units of the round go on sale, under the same rules as «Mở bán» on the unit list. */
  private async launch(n: SaleNotice) {
    const units = await this.prisma.saleUnit.findMany({ where: { id: { in: n.unitIds }, status: 'NOT_LAUNCHED' } });
    if (!units.length) return [];
    // Their issue opens the units for sale at once; the Khối's price comes from the policy, which needs this notice first.
    if ((await settingOf(this.prisma as unknown as PrismaClient, n.projectCode)).owner !== 'BAN') {
      await this.prisma.saleUnit.updateMany({ where: { id: { in: units.map((u) => u.id) }, status: 'NOT_LAUNCHED' }, data: { status: 'AVAILABLE' } });
      return units.map((u) => u.id);
    }
    const list = await activeList(this.prisma as unknown as PrismaClient, n.projectCode);
    if (!list) throw new ConflictException('Dự án chưa có bảng giá được duyệt: chưa mở bán được các căn của thông báo.');
    const priced = new Set((await this.prisma.salePriceItem.findMany({ where: { priceListId: list.id, unitId: { in: units.map((u) => u.id) } }, select: { unitId: true } })).map((i) => i.unitId));
    const missing = units.filter((u) => !priced.has(u.id));
    if (missing.length) throw new ConflictException(`Chưa có giá trên bảng giá đang áp dụng: ${missing.slice(0, 10).map((u) => u.code).join(', ')}${missing.length > 10 ? '…' : ''}.`);
    for (const u of units) {
      const why = await banSaleBlock(this.prisma as unknown as PrismaClient, u);
      if (why) throw new ConflictException(why);
    }
    await this.prisma.saleUnit.updateMany({ where: { id: { in: units.map((u) => u.id) }, status: 'NOT_LAUNCHED' }, data: { status: 'AVAILABLE' } });
    return units.map((u) => u.id);
  }

  /** Their V277: every unit of a lease notice is let («Cho thuê») or let on the sale plan («Bán căn hộ»). */
  private plans(dto: NoticeDto): Record<string, UnitPlan> {
    if (dto.deal !== 'LEASE') return {};
    const given = dto.unitPlans ?? {};
    const miss = [...new Set(dto.unitIds)].filter((u) => !UNIT_PLANS.includes(given[u] as UnitPlan));
    if (miss.length) throw new BadRequestException(`Chọn phương án (Cho thuê / Bán căn hộ) cho ${miss.length} căn.`);
    return Object.fromEntries([...new Set(dto.unitIds)].map((u) => [u, given[u] as UnitPlan]));
  }

  private data(dto: NoticeDto) {
    return {
      unitPlans: this.plans(dto),
      projectCode: dto.projectCode, deal: dto.deal, title: dto.title, docNo: dto.docNo ?? '', noticeOn: date(dto.noticeOn), openOn: date(dto.openOn), closeOn: date(dto.closeOn),
      channels: dto.channels ?? '', unitIds: [...new Set(dto.unitIds)], note: dto.note ?? '', policyId: dto.deal === 'LEASE' ? dto.policyId ?? null : null,
    };
  }

  private view(n: SaleNotice) {
    return { ...n, noticeOn: day(n.noticeOn), openOn: day(n.openOn), closeOn: day(n.closeOn), withdrawn: n.withdrawn as Withdrawn[], live: isLive(n) };
  }
}
