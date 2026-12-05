import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, searchText, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import type { AuthedRequest } from '../auth/auth.guard';
import { listParam, pageArgs, paged, searchWhere, type ListQuery } from '../common/list';
import { Prisma, type PrismaClient, type SaleLease } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { BAN_ACCOUNTANT, BAN_HEAD, BAN_LEASE, BAN_RULE, isBan } from './ban';
import { big, filesOn, holdersOf, nextCode, vnToday } from './common';
import { templates } from './contracts.controller';
import { money, render, vnDate } from './deal';
import { LEASE_RULES, LIVE_LEASE, monthsBetween, periods, rulesOf, termOf, type PeriodLine } from './lease';
import { settingOf } from './products.controller';
import { assertBanOpen } from './ban-data';

const STATUSES = ['DRAFT', 'IN_APPROVAL', 'SIGNED', 'ACTIVE', 'ENDING', 'ENDED', 'CANCELLED'] as const;
export const LEASE_LABEL: Record<string, string> = {
  DRAFT: 'Đang soạn', IN_APPROVAL: 'Chờ duyệt ký', SIGNED: 'Đã ký, chờ bàn giao', ACTIVE: 'Đang thuê', ENDING: 'Chờ duyệt thanh lý', ENDED: 'Đã thanh lý', CANCELLED: 'Đã hủy',
};
export const OPTION_LABEL: Record<string, string> = { RENEW: 'Gia hạn', END: 'Thu hồi khi hết hạn', SELL: 'Chào bán cho người thuê' };
const RUNNING = ['SIGNED', 'ACTIVE', 'ENDING'];
/** BM-11 rows, at handover and on return. */
export const LEASE_ITEMS = ['Cửa, khóa, chìa khóa', 'Tường, trần, sàn', 'Hệ thống điện', 'Cấp thoát nước, thiết bị vệ sinh', 'Nội thất, thiết bị kèm theo', 'Vệ sinh'];

const LEASE_TEMPLATE = {
  kind: 'LEASE', name: 'Hợp đồng thuê có điều khoản bán',
  body: `HỢP ĐỒNG THUÊ\nSố: {{so_hop_dong}}\n\nBên cho thuê: Chủ đầu tư dự án {{du_an}}.\nBên thuê: {{ten_khach}}, CCCD/MST {{cccd}}; địa chỉ {{dia_chi}}; điện thoại {{dien_thoai}}.\nMục đích thuê: {{muc_dich}}.\n\nĐiều 1. Sản phẩm thuê:\n{{san_pham}}\nĐiều 2. Thời hạn thuê từ {{tu_ngay}} đến {{den_ngay}}.\nĐiều 3. Giá thuê {{gia_thue}} mỗi tháng, thanh toán {{ky_thanh_toan}} tháng một lần vào ngày đầu kỳ; tiền đặt cọc {{tien_coc}}.\nĐiều 4. Điều khoản bán: Bên cho thuê có quyền bán sản phẩm trong thời hạn thuê; Bên thuê được chào mua trước; Bên thuê cho xem sản phẩm khi được báo trước; khi bán, người mua kế thừa hợp đồng này hoặc hợp đồng chấm dứt trước hạn theo thông báo của Bên cho thuê.\nĐiều 5. Chấm dứt hợp đồng, hoàn trả sản phẩm, quyết toán tiền cọc theo biên bản.\n`,
};

/** Pháp chế's lease template (BM-10); a database without one gets the starting text, which Pháp chế replaces. */
export async function leaseTemplate(db: PrismaClient) {
  const all = await templates(db);
  const t = all.find((x) => x.kind === 'LEASE' && x.active);
  if (t || all.some((x) => x.kind === 'LEASE')) return t ?? null;
  return db.contractTemplate.create({ data: { ...LEASE_TEMPLATE, code: 'LEASE', group: 'A' } });
}

const periodRow = (leaseId: string, p: { no: number; fromOn: string; toOn: string; dueOn: string; amount: bigint }) => ({ leaseId, no: p.no, fromOn: new Date(p.fromOn), toOn: new Date(p.toOn), dueOn: new Date(p.dueOn), amount: p.amount.toString() });

/** Unpaid periods drawn again from the lease's terms, after the last period with money on it. */
export async function refillPeriods(db: PrismaClient, leaseId: string) {
  const l = await db.saleLease.findUniqueOrThrow({ where: { id: leaseId }, include: { lines: true } });
  await db.saleLeasePeriod.deleteMany({ where: { leaseId, paidAmount: 0 } });
  if (!l.toOn) return;
  const last = await db.saleLeasePeriod.findFirst({ where: { leaseId }, orderBy: { no: 'desc' } });
  const from = last ? addDays(day(last.toOn)!, 1) : day(l.fromOn)!;
  if (from > day(l.toOn)!) return;
  const rows = periods(from, day(l.toOn)!, l.payMonths, l.lines.map((x) => ({ rent: big(x.rent), endedOn: day(x.endedOn) })), (last?.no ?? 0) + 1);
  await db.saleLeasePeriod.createMany({ data: rows.map((p) => periodRow(leaseId, p)) });
}

class LineDto {
  @IsUUID() unitId!: string;
  @IsInt() @Min(0) @Max(100_000_000_000) rent!: number;
  @IsInt() @Min(0) @Max(100_000_000_000) deposit!: number;
}
class LeaseDto {
  @IsString() @Length(1, 20) projectCode!: string;
  @IsOptional() @IsUUID() prospectId?: string | null;
  @Transform(trim) @IsString() @Length(2, 300) tenantName!: string;
  @IsIn(['PERSON', 'COMPANY']) tenantKind!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 50) tenantIdNo?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 30) tenantPhone?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) tenantAddress?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) purpose?: string;
  @IsDateString({ strict: true }) fromOn!: string;
  @IsOptional() @IsDateString({ strict: true }) toOn?: string | null;
  @IsInt() @Min(1) @Max(12) payMonths!: number;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => LineDto) lines!: LineDto[];
  @IsBoolean() saleClause!: boolean;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 50_000) body?: string;
}
class MoneyDto {
  @IsDateString({ strict: true }) depositOn!: string;
  @Transform(trim) @IsString() @Length(2, 100) depositRef!: string;
  @Transform(trim) @IsString() @Length(2, 100) firstRef!: string;
}
class ItemDto {
  @Transform(trim) @IsString() @Length(1, 200) item!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) state?: string;
  @IsOptional() @IsInt() @Min(0) @Max(10_000_000_000) deduction?: number;
}
class HandoverDto {
  @IsDateString({ strict: true }) on!: string;
  @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => ItemDto) items!: ItemDto[];
  @IsOptional() @IsNumber() @Min(0) electricity?: number | null;
  @IsOptional() @IsNumber() @Min(0) water?: number | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}
