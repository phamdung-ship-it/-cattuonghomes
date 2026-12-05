import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, searchText, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsNumber, IsOptional, IsString, Length, Matches, Max, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import type { AuthedRequest } from '../auth/auth.guard';
import { listParam, pageArgs, paged, searchWhere, type ListQuery } from '../common/list';
import type { Prisma, SaleLeasePrice, SaleLeaseProspect } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { addWorkHours, BAN_LEASE, BAN_RULE, isBan, workCalendar } from './ban';
import { holdersOf, nextCode, phoneKey } from './common';
import { namesOf } from './leads';
import { settingOf } from './products.controller';

const PRICE_LABEL: Record<string, string> = { DRAFT: 'Đang soạn', IN_APPROVAL: 'Chờ duyệt', ACTIVE: 'Đang áp dụng', RETIRED: 'Hết hiệu lực', REJECTED: 'Không được duyệt' };
const PROSPECT = ['NEW', 'CONTACTED', 'CHECKED', 'LEASED', 'LOST'] as const;
export const PROSPECT_LABEL: Record<string, string> = { NEW: 'Chờ liên hệ', CONTACTED: 'Đã liên hệ', CHECKED: 'Đã kiểm tra', LEASED: 'Đã thuê', LOST: 'Không thuê' };
export const PROSPECT_SOURCE: Record<string, string> = { ADS: 'Tin đăng', WEBSITE: 'Website', REFERRAL: 'Giới thiệu', WALK_IN: 'Đến trực tiếp', AGENT: 'Môi giới', OTHER: 'Khác' };

class PriceLineDto {
  @Transform(trim) @IsString() @Length(1, 100) kind!: string;
  @IsInt() @Min(1) @Max(10_000_000_000) rent!: number;
  @IsNumber() @Min(0) @Max(24) depositMonths!: number;
  @IsArray() @ArrayMinSize(3) @ArrayMaxSize(10) @IsInt({ each: true }) @Min(1, { each: true }) comps!: number[];
}
class PriceDto {
  @IsString() @Length(1, 20) projectCode!: string;
  @Matches(/^\d{4}-Q[1-4]$/) quarter!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => PriceLineDto) lines!: PriceLineDto[];
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}
class ProspectDto {
  @IsString() @Length(1, 20) projectCode!: string;
  @Transform(trim) @IsString() @Length(2, 200) name!: string;
  @Transform(trim) @IsString() @Length(8, 20) phone!: string;
  @IsIn(['PERSON', 'COMPANY']) kind!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) need?: string;
  @IsIn(Object.keys(PROSPECT_SOURCE)) source!: string;
}
class SheetDto {
  @Transform(trim) @IsString() @Length(4, 50) idNo!: string;
  @Transform(trim) @IsString() @Length(2, 300) purpose!: string;
  @IsOptional() @IsInt() @Min(1) @Max(10_000) occupants?: number | null;
  @Transform(lines) @IsString() @Length(2, 1000) payNote!: string;
}
class LostDto {
  @Transform(lines) @IsString() @Length(2, 500) reason!: string;
}

