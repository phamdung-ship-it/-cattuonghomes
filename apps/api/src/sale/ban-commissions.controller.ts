import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsInt, IsNumber, IsObject, IsOptional, IsString, IsUUID, Length, Matches, Max, Min, ValidateNested } from 'class-validator';
import { Transform } from 'class-transformer';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { paged, pageArgs, type ListQuery, textWhere } from '../common/list';
import type { Prisma, SaleBanCommissionLine } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { BAN_HEAD, isBan } from './ban';
import { banSheetLines, defaultPoints, payeeOf, sellingCost, type Draft } from './ban-commission';
import { banWide } from './ban-rules';
import { agentOf, big, filesOn, holdersOf, vnToday } from './common';
import { money } from './deal';
import { namesOf } from './leads';
import { kpiPoints } from './ban-kpi.controller';

export const BAN_COMMISSION_RULE = { staff: 'SALE_COMMISSION_BAN', head: 'SALE_COMMISSION_HEAD_BAN' } as const;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const FINANCE = ['HOME-FIN-01', 'HOME-FIN-02'];
const CONFIRMABLE = ['PUBLISHED', 'IN_APPROVAL', 'APPROVED', 'CHECKED'];
export const LINE_KIND: Record<string, string> = {
  DIRECT: 'Hoa hồng trực tiếp', AGENT_STAFF: 'Hoa hồng quản lý đại lý', HARD: 'Thưởng hàng khó bán', SUPPORT: 'Quỹ hỗ trợ bán hàng', HEAD: 'Hoa hồng quản lý', EMULATION: 'Quỹ thi đua',
  AGENT_FEE: 'Phí môi giới đại lý', LEASE_NEW: 'Hoa hồng cho thuê', LEASE_RENEW: 'Hoa hồng gia hạn thuê', TITLE: 'Thưởng sổ đỏ', TITLE_BOOST: 'Thưởng thêm khi đạt chỉ tiêu sổ đỏ',
  LIST_PRICE: 'Thưởng bán đúng giá niêm yết', REFERRAL: 'Khách cũ giới thiệu', OCCUPANCY: 'Thưởng lấp đầy quý', CLAWBACK: 'Thu hồi do thanh lý', CARRY: 'Thu hồi kỳ trước còn trừ', CARRY_NEXT: 'Chuyển trừ kỳ sau',
};

class MonthDto {
  @Matches(MONTH, { message: 'Chọn tháng.' }) month!: string;
}
class PointsDto {
  @IsObject() points!: Record<string, number>;
}
class ComplaintDto {
  @Transform(lines) @IsString() @Length(5, 1000) complaint!: string;
}
class AnswerDto {
  @Transform(lines) @IsString() @Length(2, 1000) answer!: string;
  @IsOptional() @IsInt() @Min(-1_000_000_000_000) @Max(1_000_000_000_000) amount?: number;
}
class ConfirmDto {
  @Transform(trim) @IsString() @Length(1, 50) invoiceNo!: string;
}
class PaidDto {
  @IsDateString({ strict: true }) paidOn!: string;
}
class ShareDto {
  @IsUUID() userId!: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(100) percent!: number;
}
class SharesDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => ShareDto) shares!: ShareDto[];
}

const link = (id: string) => `/hoa-hong-ban/${id}`;
const draftRow = (sheetId: string, d: Draft) => ({ sheetId, kind: d.kind, userId: d.userId ?? null, agentId: d.agentId ?? null, contractId: d.contractId ?? null, leaseId: d.leaseId ?? null, milestone: d.milestone ?? null, ref: d.ref, base: d.base.toString(), rate: d.rate, amount: d.amount.toString() });
/** Lines a person or agent is paid (the emulation fund has no payee). */
const payable = (ls: SaleBanCommissionLine[]) => ls.filter((l) => l.userId || l.agentId);

/**
 * QT-12 for Ban projects (Chương IV): Kế toán Ban draws the month's sheet, publishes each person's lines for the complaint
 * days, then sends the staff part to the Giám đốc Ban and the Giám đốc Ban's own part to the CEO; finance checks and pays,
 * an agent's fee only once the agent confirmed its lines and its invoice is on file. Khối projects keep SALE_COMMISSION.
 */