class ReceiptDto {
  @IsInt() @Min(1) @Max(100_000_000_000) amount!: number;
  @IsDateString({ strict: true }) paidOn!: string;
  @Transform(trim) @IsString() @Length(2, 100) bankRef!: string;
}
class OptionDto {
  @IsIn(Object.keys(OPTION_LABEL)) option!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) note?: string;
}
class ExtendDto {
  @IsDateString({ strict: true }) toOn!: string;
  @IsNumber() @Min(-50) @Max(100) percent!: number;
  @IsBoolean() saleClause!: boolean;
}
class EndDto {
  @Transform(lines) @IsString() @Length(5, 2000) reason!: string;
  @IsDateString({ strict: true }) returnedOn!: string;
  @IsDateString({ strict: true }) signedOn!: string;
  @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => ItemDto) items!: ItemDto[];
  @IsOptional() @IsNumber() @Min(0) electricity?: number | null;
  @IsOptional() @IsNumber() @Min(0) water?: number | null;
  @IsInt() @Min(0) @Max(100_000_000_000) refund!: number;
}
class ImportDto {
  @IsString() @Length(1, 20) projectCode!: string;
}
class RefundDto {
  @IsDateString({ strict: true }) refundOn!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) refundRef?: string;
}

type Extension = { no: number; toOn: string; percent: number; status: 'IN_APPROVAL' | 'SIGNED'; requestId: string; signedOn: string | null };
type Ending = { reason: string; returnedOn: string; signedOn: string; items: ItemDto[]; electricity: number | null; water: number | null; deductions: string; refund: string; requestId: string; refundOn?: string; refundRef?: string };
const DAY_MS = 86_400_000;

/**
 * QT-08 and QT-09 of the Ban: a lease of one or many units from Pháp chế's template with the sale clause, the deposit and
 * first period confirmed by Kế toán Ban before the Giám đốc Ban signs (SALE_LEASE_BAN; edited text goes SALE_LEASE_BAN_OFF),
 * the BM-11 handover with photos, rent per period, the option before expiry, the extension appendix and the liquidation
 * (SALE_LEASE_END_BAN) after a signed record. Leases signed before the Ban come in through `import` as legacy.
 */