/** QT-08 steps 1, 3 and 4: the quarter's lease prices (SALE_LEASE_PRICE_BAN) and the people who want to rent. */
@Controller('sale')
export class SaleLeaseMarketController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {
    approvals.onApproved(BAN_RULE.leasePrice, async (r) => {
      const p = await this.prisma.saleLeasePrice.findFirst({ where: { approvalRequestId: r.id, status: 'IN_APPROVAL' } });
      if (!p) return;
      await this.prisma.$transaction([
        this.prisma.saleLeasePrice.updateMany({ where: { projectCode: p.projectCode, status: 'ACTIVE' }, data: { status: 'RETIRED' } }),
        this.prisma.saleLeasePrice.update({ where: { id: p.id }, data: { status: 'ACTIVE' } }),
      ]);
      await this.notifications.notify(await holdersOf(this.prisma, BAN_LEASE), { title: `Bảng giá thuê ${p.quarter} đã được duyệt`, link: '/cho-thue?tab=prices' });
    });
  }

  @Get('lease-prices')
  @Need('sale.view')
  async prices(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const waiting = await this.prisma.saleLeasePrice.findMany({ where: { status: 'IN_APPROVAL' } });
    const gone = await lapsed(this.prisma, waiting.map((w) => w.approvalRequestId));
    for (const w of waiting) if (w.approvalRequestId && gone.has(w.approvalRequestId)) await this.prisma.saleLeasePrice.update({ where: { id: w.id }, data: { status: gone.get(w.approvalRequestId) === 'REJECTED' ? 'REJECTED' : 'DRAFT', approvalRequestId: null } });
    const where: Prisma.SaleLeasePriceWhereInput = { ...(q.project && { projectCode: q.project }) };
    const page = await paged(this.prisma.saleLeasePrice.findMany({ where, ...pageArgs(q, ['quarter', 'createdAt'], 'createdAt:desc') }), this.prisma.saleLeasePrice.count({ where }));
    const kinds = q.project ? (await this.prisma.saleUnit.findMany({ where: { projectCode: q.project }, distinct: ['kind'], select: { kind: true } })).map((u) => u.kind) : [];
    return { ...page, items: page.items.map((p) => this.priceView(p)), kinds, canEdit: can(req.auth, 'sale.lease') };
  }

  @Post('lease-prices')
  @Need('sale.lease')
  async addPrice(@Body(body(PriceDto)) dto: PriceDto, @Req() req: AuthedRequest) {
    if (!(await isBan(this.prisma, dto.projectCode))) throw new ConflictException('Bảng giá thuê áp dụng cho dự án của Ban.');
    this.checkKinds(dto);
    const code = await nextCode(this.prisma.saleLeasePrice, 'BGT');
    return this.priceView(await this.prisma.saleLeasePrice.create({ data: { code, projectCode: dto.projectCode, quarter: dto.quarter, lines: dto.lines as unknown as Prisma.InputJsonValue, note: dto.note ?? '', createdById: req.auth.sub } }));
  }

  @Patch('lease-prices/:id')
  @Need('sale.lease')
  async editPrice(@Param('id', ParseUUIDPipe) id: string, @Body(body(PriceDto)) dto: PriceDto) {
    const p = await this.draftPrice(id);
    if (dto.projectCode !== p.projectCode) throw new BadRequestException('Không chuyển bảng giá sang dự án khác.');
    this.checkKinds(dto);
    return this.priceView(await this.prisma.saleLeasePrice.update({ where: { id }, data: { quarter: dto.quarter, lines: dto.lines as unknown as Prisma.InputJsonValue, note: dto.note ?? '' } }));
  }

  @Delete('lease-prices/:id')
  @Need('sale.lease')
  async dropPrice(@Param('id', ParseUUIDPipe) id: string) {
    await this.draftPrice(id);
    await this.prisma.saleLeasePrice.delete({ where: { id } });
    return { ok: true };
  }

  @Post('lease-prices/:id/submit')
  @Need('sale.lease')
  async submitPrice(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const p = await this.draftPrice(id);
    const lines = p.lines as unknown as PriceLineDto[];
    const request = await this.approvals.submit({
      ruleCode: BAN_RULE.leasePrice, docRef: `SALE_LEASE_PRICE/${p.code}`, link: '/cho-thue?tab=prices', amount: 0, projectCode: p.projectCode, createdById: req.auth.sub,
      title: `Bảng giá thuê ${p.quarter} dự án ${p.projectCode} · ${lines.length} loại sản phẩm`, payload: { priceId: id },
    });
    return this.priceView(await this.prisma.saleLeasePrice.update({ where: { id }, data: { status: 'IN_APPROVAL', approvalRequestId: request.id } }));
  }

  @Get('lease-prospects')
  @Need('sale.view')
  async prospects(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const status = listParam(q.status, PROSPECT);
    const now = new Date();
    const where: Prisma.SaleLeaseProspectWhereInput = {
      ...(q.project && { projectCode: q.project }), ...(status && { status: { in: status } }), ...searchWhere(q.q),
      ...(q.late === 'true' && { status: 'NEW', contactBy: { lt: now } }),
    };
    const page = await paged(this.prisma.saleLeaseProspect.findMany({ where, ...pageArgs(q, ['code', 'createdAt', 'contactBy'], 'createdAt:desc') }), this.prisma.saleLeaseProspect.count({ where }));
    const names = await namesOf(this.prisma, page.items.map((p) => p.assignedToId));
    return {
      ...page,
      items: page.items.map((p) => ({ ...this.prospectView(p), assignee: p.assignedToId ? names.get(p.assignedToId) ?? null : null, late: p.status === 'NEW' && p.contactBy < now })),
      canEdit: can(req.auth, 'sale.lease'),
    };
  }

  /** Step 3: the person is on the system and goes to the lease manager, who calls within the project's working hours. */
  @Post('lease-prospects')
  @Need('sale.lease')
  async addProspect(@Body(body(ProspectDto)) dto: ProspectDto, @Req() req: AuthedRequest) {
    if (!(await isBan(this.prisma, dto.projectCode))) throw new ConflictException('Khách thuê ghi cho dự án của Ban.');
    const phone = phoneKey(dto.phone);
    const twin = await this.prisma.saleLeaseProspect.findFirst({ where: { phone, status: { in: ['NEW', 'CONTACTED', 'CHECKED'] } } });
    if (twin) throw new ConflictException(`Số điện thoại đã có ở khách thuê ${twin.code} · ${twin.name}.`);
    const s = await settingOf(this.prisma, dto.projectCode);
    const now = new Date();
    const seat = await holdersOf(this.prisma, BAN_LEASE);
    const to = seat.includes(req.auth.sub) ? req.auth.sub : seat[0] ?? null;
    const code = await nextCode(this.prisma.saleLeaseProspect, 'KT');
    const p = await this.prisma.saleLeaseProspect.create({
      data: {
        code, projectCode: dto.projectCode, name: dto.name, phone, kind: dto.kind, need: dto.need ?? '', source: dto.source, assignedToId: to,
        contactBy: addWorkHours(now, s.contactHours, await workCalendar(this.prisma), s.workFrom, s.workTo), search: searchText(code, dto.name, phone), createdById: req.auth.sub,
      },
    });
    if (to && to !== req.auth.sub) await this.notifications.notify([to], { title: `Khách thuê mới: ${p.name}`, body: `${p.code} · liên hệ trong ${s.contactHours} giờ làm việc`, link: `/cho-thue?tab=prospects&id=${p.id}` });
    return this.prospectView(p);
  }

  @Patch('lease-prospects/:id')
  @Need('sale.lease')
  async editProspect(@Param('id', ParseUUIDPipe) id: string, @Body(body(ProspectDto)) dto: ProspectDto) {
    const p = await this.prospect(id);
    if (dto.projectCode !== p.projectCode) throw new BadRequestException('Không chuyển khách thuê sang dự án khác.');
    return this.prospectView(await this.prisma.saleLeaseProspect.update({ where: { id }, data: { name: dto.name, phone: phoneKey(dto.phone), kind: dto.kind, need: dto.need ?? '', source: dto.source, search: searchText(p.code, dto.name, dto.phone) } }));
  }

  @Delete('lease-prospects/:id')
  @Need('sale.lease')
  async dropProspect(@Param('id', ParseUUIDPipe) id: string) {
    const p = await this.prospect(id);
    if (p.status !== 'NEW') throw new ConflictException('Khách thuê đã được liên hệ; ghi «Không thuê» thay vì xoá.');
    await this.prisma.saleLeaseProspect.delete({ where: { id } });
    return { ok: true };
  }

  @Post('lease-prospects/:id/contacted')
  @HttpCode(200)
  @Need('sale.lease')
  async contacted(@Param('id', ParseUUIDPipe) id: string) {
    const p = await this.prospect(id);
    if (p.status !== 'NEW') return this.prospectView(p);
    return this.prospectView(await this.prisma.saleLeaseProspect.update({ where: { id }, data: { status: 'CONTACTED', contactedAt: new Date() } }));
  }

  /** Step 4, the tenant sheet: papers, purpose, people and ability to pay. */
  @Post('lease-prospects/:id/sheet')
  @HttpCode(200)
  @Need('sale.lease')
  async sheet(@Param('id', ParseUUIDPipe) id: string, @Body(body(SheetDto)) dto: SheetDto, @Req() req: AuthedRequest) {
    const p = await this.prospect(id);
    if (p.status === 'LEASED' || p.status === 'LOST') throw new ConflictException('Khách thuê đã đóng.');
    return this.prospectView(await this.prisma.saleLeaseProspect.update({ where: { id }, data: { ...dto, occupants: dto.occupants ?? null, status: 'CHECKED', contactedAt: p.contactedAt ?? new Date(), checkedAt: new Date(), checkedById: req.auth.sub } }));
  }

  @Post('lease-prospects/:id/lost')
  @HttpCode(200)
  @Need('sale.lease')
  async lost(@Param('id', ParseUUIDPipe) id: string, @Body(body(LostDto)) dto: LostDto) {
    const p = await this.prospect(id);
    if (p.status === 'LEASED') throw new ConflictException('Khách đã thuê.');
    return this.prospectView(await this.prisma.saleLeaseProspect.update({ where: { id }, data: { status: 'LOST', lostReason: dto.reason, contactedAt: p.contactedAt ?? new Date() } }));
  }

  /** Checked prospects of a project, for the lease form. */
  @Get('lease-prospects/options')
  @Need('sale.view')
  async options(@Query('project') project: string) {
    const rows = await this.prisma.saleLeaseProspect.findMany({ where: { projectCode: project, status: 'CHECKED' }, orderBy: { name: 'asc' } });
    return rows.map((p) => ({ value: p.id, label: `${p.name} · ${p.phone}`, name: p.name, phone: p.phone, kind: p.kind, idNo: p.idNo, purpose: p.purpose }));
  }

  private checkKinds(dto: PriceDto) {
    if (new Set(dto.lines.map((l) => l.kind)).size !== dto.lines.length) throw new BadRequestException('Mỗi loại sản phẩm chỉ một dòng.');
  }

  private async draftPrice(id: string) {
    const p = await this.prisma.saleLeasePrice.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('Không tìm thấy bảng giá thuê.');
    if (p.status !== 'DRAFT' && p.status !== 'REJECTED') throw new ConflictException('Chỉ sửa bảng giá đang soạn; bảng đã duyệt thì lập bảng quý mới.');
    return p;
  }

  private async prospect(id: string) {
    const p = await this.prisma.saleLeaseProspect.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('Không tìm thấy khách thuê.');
    return p;
  }

  private priceView(p: SaleLeasePrice) {
    return { ...p, statusLabel: PRICE_LABEL[p.status] ?? p.status };
  }

  private prospectView(p: SaleLeaseProspect) {
    return { ...p, statusLabel: PROSPECT_LABEL[p.status], sourceLabel: PROSPECT_SOURCE[p.source] ?? p.source, kindLabel: p.kind === 'COMPANY' ? 'Tổ chức' : 'Cá nhân' };
  }
}