@Controller('sale/ban-commissions')
export class SaleBanCommissionsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {
    approvals.onApproved(BAN_COMMISSION_RULE.staff, (r) => this.approved(r.id, 'staffApprovedAt'));
    approvals.onApproved(BAN_COMMISSION_RULE.head, (r) => this.approved(r.id, 'headApprovedAt'));
  }

  @Get()
  @Need('sale.view')
  async list(@Query() q: ListQuery) {
    await this.release();
    const where = textWhere(q.q, ['month']);
    const page = await paged(this.prisma.saleBanCommission.findMany({ where, ...pageArgs(q, ['month'], 'month:desc'), include: { _count: { select: { lines: true } } } }), this.prisma.saleBanCommission.count({ where }));
    return { ...page, items: page.items.map(({ _count, ...s }) => ({ ...s, total: s.total.toString(), lines: _count.lines })), cost: await sellingCost(this.prisma, vnToday().slice(0, 4)) };
  }

  /** Every person's own lines, published or later: the desk «Hoa hồng của tôi»; an agent's account sees its agent's fee lines. */
  @Get('mine')
  @UseGuards(AccessTokenGuard)
  async mine(@Req() req: AuthedRequest) {
    const agent = await agentOf(this.prisma, req.auth.sub);
    const rows = await this.prisma.saleBanCommissionLine.findMany({
      where: { sheet: { status: { not: 'DRAFT' } }, ...(agent ? { agentId: agent } : { userId: req.auth.sub }) },
      include: { sheet: { select: { id: true, month: true, status: true, complainBy: true } } }, orderBy: [{ sheet: { month: 'desc' } }, { kind: 'asc' }], take: 300,
    });
    const now = new Date();
    return rows.map((l) => ({
      ...this.view(l), month: l.sheet.month, sheetStatus: l.sheet.status, complainBy: l.sheet.complainBy,
      canComplain: !agent && l.sheet.status === 'PUBLISHED' && !!l.sheet.complainBy && l.sheet.complainBy > now && !l.complaint,
      canConfirm: !!agent && l.kind === 'AGENT_FEE' && !l.confirmedAt && CONFIRMABLE.includes(l.sheet.status),
    }));
  }

  @Get(':id')
  @Need('sale.view')
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const s = await this.find(id);
    const ls = await this.prisma.saleBanCommissionLine.findMany({ where: { sheetId: id }, orderBy: [{ kind: 'asc' }, { ref: 'asc' }] });
    const names = await namesOf(this.prisma, [...ls.map((l) => l.userId), ...Object.keys(s.points as object)]);
    const agents = new Map((await this.prisma.saleAgent.findMany({ where: { id: { in: ls.map((l) => l.agentId).filter((x): x is string => !!x) } }, select: { id: true, name: true } })).map((a) => [a.id, a.name]));
    const people = new Map<string, { key: string; name: string; total: bigint; lines: number; complaints: number }>();
    for (const l of payable(ls)) {
      const key = payeeOf(l)!;
      const p = people.get(key) ?? { key, name: l.userId ? names.get(l.userId) ?? '' : agents.get(l.agentId!) ?? '', total: 0n, lines: 0, complaints: 0 };
      p.total += big(l.amount);
      p.lines++;
      if (l.complaint && !l.answer) p.complaints++;
      people.set(key, p);
    }
    const heads = new Set(await holdersOf(this.prisma, BAN_HEAD));
    const finance = (req.auth.positions ?? []).some((p) => FINANCE.includes(p)) && can(req.auth, 'sale.receipts');
    const prep = can(req.auth, 'sale.confirm');
    const open = ls.filter((l) => l.complaint && !l.answer).length;
    return {
      ...s, total: s.total.toString(),
      lines: ls.map((l) => ({ ...this.view(l), payee: l.userId ? names.get(l.userId) ?? '' : l.agentId ? agents.get(l.agentId) ?? '' : 'Quỹ thi đua', head: !!l.userId && heads.has(l.userId) })),
      people: [...people.values()].map((p) => ({ ...p, total: p.total.toString() })).sort((a, b) => a.name.localeCompare(b.name, 'vi')),
      points: Object.entries(s.points as Record<string, number>).map(([userId, points]) => ({ userId, name: names.get(userId) ?? '', points })),
      openComplaints: open,
      pointsFromKpi: !!(await kpiPoints(this.prisma, s.month)),
      cost: await sellingCost(this.prisma, s.month.slice(0, 4)),
      can: {
        edit: prep && s.status === 'DRAFT', publish: prep && s.status === 'DRAFT', answer: prep && s.status === 'PUBLISHED',
        submit: prep && s.status === 'PUBLISHED' && !open && !!s.complainBy && s.complainBy <= new Date(),
        check: finance && s.status === 'APPROVED', pay: finance && s.status === 'CHECKED',
      },
    };
  }

  /** Step 1–2: drawn after the month closes, with equal support points until the month's KPI is entered. */
  @Post()
  @Need('sale.confirm')
  async create(@Body(body(MonthDto)) dto: MonthDto, @Req() req: AuthedRequest) {
    if (dto.month >= vnToday().slice(0, 7)) throw new ConflictException('Bảng hoa hồng lập khi tháng đã kết thúc.');
    if (await this.prisma.saleBanCommission.findUnique({ where: { month: dto.month } })) throw new ConflictException(`Đã có bảng hoa hồng tháng ${dto.month}.`);
    if (await this.prisma.saleBanCommission.count({ where: { month: { gt: dto.month } } })) throw new ConflictException('Đã có bảng của tháng sau; lập các tháng theo thứ tự.');
    const points = (await kpiPoints(this.prisma, dto.month)) ?? (await defaultPoints(this.prisma));
    const s = await this.prisma.saleBanCommission.create({ data: { month: dto.month, points, createdById: req.auth.sub } });
    await this.fill(s.id);
    return this.get(s.id, req);
  }

  @Put(':id/points')
  @Need('sale.confirm')
  async points(@Param('id', ParseUUIDPipe) id: string, @Body(body(PointsDto)) dto: PointsDto, @Req() req: AuthedRequest) {
    const s = await this.find(id);
    if (s.status !== 'DRAFT') throw new ConflictException('Bảng đã công bố, không sửa được.');
    if (await kpiPoints(this.prisma, s.month)) throw new ConflictException('Điểm lấy từ KPI tháng đã chốt; sửa ở bảng KPI.');
    for (const v of Object.values(dto.points)) if (typeof v !== 'number' || v < 0 || v > 1000) throw new BadRequestException('Điểm KPI từ 0 đến 1.000.');
    await this.prisma.saleBanCommission.update({ where: { id }, data: { points: dto.points } });
    await this.fill(id);
    return this.get(id, req);
  }

  @Post(':id/recalc')
  @HttpCode(200)
  @Need('sale.confirm')
  async recalc(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    if ((await this.find(id)).status !== 'DRAFT') throw new ConflictException('Bảng đã công bố, không tính lại được.');
    await this.fill(id);
    return this.get(id, req);
  }

  @Delete(':id')
  @Need('sale.confirm')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const s = await this.find(id);
    if (s.status !== 'DRAFT') throw new ConflictException('Chỉ xoá được bảng chưa công bố.');
    if (await this.prisma.saleBanCommission.count({ where: { month: { gt: s.month } } })) throw new ConflictException('Đã có bảng của tháng sau.');
    await this.prisma.saleBanCommission.delete({ where: { id } });
    return { ok: true };
  }

  /** Step 3: everyone sees their lines and has the complaint days. */
  @Post(':id/publish')
  @HttpCode(200)
  @Need('sale.confirm')
  async publish(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const s = await this.find(id);
    if (s.status !== 'DRAFT') throw new ConflictException('Bảng đã công bố.');
    const { money: r } = await banWide(this.prisma);
    const now = new Date();
    await this.prisma.saleBanCommission.update({ where: { id }, data: { status: 'PUBLISHED', publishedAt: now, complainBy: new Date(now.getTime() + r.complainDays * 86_400_000) } });
    const ls = await this.prisma.saleBanCommissionLine.findMany({ where: { sheetId: id }, select: { userId: true, agentId: true } });
    const agentUsers = await this.prisma.user.findMany({ where: { saleAgentId: { in: ls.map((l) => l.agentId).filter((x): x is string => !!x) }, status: 'ACTIVE' }, select: { id: true } });
    await this.notifications.notify([...new Set([...ls.map((l) => l.userId).filter((x): x is string => !!x), ...agentUsers.map((u) => u.id)])], { title: `Bảng hoa hồng tháng ${s.month} đã công bố`, body: `Kiểm tra và khiếu nại trong ${r.complainDays} ngày`, link: '/hoa-hong-cua-toi' });
    return this.get(id, req);
  }

  @Post('lines/:lineId/complaint')
  @HttpCode(200)
  @UseGuards(AccessTokenGuard)
  async complain(@Param('lineId', ParseUUIDPipe) lineId: string, @Body(body(ComplaintDto)) dto: ComplaintDto, @Req() req: AuthedRequest) {
    const l = await this.line(lineId);
    if (l.userId !== req.auth.sub) throw new ForbiddenException('Chỉ khiếu nại dòng của mình.');
    if (l.sheet.status !== 'PUBLISHED' || !l.sheet.complainBy || l.sheet.complainBy < new Date()) throw new ConflictException('Đã hết hạn khiếu nại.');
    if (l.complaint) throw new ConflictException('Dòng này đã có khiếu nại.');
    const saved = await this.prisma.saleBanCommissionLine.update({ where: { id: lineId }, data: { complaint: dto.complaint, complaintAt: new Date() } });
    await this.notifications.notify(await holdersOf(this.prisma, 'HOME-BKD-04'), { title: `Khiếu nại bảng hoa hồng tháng ${l.sheet.month}`, body: dto.complaint.slice(0, 200), link: link(l.sheetId) });
    return this.view(saved);
  }

  /** Kế toán Ban answers within a day and may correct the amount; disagreement goes to the Giám đốc Ban outside the system. */
  @Post('lines/:lineId/answer')
  @HttpCode(200)
  @Need('sale.confirm')
  async answer(@Param('lineId', ParseUUIDPipe) lineId: string, @Body(body(AnswerDto)) dto: AnswerDto) {
    const l = await this.line(lineId);
    if (l.sheet.status !== 'PUBLISHED') throw new ConflictException('Chỉ trả lời khi bảng đang công bố.');
    if (!l.complaint) throw new ConflictException('Dòng này không có khiếu nại.');
    const saved = await this.prisma.saleBanCommissionLine.update({ where: { id: lineId }, data: { answer: dto.answer, answeredAt: new Date(), ...(dto.amount !== undefined && { amount: dto.amount }) } });
    if (dto.amount !== undefined) await this.total(l.sheetId);
    if (l.userId) await this.notifications.notify([l.userId], { title: `Đã trả lời khiếu nại hoa hồng tháng ${l.sheet.month}`, body: dto.answer.slice(0, 200), link: '/hoa-hong-cua-toi' });
    return this.view(saved);
  }

  /** QT-05 step 7: the agent confirms its fee line and gives the invoice number; the invoice goes on file against the line. */
  @Post('lines/:lineId/confirm')
  @HttpCode(200)
  @UseGuards(AccessTokenGuard)
  async confirm(@Param('lineId', ParseUUIDPipe) lineId: string, @Body(body(ConfirmDto)) dto: ConfirmDto, @Req() req: AuthedRequest) {
    const l = await this.line(lineId);
    const agent = await agentOf(this.prisma, req.auth.sub);
    if (!agent || l.agentId !== agent || l.kind !== 'AGENT_FEE') throw new ForbiddenException('Chỉ đại lý xác nhận dòng phí của mình.');
    if (l.confirmedAt) throw new ConflictException('Đã xác nhận.');
    if (!CONFIRMABLE.includes(l.sheet.status)) throw new ConflictException('Bảng chưa công bố hoặc đã chi.');
    return this.view(await this.prisma.saleBanCommissionLine.update({ where: { id: lineId }, data: { confirmedAt: new Date(), invoiceNo: dto.invoiceNo } }));
  }

  /** Step 4: once the complaint days are over and every complaint answered; the Giám đốc Ban's own part goes to the CEO. */
  @Post(':id/submit')
  @HttpCode(200)
  @Need('sale.confirm')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const s = await this.find(id);
    if (s.status !== 'PUBLISHED') throw new ConflictException('Công bố bảng trước khi trình duyệt.');
    if (!s.complainBy || s.complainBy > new Date()) throw new ConflictException('Chưa hết hạn khiếu nại.');
    const ls = payable(await this.prisma.saleBanCommissionLine.findMany({ where: { sheetId: id } }));
    if (ls.some((l) => l.complaint && !l.answer)) throw new ConflictException('Còn khiếu nại chưa trả lời.');
    const heads = new Set(await holdersOf(this.prisma, BAN_HEAD));
    const head = ls.filter((l) => l.userId && heads.has(l.userId)).reduce((x, l) => x + big(l.amount), 0n);
    const staff = ls.reduce((x, l) => x + big(l.amount), 0n) - head;
    const request = await this.approvals.submit({ ruleCode: BAN_COMMISSION_RULE.staff, docRef: `SALE_COMMISSION_BAN/${s.month}`, title: `Bảng hoa hồng, thưởng tháng ${s.month} của Ban Dự án Kinh doanh · ${money(staff)}`, link: link(id), amount: Number(staff), createdById: req.auth.sub });
    const headRequest = head > 0n
      ? await this.approvals.submit({ ruleCode: BAN_COMMISSION_RULE.head, docRef: `SALE_COMMISSION_HEAD_BAN/${s.month}`, title: `Hoa hồng, thưởng tháng ${s.month} của Giám đốc Ban · ${money(head)}`, link: link(id), amount: Number(head), createdById: req.auth.sub })
      : null;
    await this.prisma.saleBanCommission.update({ where: { id }, data: { status: 'IN_APPROVAL', approvalRequestId: request.id, headRequestId: headRequest?.id ?? null, staffApprovedAt: null, headApprovedAt: null } });
    return this.get(id, req);
  }

  /** Step 5: finance checks the vouchers. */
  @Post(':id/check')
  @HttpCode(200)
  @Need('sale.receipts')
  async check(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    this.finance(req);
    const s = await this.find(id);
    if (s.status !== 'APPROVED') throw new ConflictException('Bảng chưa được duyệt đủ.');
    await this.prisma.saleBanCommission.update({ where: { id }, data: { status: 'CHECKED', checkedById: req.auth.sub, checkedAt: new Date() } });
    return this.get(id, req);
  }

  @Post(':id/paid')
  @HttpCode(200)
  @Need('sale.receipts')
  async paid(@Param('id', ParseUUIDPipe) id: string, @Body(body(PaidDto)) dto: PaidDto, @Req() req: AuthedRequest) {
    this.finance(req);
    const s = await this.find(id);
    if (s.status !== 'CHECKED') throw new ConflictException('Bảng chưa được Tài chính kiểm tra.');
    if (dto.paidOn > vnToday()) throw new BadRequestException('Ngày chi không được sau hôm nay.');
    for (const l of await this.prisma.saleBanCommissionLine.findMany({ where: { sheetId: id, kind: 'AGENT_FEE', amount: { gt: 0 } } })) {
      if (!l.confirmedAt || !l.invoiceNo || !(await filesOn(this.prisma, 'salebanline', l.id))) throw new ConflictException(`Đại lý chưa xác nhận hoặc chưa gửi hóa đơn cho dòng ${l.ref}.`);
    }
    await this.prisma.saleBanCommission.update({ where: { id }, data: { status: 'PAID', paidOn: new Date(dto.paidOn) } });
    return this.get(id, req);
  }

  /** QT-12 (a): the consultants sharing a deal and their percentages, set by the Giám đốc Ban before the contract is signed. */
  @Put('shares/:contractId')
  @Need('sale.ban')
  async shares(@Param('contractId', ParseUUIDPipe) contractId: string, @Body(body(SharesDto)) dto: SharesDto) {
    const k = await this.prisma.saleContract.findUnique({ where: { id: contractId }, select: { projectCode: true, status: true } });
    if (!k || !(await isBan(this.prisma, k.projectCode))) throw new NotFoundException('Không tìm thấy hợp đồng của dự án do Ban phụ trách.');
    if (!['DRAFT', 'LEGAL_REVIEW', 'READY'].includes(k.status)) throw new ConflictException('Tỷ lệ chia được xác nhận trước khi ký hợp đồng.');
    if (Math.abs(dto.shares.reduce((x, y) => x + y.percent, 0) - 100) > 0.001) throw new BadRequestException('Tổng tỷ lệ chia phải bằng 100 %.');
    if (new Set(dto.shares.map((x) => x.userId)).size !== dto.shares.length) throw new BadRequestException('Mỗi người một dòng.');
    await this.prisma.saleContract.update({ where: { id: contractId }, data: { shares: dto.shares.map((x) => ({ userId: x.userId, percent: x.percent })) } });
    return { ok: true };
  }

  /** Lines drawn again from the system; complaints and confirmations of a draft are not kept. */
  private async fill(id: string) {
    let s = await this.find(id);
    // QT-18 step 6: once the month's KPI is closed its scores are the points, replacing the equal default.
    const kpi = await kpiPoints(this.prisma, s.month);
    if (kpi) s = await this.prisma.saleBanCommission.update({ where: { id }, data: { points: kpi } });
    const before = await this.prisma.saleBanCommission.findFirst({ where: { month: { lt: s.month } }, orderBy: { month: 'desc' }, select: { carry: true } });
    const { lines: drafts, carry } = await banSheetLines(this.prisma, s.month, s.points as Record<string, number>, (before?.carry ?? {}) as Record<string, string>);
    await this.prisma.$transaction([
      this.prisma.saleBanCommissionLine.deleteMany({ where: { sheetId: id } }),
      this.prisma.saleBanCommissionLine.createMany({ data: drafts.map((d) => draftRow(id, d)) }),
      this.prisma.saleBanCommission.update({ where: { id }, data: { carry: carry as Prisma.InputJsonValue } }),
    ]);
    await this.total(id);
    const cost = await sellingCost(this.prisma, s.month.slice(0, 4));
    if (cost.warn) {
      const key = `ban-cost-cap:${s.month}`;
      if ((await this.prisma.reminderLog.createMany({ data: [{ key }], skipDuplicates: true })).count) {
        await this.notifications.notify(await holdersOf(this.prisma, BAN_HEAD), { title: `Chi phí bán hàng đã dùng ${cost.used} % trần năm`, body: `Trần ${cost.costCap} % doanh thu ký; cảnh báo từ ${cost.costWarn} %`, link: link(id) });
      }
    }
  }

  private async total(id: string) {
    const ls = payable(await this.prisma.saleBanCommissionLine.findMany({ where: { sheetId: id } }));
    await this.prisma.saleBanCommission.update({ where: { id }, data: { total: ls.reduce((x, l) => x + big(l.amount), 0n).toString() } });
  }

  private async approved(requestId: string, field: 'staffApprovedAt' | 'headApprovedAt') {
    const s = await this.prisma.saleBanCommission.findFirst({ where: { status: 'IN_APPROVAL', OR: [{ approvalRequestId: requestId }, { headRequestId: requestId }] } });
    if (!s) return;
    const now = new Date();
    const next = { ...s, [field]: now };
    const done = !!next.staffApprovedAt && (!s.headRequestId || !!next.headApprovedAt);
    await this.prisma.saleBanCommission.update({ where: { id: s.id }, data: { [field]: now, ...(done && { status: 'APPROVED' }) } });
    if (done) await this.notifications.notify(await holdersOf(this.prisma, 'HOME-FIN-02'), { title: `Bảng hoa hồng tháng ${s.month} của Ban đã duyệt`, body: 'Kiểm tra chứng từ và chi cùng kỳ lương', link: link(s.id) });
  }

  private async release() {
    const held = await this.prisma.saleBanCommission.findMany({ where: { status: 'IN_APPROVAL' }, select: { approvalRequestId: true, headRequestId: true } });
    for (const [requestId] of await lapsed(this.prisma, held.flatMap((h) => [h.approvalRequestId, h.headRequestId]))) {
      await this.prisma.saleBanCommission.updateMany({ where: { status: 'IN_APPROVAL', OR: [{ approvalRequestId: requestId }, { headRequestId: requestId }] }, data: { status: 'PUBLISHED', approvalRequestId: null, headRequestId: null, staffApprovedAt: null, headApprovedAt: null } });
    }
  }

  private finance(req: AuthedRequest) {
    if (!(req.auth.positions ?? []).some((p) => FINANCE.includes(p))) throw new ForbiddenException('Việc này do Phòng Tài chính Kế toán làm.');
  }

  private view(l: SaleBanCommissionLine) {
    return { ...l, base: l.base.toString(), rate: Number(l.rate), amount: l.amount.toString(), kindLabel: LINE_KIND[l.kind] ?? l.kind };
  }

  private async find(id: string) {
    const s = await this.prisma.saleBanCommission.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('Không tìm thấy bảng hoa hồng.');
    return s;
  }

  private async line(id: string) {
    const l = await this.prisma.saleBanCommissionLine.findUnique({ where: { id }, include: { sheet: true } });
    if (!l) throw new NotFoundException('Không tìm thấy dòng hoa hồng.');
    return l;
  }
}