@Controller('sale/leases')
export class SaleLeasesController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {
    for (const rule of [BAN_RULE.lease, BAN_RULE.leaseOff]) approvals.onApproved(rule, (r) => this.signed(r.id));
    approvals.onApproved(BAN_RULE.leaseEnd, (r) => this.ended(r.id));
  }

  @Get()
  @Need('sale.view')
  async list(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    await this.catchUp();
    const status = listParam(q.status, STATUSES);
    const today = vnToday();
    const where: Prisma.SaleLeaseWhereInput = {
      ...(q.project && { projectCode: q.project }), ...(status && { status: { in: status } }), ...searchWhere(q.q),
      ...(q.flag === 'expiring' && { status: 'ACTIVE', toOn: { lte: new Date(addDays(today, LEASE_RULES.alertDays)) } }),
      ...(q.flag === 'late' && { periods: { some: { dueOn: { lt: new Date(today) }, paidOn: null } }, status: { in: RUNNING } }),
      ...(q.flag === 'legacy' && { legacy: true }),
    };
    const page = await paged(this.prisma.saleLease.findMany({ where, include: { lines: { include: { unit: { select: { code: true } } } }, periods: { where: { paidOn: null }, orderBy: { no: 'asc' } } }, ...pageArgs(q, ['code', 'toOn?', 'createdAt'], 'createdAt:desc') }), this.prisma.saleLease.count({ where }));
    const rules = q.project ? rulesOf((await settingOf(this.prisma, q.project)).leaseRules, LEASE_RULES) : LEASE_RULES;
    return {
      ...page,
      items: page.items.map((l) => {
        const live = l.lines.filter((x) => !x.endedOn);
        const owed = l.periods.filter((p) => day(p.dueOn)! < today);
        return {
          id: l.id, code: l.code, projectCode: l.projectCode, tenantName: l.tenantName, status: l.status, statusLabel: LEASE_LABEL[l.status], legacy: l.legacy, saleClause: l.saleClause,
          units: live.length, unitCodes: live.slice(0, 3).map((x) => x.unit.code).join(', ') + (live.length > 3 ? ` +${live.length - 3}` : ''),
          rent: live.reduce((s, x) => s + big(x.rent), 0n).toString(), fromOn: day(l.fromOn), toOn: day(l.toOn), option: l.option, optionLabel: l.option ? OPTION_LABEL[l.option] : null,
          late: owed.reduce((s, p) => s + big(p.amount) - big(p.paidAmount), 0n).toString(), lateDays: owed[0] ? Math.round((Date.parse(today) - l.periods[0]!.dueOn.getTime()) / DAY_MS) : 0,
          expiring: l.status === 'ACTIVE' && !!l.toOn && day(l.toOn)! <= addDays(today, rules.alertDays) && !l.option,
        };
      }),
      can: { create: can(req.auth, 'sale.lease'), import: can(req.auth, 'sale.lease') },
    };
  }

  /** Units of a Ban project that may be leased now, for the lease form; each with the rent of the price list in force. */
  @Get('units')
  @Need('sale.view')
  async units(@Query('project') project: string, @Query('lease') leaseId?: string) {
    if (!project) throw new BadRequestException('Chọn dự án.');
    const list = await this.prisma.saleLeasePrice.findFirst({ where: { projectCode: project, status: 'ACTIVE' } });
    const rent = new Map(((list?.lines ?? []) as { kind: string; rent: number; depositMonths: number }[]).map((x) => [x.kind, x]));
    const units = await this.prisma.saleUnit.findMany({ where: { projectCode: project }, orderBy: { code: 'asc' }, select: { id: true, code: true, kind: true, status: true, legalLevel: true, group: true } });
    const blocked = await this.blocked(units.map((u) => u.id), leaseId ?? null);
    return {
      priceList: list && { id: list.id, code: list.code, quarter: list.quarter },
      // The Khối's lease policy prices each unit, so a line keyed by the unit code wins over the line of its kind.
      items: units.map((u) => { const r = rent.get(u.code) ?? rent.get(u.kind); return { value: u.id, label: `${u.code} · ${u.kind}`, kind: u.kind, group: u.group, rent: r?.rent ?? null, depositMonths: r?.depositMonths ?? null, reason: blocked.get(u.id) ?? null }; }),
    };
  }

  @Get(':id')
  @Need('sale.view')
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.catchUp();
    const l = await this.prisma.saleLease.findUnique({ where: { id }, include: { lines: { include: { unit: { select: { code: true, kind: true, group: true } } } }, periods: { orderBy: { no: 'asc' } } } });
    if (!l) throw new NotFoundException('Không tìm thấy hợp đồng thuê.');
    const people = await this.prisma.user.findMany({ where: { id: { in: [l.moneyById, l.createdById].filter((x): x is string => !!x) } }, select: { id: true, fullName: true } });
    const name = (u: string | null) => people.find((p) => p.id === u)?.fullName ?? null;
    const today = vnToday();
    const s = await settingOf(this.prisma, l.projectCode);
    const rules = rulesOf(s.leaseRules, LEASE_RULES);
    const draft = l.status === 'DRAFT' || (l.legacy && l.status === 'ACTIVE');
    const ending = l.ending as unknown as Ending | null;
    return {
      ...this.view(l), body: l.body, edited: l.edited, tenantIdNo: l.tenantIdNo, tenantPhone: l.tenantPhone, tenantAddress: l.tenantAddress, purpose: l.purpose, payMonths: l.payMonths, prospectId: l.prospectId,
      depositOn: day(l.depositOn), depositRef: l.depositRef, moneyBy: name(l.moneyById), moneyAt: l.moneyAt, approvalRequestId: l.approvalRequestId, signedOn: day(l.signedOn), createdBy: name(l.createdById),
      handover: l.handover, optionNote: l.optionNote, optionAt: l.optionAt, extensions: l.extensions, ending,
      lines: l.lines.map((x) => ({ id: x.id, unitId: x.unitId, code: x.unit.code, kind: x.unit.kind, group: x.unit.group, rent: x.rent.toString(), deposit: x.deposit.toString(), endedOn: day(x.endedOn), term: termOf(rules, x.unit.group) })),
      periods: l.periods.map((p) => ({ id: p.id, no: p.no, fromOn: day(p.fromOn), toOn: day(p.toOn), dueOn: day(p.dueOn), amount: p.amount.toString(), paidAmount: p.paidAmount.toString(), paidOn: day(p.paidOn), bankRef: p.bankRef, debt: !!p.debtAt, late: !p.paidOn && day(p.dueOn)! < today ? Math.round((Date.parse(today) - p.dueOn.getTime()) / DAY_MS) : 0 })),
      rules: { alertDays: rules.alertDays, extendDays: rules.extendDays },
      can: {
        edit: draft && can(req.auth, 'sale.lease'), money: l.status === 'DRAFT' && !l.moneyAt && can(req.auth, 'sale.confirm'), submit: l.status === 'DRAFT' && can(req.auth, 'sale.lease'),
        withdraw: l.status === 'IN_APPROVAL' && can(req.auth, 'sale.lease'), handover: l.status === 'SIGNED' && can(req.auth, 'sale.lease'), receipt: RUNNING.includes(l.status) && can(req.auth, 'sale.confirm'),
        option: l.status === 'ACTIVE' && can(req.auth, 'sale.lease', 'sale.deal'), extend: l.status === 'ACTIVE' && !!l.toOn && !(l.extensions as unknown as Extension[]).some((e) => e.status === 'IN_APPROVAL') && can(req.auth, 'sale.lease'),
        end: l.status === 'ACTIVE' && can(req.auth, 'sale.lease'), refund: l.status === 'ENDED' && !!ending && BigInt(ending.refund) > 0n && !ending.refundOn && can(req.auth, 'sale.confirm'),
        files: can(req.auth, 'sale.lease', 'sale.confirm', 'sale.ban'),
      },
    };
  }

  @Post()
  @Need('sale.lease')
  async create(@Body(body(LeaseDto)) dto: LeaseDto, @Req() req: AuthedRequest) {
    const data = await this.prepare(dto, null);
    const code = await nextCode(this.prisma.saleLease, 'HDT');
    const l = await this.prisma.saleLease.create({
      data: { ...data.lease, code, body: render(data.body, { so_hop_dong: code }), createdById: req.auth.sub, lines: { create: data.lines }, periods: { create: data.periods } },
    });
    return this.get(l.id, req);
  }

  /** A draft, or the terms of a lease taken over from before the Ban (dates and rent were not in the stock workbook). */
  @Patch(':id')
  @Need('sale.lease')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(LeaseDto)) dto: LeaseDto, @Req() req: AuthedRequest) {
    const l = await this.find(id);
    if (!(l.status === 'DRAFT' || (l.legacy && l.status === 'ACTIVE'))) throw new ConflictException('Chỉ sửa hợp đồng đang soạn; hợp đồng đã ký thay đổi bằng phụ lục.');
    if (dto.projectCode !== l.projectCode) throw new BadRequestException('Không chuyển hợp đồng sang dự án khác.');
    const data = await this.prepare(dto, l);
    const paid = await this.prisma.saleLeasePeriod.count({ where: { leaseId: id, paidAmount: { gt: 0 } } });
    if (paid && l.status === 'DRAFT') throw new ConflictException('Kế toán Ban đã xác nhận tiền; không sửa điều khoản tiền của hợp đồng nữa.');
    await this.prisma.$transaction([
      this.prisma.saleLeaseLine.deleteMany({ where: { leaseId: id } }),
      this.prisma.saleLeasePeriod.deleteMany({ where: { leaseId: id, paidAmount: 0 } }),
      this.prisma.saleLease.update({ where: { id }, data: { ...data.lease, body: render(data.body, { so_hop_dong: l.code }), lines: { create: data.lines } } }),
    ]);
    await refillPeriods(this.prisma, id);
    return this.get(id, req);
  }

  @Delete(':id')
  @Need('sale.lease')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const l = await this.find(id);
    if (l.status !== 'DRAFT') throw new ConflictException('Chỉ xoá hợp đồng đang soạn; hợp đồng đã ký thì thanh lý.');
    if (l.moneyAt) throw new ConflictException('Kế toán Ban đã xác nhận tiền cọc; không xoá được, hãy hủy bằng biên bản.');
    await this.prisma.saleLease.delete({ where: { id } });
    return { ok: true };
  }

  /** QT-08 step 6: deposit and first period in the company account, by transfer, confirmed by Kế toán Ban before signing. */
  @Post(':id/money')
  @Need('sale.confirm')
  async money(@Param('id', ParseUUIDPipe) id: string, @Body(body(MoneyDto)) dto: MoneyDto, @Req() req: AuthedRequest) {
    const l = await this.find(id);
    if (l.status !== 'DRAFT') throw new ConflictException('Chỉ xác nhận tiền cho hợp đồng chưa ký.');
    if (dto.depositOn > vnToday()) throw new BadRequestException('Ngày tiền về không được sau hôm nay.');
    const first = await this.prisma.saleLeasePeriod.findFirst({ where: { leaseId: id }, orderBy: { no: 'asc' } });
    await this.prisma.$transaction([
      this.prisma.saleLease.update({ where: { id }, data: { depositOn: new Date(dto.depositOn), depositRef: dto.depositRef, moneyById: req.auth.sub, moneyAt: new Date() } }),
      ...(first ? [this.prisma.saleLeasePeriod.update({ where: { id: first.id }, data: { paidAmount: first.amount, paidOn: new Date(dto.depositOn), bankRef: dto.firstRef } })] : []),
    ]);
    return this.get(id, req);
  }

  /** QT-08 step 7: the Giám đốc Ban signs within the authority; an edited text goes to Pháp chế and the CEO. */
  @Post(':id/submit')
  @Need('sale.lease')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const l = await this.prisma.saleLease.findUnique({ where: { id }, include: { lines: { include: { unit: { select: { code: true, group: true } } } } } });
    if (!l) throw new NotFoundException('Không tìm thấy hợp đồng thuê.');
    if (l.status !== 'DRAFT') throw new ConflictException('Hợp đồng không ở bước đang soạn.');
    if (!l.moneyAt) throw new ConflictException('Kế toán Ban chưa xác nhận tiền cọc và kỳ thuê đầu đã về tài khoản.');
    const blocked = await this.blocked(l.lines.map((x) => x.unitId), id);
    if (blocked.size) throw new ConflictException([...blocked.values()][0]);
    const rules = rulesOf((await settingOf(this.prisma, l.projectCode)).leaseRules, LEASE_RULES);
    const months = monthsBetween(day(l.fromOn)!, day(l.toOn)!);
    const over = l.lines.filter((x) => termOf(rules, x.unit.group) && months > termOf(rules, x.unit.group));
    const rent = l.lines.reduce((s, x) => s + big(x.rent), 0n);
    const request = await this.approvals.submit({
      ruleCode: l.edited ? BAN_RULE.leaseOff : BAN_RULE.lease, docRef: `SALE_LEASE/${l.code}`, link: this.link(id), amount: Number(rent), projectCode: l.projectCode, createdById: req.auth.sub,
      title: `Hợp đồng thuê ${l.code} · ${l.tenantName} · ${l.lines.length} căn · ${money(rent)}/tháng · ${months} tháng${over.length ? ` · vượt khung thời hạn nhóm ở ${over.length} căn` : ''}${l.edited ? ' · khác mẫu' : ''}`.slice(0, 300),
      payload: { leaseId: id, kind: 'LEASE' },
    });
    await this.prisma.saleLease.update({ where: { id }, data: { status: 'IN_APPROVAL', approvalRequestId: request.id } });
    return this.get(id, req);
  }

  @Post(':id/withdraw')
  @Need('sale.lease')
  async withdraw(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const l = await this.find(id);
    if (l.status !== 'IN_APPROVAL' || !l.approvalRequestId) throw new ConflictException('Hợp đồng không ở bước chờ duyệt.');
    await this.approvals.cancel(l.approvalRequestId, req.auth.sub);
    await this.prisma.saleLease.update({ where: { id }, data: { status: 'DRAFT', approvalRequestId: null } });
    return this.get(id, req);
  }

  /** QT-08 step 8 (BM-11): the units go to the tenant with their condition, meter readings and photos; the board shows them leased. */
  @Post(':id/handover')
  @Need('sale.lease')
  async handover(@Param('id', ParseUUIDPipe) id: string, @Body(body(HandoverDto)) dto: HandoverDto, @Req() req: AuthedRequest) {
    const l = await this.prisma.saleLease.findUnique({ where: { id }, include: { lines: true } });
    if (!l) throw new NotFoundException('Không tìm thấy hợp đồng thuê.');
    if (l.status !== 'SIGNED') throw new ConflictException('Chỉ bàn giao hợp đồng đã ký.');
    if (dto.on > vnToday()) throw new BadRequestException('Ngày bàn giao không được sau hôm nay.');
    if (!(await filesOn(this.prisma, 'salelease', id))) throw new ConflictException('Đính kèm ảnh hiện trạng trước khi lập biên bản bàn giao.');
    const ids = l.lines.filter((x) => !x.endedOn).map((x) => x.unitId);
    await this.prisma.$transaction([
      this.prisma.saleLease.update({ where: { id }, data: { status: 'ACTIVE', handover: { ...dto, byId: req.auth.sub } as unknown as Prisma.InputJsonValue } }),
      this.prisma.saleUnit.updateMany({ where: { id: { in: ids }, status: { in: ['AVAILABLE', 'NOT_LAUNCHED'] } }, data: { status: 'LEASED' } }),
      this.prisma.saleUnit.updateMany({ where: { id: { in: ids } }, data: { leasedTo: l.tenantName } }),
      ...(l.prospectId ? [this.prisma.saleLeaseProspect.update({ where: { id: l.prospectId }, data: { status: 'LEASED' } })] : []),
    ]);
    return this.get(id, req);
  }

  /** BM-11 or, after the return, the record of what came back; text for printing. */
  @Get(':id/record')
  @Need('sale.view')
  async record(@Param('id', ParseUUIDPipe) id: string) {
    const l = await this.prisma.saleLease.findUnique({ where: { id }, include: { lines: { include: { unit: { select: { code: true } } } } } });
    if (!l?.handover) throw new ConflictException('Hợp đồng chưa có biên bản bàn giao.');
    const h = l.handover as unknown as HandoverDto;
    const e = l.ending as unknown as Ending | null;
    const rows = (h.items ?? []).map((x, i) => {
      const back = e?.items.find((y) => y.item === x.item);
      return `${i + 1}. ${x.item}: ${x.state || '—'}${e ? ` | khi hoàn trả: ${back?.state || '—'}${back?.deduction ? ` | khấu trừ ${money(back.deduction)}` : ''}` : ''}`;
    });
    const deposit = l.lines.reduce((s, x) => s + big(x.deposit), 0n);
    return {
      title: `Biên bản bàn giao sản phẩm thuê ${l.code}`,
      body: [
        'BIÊN BẢN BÀN GIAO / HOÀN TRẢ SẢN PHẨM THUÊ (BM-11)', '', `Hợp đồng thuê số: ${l.code}`, `Người thuê: ${l.tenantName}`, `Sản phẩm: ${l.lines.map((x) => x.unit.code).join(', ')}`,
        `Ngày bàn giao: ${vnDate(h.on)}${e ? ` · Ngày hoàn trả: ${vnDate(e.returnedOn)}` : ''}`, '', ...rows,
        `Chỉ số điện: ${h.electricity ?? '—'}${e ? ` | khi hoàn trả: ${e.electricity ?? '—'}` : ''}`, `Chỉ số nước: ${h.water ?? '—'}${e ? ` | khi hoàn trả: ${e.water ?? '—'}` : ''}`,
        ...(e ? ['', `Tiền cọc: ${money(deposit)}`, `Tổng khấu trừ: ${money(BigInt(e.deductions))}`, `Số hoàn lại cho người thuê: ${money(BigInt(e.refund))}`] : []),
        '', h.note ?? '', '', 'NGƯỜI THUÊ                    QUẢN LÝ TÀI SẢN CHO THUÊ                    DUYỆT HOÀN CỌC – GIÁM ĐỐC BAN',
      ].join('\n'),
    };
  }

  /** BM-21 for a lease, printed to be signed before the liquidation is sent; the amounts come from the liquidation once entered. */
  @Get(':id/liquidation')
  @Need('sale.view')
  async liquidation(@Param('id', ParseUUIDPipe) id: string) {
    const l = await this.prisma.saleLease.findUnique({ where: { id }, include: { lines: { include: { unit: { select: { code: true } } } }, periods: true } });
    if (!l) throw new NotFoundException('Không tìm thấy hợp đồng thuê.');
    const e = l.ending as unknown as Ending | null;
    const deposit = l.lines.reduce((s, x) => s + big(x.deposit), 0n);
    const paid = l.periods.reduce((s, x) => s + big(x.paidAmount), 0n);
    const owed = l.periods.filter((x) => day(x.dueOn)! <= vnToday()).reduce((s, x) => s + big(x.amount) - big(x.paidAmount), 0n);
    const blank = '........................';
    return {
      title: `Biên bản thanh lý hợp đồng thuê ${l.code}`,
      body: [
        'BIÊN BẢN THANH LÝ HỢP ĐỒNG THUÊ (BM-21)', '', `Hợp đồng thuê số: ${l.code}${l.signedOn ? `, ký ngày ${vnDate(day(l.signedOn))}` : ''}`, `Bên thuê: ${l.tenantName}${l.tenantIdNo ? ` · CCCD/MST ${l.tenantIdNo}` : ''}`,
        `Sản phẩm: ${l.lines.map((x) => x.unit.code).join(', ')}`, '', `1. Lý do và căn cứ thanh lý: ${e?.reason ?? blank}`, `2. Ngày hoàn trả sản phẩm: ${e ? vnDate(e.returnedOn) : blank}`, '',
        '3. Tình hình thực hiện đến ngày thanh lý', `   Tiền thuê bên thuê đã thanh toán: ${money(paid)}`, `   Tiền đặt cọc: ${money(deposit)}`, `   Tiền thuê đến hạn còn nợ: ${money(owed)}`,
        `   Khoản khấu trừ theo hợp đồng (hư hỏng, điện nước): ${e ? money(BigInt(e.deductions)) : blank}`, `   Số tiền hoàn lại: ${e ? money(BigInt(e.refund)) : blank}`, '',
        '4. Hoàn tiền bằng chuyển khoản vào tài khoản đứng tên bên thuê sau khi biên bản được ký và thanh lý được duyệt.', '5. Bên thuê bàn giao lại sản phẩm theo biên bản hoàn trả (BM-11).',
        '6. Hai bên không còn quyền, nghĩa vụ nào khác theo hợp đồng thuê và không khiếu nại về sau.', '', 'BÊN THUÊ                                        BÊN CHO THUÊ',
      ].join('\n'),
    };
  }

  /** QT-09 step 2: rent in by transfer, recorded by Kế toán Ban against one period. */
  @Post('periods/:periodId/receipt')
  @Need('sale.confirm')
  async receipt(@Param('periodId', ParseUUIDPipe) periodId: string, @Body(body(ReceiptDto)) dto: ReceiptDto, @Req() req: AuthedRequest) {
    const p = await this.prisma.saleLeasePeriod.findUnique({ where: { id: periodId }, include: { lease: { select: { status: true, projectCode: true } } } });
    if (!p) throw new NotFoundException('Không tìm thấy kỳ thuê.');
    await assertBanOpen(this.prisma, p.lease.projectCode, dto.paidOn, req.auth.sub);
    if (!RUNNING.includes(p.lease.status)) throw new ConflictException('Hợp đồng thuê chưa ký hoặc đã thanh lý.');
    if (dto.paidOn > vnToday()) throw new BadRequestException('Ngày tiền về không được sau hôm nay.');
    const left = big(p.amount) - big(p.paidAmount);
    if (BigInt(dto.amount) > left) throw new BadRequestException(`Kỳ ${p.no} chỉ còn phải thu ${money(left)}.`);
    const paid = big(p.paidAmount) + BigInt(dto.amount);
    await this.prisma.saleLeasePeriod.update({ where: { id: periodId }, data: { paidAmount: paid.toString(), paidOn: paid === big(p.amount) ? new Date(dto.paidOn) : null, bankRef: [p.bankRef, dto.bankRef].filter(Boolean).join('; ') } });
    return this.get(p.leaseId, req);
  }

  /** BM-13: the rent notice or reminder for one period. */
  @Get('periods/:periodId/notice')
  @Need('sale.view')
  async notice(@Param('periodId', ParseUUIDPipe) periodId: string) {
    const p = await this.prisma.saleLeasePeriod.findUnique({ where: { id: periodId }, include: { lease: { include: { lines: { include: { unit: { select: { code: true } } } } } } } });
    if (!p) throw new NotFoundException('Không tìm thấy kỳ thuê.');
    const s = await settingOf(this.prisma, p.lease.projectCode);
    const today = vnToday();
    const late = Math.max(0, Math.round((Date.parse(today) - p.dueOn.getTime()) / DAY_MS));
    const units = p.lease.lines.map((x) => x.unit.code).join(', ');
    return {
      title: `Thông báo thanh toán tiền thuê ${p.lease.code} kỳ ${p.no}`,
      body: [
        `${late ? (late > 10 ? 'NHẮC NỢ LẦN 2' : 'NHẮC NỢ LẦN 1') : 'THÔNG BÁO THANH TOÁN'} (BM-13)`, '', `Ngày: ${vnDate(today)}`, `Kính gửi: ${p.lease.tenantName}`, `Địa chỉ: ${p.lease.tenantAddress || '—'}`,
        `Hợp đồng thuê số ${p.lease.code} · sản phẩm ${units}`, '', `Kỳ ${p.no}: từ ${vnDate(day(p.fromOn))} đến ${vnDate(day(p.toOn))}`, `Hạn thanh toán: ${vnDate(day(p.dueOn))}`,
        `Số tiền phải thanh toán: ${money(big(p.amount) - big(p.paidAmount))}`, `Số ngày quá hạn: ${late}`, '', `Tài khoản nhận: ${s.account || '—'}`, `Nội dung chuyển khoản: ${units} – ${p.lease.tenantName} – kỳ ${p.no}`,
        '', 'Trường hợp Quý khách đã thanh toán, xin bỏ qua thông báo này và gửi lại chứng từ để Ban đối chiếu.', '', `NGƯỜI LẬP${late > 10 ? '                    GIÁM ĐỐC BAN' : ''}`,
      ].join('\n'),
    };
  }

  /** QT-09 step 5: renew, end or offer to the tenant, decided and recorded before the expiry alert runs out. */
  @Post(':id/option')
  @Need('sale.lease', 'sale.deal')
  async option(@Param('id', ParseUUIDPipe) id: string, @Body(body(OptionDto)) dto: OptionDto, @Req() req: AuthedRequest) {
    const l = await this.find(id);
    if (l.status !== 'ACTIVE') throw new ConflictException('Chỉ chọn phương án cho hợp đồng đang thuê.');
    await this.prisma.saleLease.update({ where: { id }, data: { option: dto.option, optionNote: dto.note ?? '', optionAt: new Date() } });
    return this.get(id, req);
  }

  /** QT-09 step 6: the extension appendix keeps the sale clause (a legacy lease gains it), at the current rent, signed by the Giám đốc Ban. */
  @Post(':id/extend')
  @Need('sale.lease')
  async extend(@Param('id', ParseUUIDPipe) id: string, @Body(body(ExtendDto)) dto: ExtendDto, @Req() req: AuthedRequest) {
    const l = await this.find(id);
    if (l.status !== 'ACTIVE' || !l.toOn) throw new ConflictException('Chỉ gia hạn hợp đồng đang thuê đã có ngày hết hạn.');
    if (!dto.saleClause) throw new BadRequestException('Phụ lục gia hạn phải giữ điều khoản bán.');
    if (dto.toOn <= day(l.toOn)!) throw new BadRequestException('Ngày hết hạn mới phải sau ngày hết hạn hiện tại.');
    const exts = l.extensions as unknown as Extension[];
    if (exts.some((e) => e.status === 'IN_APPROVAL')) throw new ConflictException('Đang có phụ lục gia hạn chờ duyệt.');
    const no = exts.length + 1;
    const request = await this.approvals.submit({
      ruleCode: BAN_RULE.lease, docRef: `SALE_LEASE/${l.code}/PL${no}`, link: this.link(id), amount: 0, projectCode: l.projectCode, createdById: req.auth.sub,
      title: `Phụ lục gia hạn ${no} hợp đồng thuê ${l.code} · ${l.tenantName} · đến ${vnDate(dto.toOn)} · giá thuê ${dto.percent >= 0 ? '+' : ''}${dto.percent} %${l.legacy ? ' · bổ sung điều khoản bán' : ''}`.slice(0, 300),
      payload: { leaseId: id, kind: 'EXTENSION', no },
    });
    await this.prisma.saleLease.update({ where: { id }, data: { extensions: [...exts, { no, toOn: dto.toOn, percent: dto.percent, status: 'IN_APPROVAL', requestId: request.id, signedOn: null }] } });
    return this.get(id, req);
  }

  /**
   * QT-09 step 7: the units come back, the return record is compared with the handover one, the deposit settled. Sent to the
   * Giám đốc Ban only with the liquidation record (BM-21) signed and on file; the refund is paid after the approval.
   */
  @Post(':id/end')
  @Need('sale.lease')
  async end(@Param('id', ParseUUIDPipe) id: string, @Body(body(EndDto)) dto: EndDto, @Req() req: AuthedRequest) {
    const l = await this.prisma.saleLease.findUnique({ where: { id }, include: { lines: true } });
    if (!l) throw new NotFoundException('Không tìm thấy hợp đồng thuê.');
    if (l.status !== 'ACTIVE') throw new ConflictException('Chỉ thanh lý hợp đồng đang thuê.');
    if (dto.returnedOn > vnToday() || dto.signedOn > vnToday()) throw new BadRequestException('Ngày không được sau hôm nay.');
    if (!(await filesOn(this.prisma, 'salelease', id))) throw new ConflictException('Đính kèm biên bản thanh lý đã ký trước khi trình.');
    const deposit = l.lines.reduce((s, x) => s + big(x.deposit), 0n);
    const deductions = dto.items.reduce((s, x) => s + BigInt(x.deduction ?? 0), 0n);
    if (BigInt(dto.refund) + deductions > deposit) throw new BadRequestException(`Hoàn lại cộng khấu trừ không vượt tiền cọc ${money(deposit)}.`);
    const request = await this.approvals.submit({
      ruleCode: BAN_RULE.leaseEnd, docRef: `SALE_LEASE_END/${l.code}`, link: this.link(id), amount: dto.refund, projectCode: l.projectCode, createdById: req.auth.sub,
      title: `Thanh lý hợp đồng thuê ${l.code} · ${l.tenantName} · hoàn cọc ${money(BigInt(dto.refund))} · khấu trừ ${money(deductions)}`.slice(0, 300), payload: { leaseId: id },
    });
    const ending: Ending = { reason: dto.reason, returnedOn: dto.returnedOn, signedOn: dto.signedOn, items: dto.items, electricity: dto.electricity ?? null, water: dto.water ?? null, deductions: deductions.toString(), refund: String(dto.refund), requestId: request.id };
    await this.prisma.saleLease.update({ where: { id }, data: { status: 'ENDING', ending: ending as unknown as Prisma.InputJsonValue } });
    return this.get(id, req);
  }

  @Post(':id/refund')
  @Need('sale.confirm')
  async refund(@Param('id', ParseUUIDPipe) id: string, @Body(body(RefundDto)) dto: RefundDto, @Req() req: AuthedRequest) {
    const l = await this.find(id);
    const e = l.ending as unknown as Ending | null;
    if (l.status !== 'ENDED' || !e) throw new ConflictException('Hoàn cọc sau khi Giám đốc Ban duyệt thanh lý.');
    if (dto.refundOn > vnToday() || dto.refundOn < e.signedOn) throw new BadRequestException('Ngày hoàn cọc từ ngày ký biên bản thanh lý đến hôm nay.');
    if (BigInt(e.refund) > 0n && !dto.refundRef) throw new BadRequestException('Ghi mã giao dịch chuyển khoản hoàn cọc.');
    await this.prisma.saleLease.update({ where: { id }, data: { ending: { ...e, refundOn: dto.refundOn, refundRef: dto.refundRef ?? '' } as unknown as Prisma.InputJsonValue } });
    return this.get(id, req);
  }

  /**
   * Leases signed before the Ban: every unit the stock workbook shows LEASED and no lease holds yet becomes one lease per tenant
   * and project, flagged legacy (no sale clause). Running it again adds only units still missing.
   */
  @Post('import')
  @HttpCode(200)
  @Need('sale.lease')
  async import(@Body(body(ImportDto)) dto: ImportDto, @Req() req: AuthedRequest) {
    if (!(await isBan(this.prisma, dto.projectCode))) throw new ConflictException('Nạp hợp đồng thuê cũ cho dự án của Ban.');
    const units = await this.prisma.saleUnit.findMany({ where: { projectCode: dto.projectCode, status: 'LEASED', leasedTo: { not: '' }, leaseLines: { none: { endedOn: null, lease: { status: { in: LIVE_LEASE } } } } }, select: { id: true, leasedTo: true } });
    const byTenant = new Map<string, string[]>();
    for (const u of units) byTenant.set(u.leasedTo, [...(byTenant.get(u.leasedTo) ?? []), u.id]);
    let created = 0, added = 0;
    for (const [tenant, ids] of byTenant) {
      const open = await this.prisma.saleLease.findFirst({ where: { projectCode: dto.projectCode, tenantName: tenant, legacy: true, status: 'ACTIVE' } });
      if (open) {
        await this.prisma.saleLeaseLine.createMany({ data: ids.map((unitId) => ({ leaseId: open.id, unitId, rent: 0 })), skipDuplicates: true });
        added += ids.length;
        continue;
      }
      const code = await nextCode(this.prisma.saleLease, 'HDT');
      await this.prisma.saleLease.create({
        data: {
          code, projectCode: dto.projectCode, tenantName: tenant, tenantKind: /công ty|cty|tnhh|cổ phần/i.test(tenant) ? 'COMPANY' : 'PERSON', fromOn: new Date(vnToday()), legacy: true, saleClause: false,
          status: 'ACTIVE', search: searchText(code, tenant), createdById: req.auth.sub, lines: { create: ids.map((unitId) => ({ unitId, rent: 0 })) },
        },
      });
      created++;
      added += ids.length;
    }
    return { leases: created, units: added };
  }

  private async signed(requestId: string) {
    const l = await this.prisma.saleLease.findFirst({ where: { OR: [{ approvalRequestId: requestId, status: 'IN_APPROVAL' }, { extensions: { array_contains: [{ requestId }] } }] }, include: { lines: true } });
    if (!l) return;
    const today = vnToday();
    if (l.approvalRequestId === requestId && l.status === 'IN_APPROVAL') {
      await this.prisma.saleLease.update({ where: { id: l.id }, data: { status: 'SIGNED', signedOn: new Date(today) } });
      await this.tell(l, `Hợp đồng thuê ${l.code} đã được ký`, 'Lập biên bản bàn giao kèm ảnh hiện trạng.');
      return;
    }
    const exts = l.extensions as unknown as Extension[];
    const e = exts.find((x) => x.requestId === requestId && x.status === 'IN_APPROVAL');
    if (!e || !l.toOn) return;
    const factor = BigInt(Math.round((100 + e.percent) * 100));
    const live = l.lines.filter((x) => !x.endedOn);
    const rents = live.map((x) => ({ id: x.id, rent: ((big(x.rent) * factor) / 10_000n / 1000n) * 1000n }));
    const last = await this.prisma.saleLeasePeriod.findFirst({ where: { leaseId: l.id }, orderBy: { no: 'desc' } });
    const next = periods(addDays(day(l.toOn)!, 1), e.toOn, l.payMonths, rents.map((r) => ({ rent: r.rent, endedOn: null })), (last?.no ?? 0) + 1);
    await this.prisma.$transaction([
      ...rents.map((r) => this.prisma.saleLeaseLine.update({ where: { id: r.id }, data: { rent: r.rent.toString() } })),
      this.prisma.saleLeasePeriod.createMany({ data: next.map((p) => periodRow(l.id, p)) }),
      this.prisma.saleLease.update({ where: { id: l.id }, data: { toOn: new Date(e.toOn), saleClause: true, legacy: false, option: null, extensions: exts.map((x) => (x === e ? { ...x, status: 'SIGNED', signedOn: today } : x)) } }),
    ]);
    await this.tell(l, `Phụ lục gia hạn hợp đồng thuê ${l.code} đã được ký`, `Đến ${vnDate(e.toOn)}`);
  }

  private async ended(requestId: string) {
    const l = await this.prisma.saleLease.findFirst({ where: { status: 'ENDING', ending: { path: ['requestId'], equals: requestId } }, include: { lines: true } });
    if (!l) return;
    const e = l.ending as unknown as Ending;
    const ids = l.lines.filter((x) => !x.endedOn).map((x) => x.unitId);
    await this.prisma.$transaction([
      this.prisma.saleLeaseLine.updateMany({ where: { leaseId: l.id, endedOn: null }, data: { endedOn: new Date(e.returnedOn) } }),
      this.prisma.saleLeasePeriod.deleteMany({ where: { leaseId: l.id, paidAmount: 0, fromOn: { gt: new Date(e.returnedOn) } } }),
      this.prisma.saleUnit.updateMany({ where: { id: { in: ids }, status: 'LEASED' }, data: { status: 'AVAILABLE' } }),
      this.prisma.saleUnit.updateMany({ where: { id: { in: ids } }, data: { leasedTo: '' } }),
      this.prisma.saleLease.update({ where: { id: l.id }, data: { status: 'ENDED' } }),
    ]);
    await this.tell(l, `Thanh lý hợp đồng thuê ${l.code} đã được duyệt`, BigInt(e.refund) > 0n ? `Kế toán Ban hoàn cọc ${money(BigInt(e.refund))}.` : 'Sản phẩm trở lại để cho thuê hoặc bán.');
  }

  /** Requests rejected or withdrawn from the approvals screen: the lease goes back a step. */
  private async catchUp() {
    const waiting = await this.prisma.saleLease.findMany({ where: { OR: [{ status: { in: ['IN_APPROVAL', 'ENDING'] } }, { extensions: { array_contains: [{ status: 'IN_APPROVAL' }] } }] }, select: { id: true, status: true, approvalRequestId: true, ending: true, extensions: true } });
    const ids = waiting.flatMap((w) => [w.approvalRequestId, (w.ending as unknown as Ending | null)?.requestId ?? null, ...(w.extensions as unknown as Extension[]).filter((e) => e.status === 'IN_APPROVAL').map((e) => e.requestId)]);
    const gone = await lapsed(this.prisma, ids);
    if (!gone.size) return;
    for (const w of waiting) {
      if (w.status === 'IN_APPROVAL' && w.approvalRequestId && gone.has(w.approvalRequestId)) await this.prisma.saleLease.update({ where: { id: w.id }, data: { status: 'DRAFT', approvalRequestId: null } });
      const e = w.ending as unknown as Ending | null;
      if (w.status === 'ENDING' && e && gone.has(e.requestId)) await this.prisma.saleLease.update({ where: { id: w.id }, data: { status: 'ACTIVE', ending: Prisma.DbNull } });
      const exts = w.extensions as unknown as Extension[];
      if (exts.some((x) => x.status === 'IN_APPROVAL' && gone.has(x.requestId))) await this.prisma.saleLease.update({ where: { id: w.id }, data: { extensions: exts.filter((x) => !(x.status === 'IN_APPROVAL' && gone.has(x.requestId))) } });
    }
  }

  /** Why each unit may not go into a lease now (QT-08 control point), or nothing when it may. */
  private async blocked(unitIds: string[], leaseId: string | null) {
    const units = await this.prisma.saleUnit.findMany({ where: { id: { in: unitIds } }, select: { id: true, code: true, status: true, legalLevel: true, bookings: { where: { status: { in: ['PENDING_APPROVAL', 'HELD', 'DEPOSITED'] } }, select: { id: true } }, leaseLines: { where: { endedOn: null, lease: { status: { in: LIVE_LEASE }, ...(leaseId && { id: { not: leaseId } }) } }, select: { lease: { select: { code: true } } } } } });
    const out = new Map<string, string>();
    for (const u of units) {
      const why = u.bookings.length || ['RESERVED', 'DEPOSITED'].includes(u.status) ? `Căn ${u.code} đang giữ chỗ hoặc đã cọc bán: không cho thuê.`
        : ['CONTRACTED', 'HANDED_OVER', 'TITLED'].includes(u.status) ? `Căn ${u.code} đã bán.`
          : u.status === 'BLOCKED' ? `Căn ${u.code} đang khóa.`
            : u.leaseLines[0] ? `Căn ${u.code} đang trong hợp đồng thuê ${u.leaseLines[0].lease.code}.`
              : u.legalLevel !== 'READY' && u.legalLevel !== 'READY_NOTED' ? `Căn ${u.code} chưa được Pháp chế xác nhận đủ điều kiện pháp lý.` : null;
      if (why) out.set(u.id, why);
    }
    return out;
  }

  private async prepare(dto: LeaseDto, l: SaleLease | null) {
    const legacy = !!l?.legacy;
    if (!(await isBan(this.prisma, dto.projectCode))) throw new ConflictException('Cho thuê áp dụng cho dự án của Ban.');
    if (!dto.saleClause && !legacy) throw new BadRequestException('Hợp đồng thuê ký mới phải có điều khoản bán.');
    if (!dto.toOn && !legacy) throw new BadRequestException('Chọn ngày hết hạn thuê.');
    if (dto.toOn && dto.toOn < dto.fromOn) throw new BadRequestException('Ngày hết hạn phải sau ngày bắt đầu.');
    const ids = dto.lines.map((x) => x.unitId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Mỗi căn chỉ ghi một lần.');
    const units = await this.prisma.saleUnit.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, kind: true, projectCode: true } });
    if (units.length !== ids.length || units.some((u) => u.projectCode !== dto.projectCode)) throw new BadRequestException('Có căn không thuộc dự án.');
    if (!legacy) {
      const blocked = await this.blocked(ids, l?.id ?? null);
      if (blocked.size) throw new ConflictException([...blocked.values()][0]);
      if (!(await this.prisma.saleLeasePrice.count({ where: { projectCode: dto.projectCode, status: 'ACTIVE' } }))) throw new ConflictException('Dự án chưa có bảng giá thuê được duyệt.');
      if (dto.lines.some((x) => x.rent <= 0)) throw new BadRequestException('Ghi giá thuê từng căn.');
    }
    if (dto.prospectId) {
      const p = await this.prisma.saleLeaseProspect.findUnique({ where: { id: dto.prospectId } });
      if (!p || p.projectCode !== dto.projectCode) throw new BadRequestException('Không tìm thấy khách thuê của dự án.');
      if (!p.checkedAt) throw new ConflictException('Khách thuê chưa có phiếu kiểm tra (giấy tờ, mục đích thuê, khả năng thanh toán).');
    }
    const project = await this.prisma.project.findUnique({ where: { code: dto.projectCode }, select: { name: true } });
    const t = legacy ? null : await leaseTemplate(this.prisma);
    if (!legacy && !t) throw new ConflictException('Pháp chế chưa ban hành mẫu hợp đồng thuê.');
    const rent = dto.lines.reduce((s, x) => s + BigInt(x.rent), 0n);
    const deposit = dto.lines.reduce((s, x) => s + BigInt(x.deposit), 0n);
    const code = new Map(units.map((u) => [u.id, u]));
    const drawn = t ? render(t.body, {
      ten_khach: dto.tenantName, cccd: dto.tenantIdNo ?? '', dia_chi: dto.tenantAddress ?? '', dien_thoai: dto.tenantPhone ?? '', muc_dich: dto.purpose ?? '', du_an: project?.name ?? dto.projectCode,
      san_pham: dto.lines.map((x) => `- ${code.get(x.unitId)!.code} (${code.get(x.unitId)!.kind}): ${money(BigInt(x.rent))}/tháng, cọc ${money(BigInt(x.deposit))}`).join('\n'),
      tu_ngay: vnDate(dto.fromOn), den_ngay: vnDate(dto.toOn), gia_thue: money(rent), ky_thanh_toan: String(dto.payMonths), tien_coc: money(deposit),
    }) : '';
    const body = dto.body?.trim() ? dto.body : drawn;
    const norm = (x: string) => x.replace(/\s+/g, ' ').trim();
    // The form sends the text only when someone changed it; the same text with the lease number filled in is not an edit.
    const edited = !!t && !!dto.body?.trim() && ![drawn, render(drawn, { so_hop_dong: l?.code ?? '' })].some((x) => norm(x) === norm(dto.body!));
    const lineRows = dto.lines.map((x) => ({ unitId: x.unitId, rent: x.rent, deposit: x.deposit }));
    const terms: PeriodLine[] = dto.lines.map((x) => ({ rent: BigInt(x.rent), endedOn: null }));
    return {
      lease: {
        projectCode: dto.projectCode, prospectId: dto.prospectId ?? null, tenantName: dto.tenantName, tenantKind: dto.tenantKind, tenantIdNo: dto.tenantIdNo ?? '', tenantPhone: dto.tenantPhone ?? '',
        tenantAddress: dto.tenantAddress ?? '', purpose: dto.purpose ?? '', fromOn: new Date(dto.fromOn), toOn: dto.toOn ? new Date(dto.toOn) : null, payMonths: dto.payMonths,
        templateId: t?.id ?? l?.templateId ?? null, edited, saleClause: dto.saleClause, search: searchText(l?.code ?? '', dto.tenantName, dto.tenantPhone, ...units.map((u) => u.code)),
      },
      body, lines: lineRows,
      periods: dto.toOn ? periods(dto.fromOn, dto.toOn, dto.payMonths, terms).map((p) => ({ no: p.no, fromOn: new Date(p.fromOn), toOn: new Date(p.toOn), dueOn: new Date(p.dueOn), amount: p.amount.toString() })) : [],
    };
  }

  private async tell(l: SaleLease, title: string, text: string) {
    const people = [l.createdById, ...(await holdersOf(this.prisma, BAN_LEASE, BAN_ACCOUNTANT, BAN_HEAD))];
    await this.notifications.notify([...new Set(people)], { title, body: text, link: this.link(l.id) });
  }

  private link = (id: string) => `/cho-thue/${id}`;

  private async find(id: string) {
    const l = await this.prisma.saleLease.findUnique({ where: { id } });
    if (!l) throw new NotFoundException('Không tìm thấy hợp đồng thuê.');
    return l;
  }

  private view(l: SaleLease) {
    return {
      id: l.id, code: l.code, projectCode: l.projectCode, tenantName: l.tenantName, tenantKind: l.tenantKind, status: l.status, statusLabel: LEASE_LABEL[l.status], legacy: l.legacy, saleClause: l.saleClause,
      fromOn: day(l.fromOn), toOn: day(l.toOn), option: l.option, optionLabel: l.option ? OPTION_LABEL[l.option] : null,
    };
  }
}
