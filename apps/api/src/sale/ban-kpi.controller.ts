import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsNumber, IsOptional, IsString, IsUUID, Length, Matches, Max, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import type { Prisma, SaleBanKpi } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { BAN_HEAD } from './ban';
import { checkItems, KPI_METRICS, KPI_SEATS, KPI_TEMPLATES, kpiScore, lowRun, payRate, withActuals, type KpiItem } from './ban-kpi';
import { banWide } from './ban-rules';
import { holdersOf, vnToday } from './common';
import { namesOf } from './leads';

export const KPI_RULE = 'SALE_KPI_BAN';
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const LIVE_MONTH = ['CLOSED', 'IN_APPROVAL', 'APPROVED', 'SENT'];
export const kpiLink = (month: string) => `/kpi-ban?month=${month}`;
const MY_LINK = '/kpi-thang-cua-toi';

class ItemDto {
  @IsIn(Object.keys(KPI_METRICS)) metric!: string;
  @Transform(lines) @IsString() @Length(2, 200) name!: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) weight!: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(1e15) target!: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(1e15) actual?: number | null;
}
class SheetFields {
  @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => ItemDto) items!: ItemDto[];
  @IsOptional() @IsBoolean() newcomer?: boolean;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) adjustNote?: string;
}
class SheetDto extends SheetFields {
  @Matches(MONTH, { message: 'Chọn tháng.' }) month!: string;
  @IsUUID() userId!: string;
}
class MonthDto {
  @Matches(MONTH, { message: 'Chọn tháng.' }) month!: string;
}
class ManualDto {
  @IsArray() @ArrayMaxSize(10) actuals!: (number | null)[];
}
class ConfirmDto {
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) complaint?: string;
}
class AnswerDto {
  @Transform(lines) @IsString() @Length(2, 1000) answer!: string;
  /** Corrected actuals by item position; only a MANUAL item or a figure the Giám đốc Ban rules on. */
  @IsOptional() @IsArray() @ArrayMaxSize(10) actuals?: (number | null)[];
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) remark?: string;
}

/** Who is measured: today's holders of the Ban's staff seats (the Giám đốc Ban's own KPI is set by the CEO, outside the Ban). */
async function people(db: PrismaService) {
  const today = new Date(vnToday());
  const rows = await db.positionHolder.findMany({
    where: { positionCode: { in: KPI_SEATS }, startsOn: { lte: today }, OR: [{ endsOn: null }, { endsOn: { gte: today } }], user: { status: 'ACTIVE' } },
    select: { positionCode: true, startsOn: true, user: { select: { id: true, fullName: true } }, position: { select: { title: true } } },
    orderBy: [{ positionCode: 'asc' }, { startsOn: 'asc' }],
  });
  const seen = new Set<string>();
  return rows.filter((r) => !seen.has(r.user.id) && seen.add(r.user.id)).map((r) => ({ userId: r.user.id, name: r.user.fullName, seat: r.positionCode, seatTitle: r.position.title, since: r.startsOn }));
}

/** The support fund's points for a month (Điều 17.1): each support seat's KPI score once the month is closed; none before. */
export async function kpiPoints(db: PrismaService, month: string): Promise<Record<string, number> | null> {
  const m = await db.saleBanKpiMonth.findUnique({ where: { month } });
  if (!m || !LIVE_MONTH.includes(m.status)) return null;
  const rows = await db.saleBanKpi.findMany({ where: { month, score: { not: null }, positionCode: { in: ['HOME-BKD-02', 'HOME-BKD-03', 'HOME-BKD-04', 'HOME-BKD-06'] } } });
  return Object.fromEntries(rows.map((r) => [r.userId, Number(r.score)]));
}

/** QT-18: monthly KPI per person of the Ban, measured from the data, closed, approved, sent to HR and feeding the support fund. */
@Controller('sale/ban-kpi')
@UseGuards(AccessTokenGuard)
export class SaleBanKpiController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {
    approvals.onApproved(KPI_RULE, async (r) => {
      await this.prisma.saleBanKpiMonth.updateMany({ where: { approvalRequestId: r.id, status: 'IN_APPROVAL' }, data: { status: 'APPROVED', approvedAt: new Date() } });
    });
  }

  /** The month's sheet per person, live figures until closed, with the three-month flag. */
  @Get()
  @Need('sale.ban', 'sale.confirm')
  async month(@Query('month') monthText: string | undefined, @Req() req: AuthedRequest) {
    const month = MONTH.test(monthText ?? '') ? monthText! : vnToday().slice(0, 7);
    await this.release();
    const r = (await banWide(this.prisma)).ops;
    const [m, staff, sheets] = await Promise.all([
      this.prisma.saleBanKpiMonth.findUnique({ where: { month } }),
      people(this.prisma),
      this.prisma.saleBanKpi.findMany({ where: { month } }),
    ]);
    const history = await this.prisma.saleBanKpi.findMany({ where: { month: { lte: month }, score: { not: null } }, orderBy: { month: 'desc' }, select: { userId: true, month: true, score: true } });
    const status = m?.status ?? 'OPEN';
    const closed = LIVE_MONTH.includes(status);
    const rows = await Promise.all(staff.map(async (p) => {
      const s = sheets.find((x) => x.userId === p.userId) ?? null;
      const items = s ? (closed ? (s.items as unknown as KpiItem[]) : await withActuals(this.prisma, s.items as unknown as KpiItem[], month, p.userId, s.positionCode)) : [];
      const score = s ? (closed && s.score !== null ? Number(s.score) : kpiScore(items, r.kpiCap)) : null;
      const scores = history.filter((h) => h.userId === p.userId).map((h) => Number(h.score));
      return { ...p, sheet: s && this.view(s, items, score, r), low: lowRun(scores, r) };
    }));
    const today = vnToday();
    const prev = addDays(`${month}-01`, -1);
    return {
      month, status, rows, rules: r, metrics: KPI_METRICS,
      deadlines: { assignBy: `${prev.slice(0, 8)}${String(Math.min(r.kpiAssignDay, Number(prev.slice(8, 10)))).padStart(2, '0')}`, closeBy: `${addDays(`${month}-28`, 7).slice(0, 8)}${String(r.kpiCloseDay).padStart(2, '0')}`, hrBy: `${addDays(`${month}-28`, 7).slice(0, 8)}${String(r.kpiHrDay).padStart(2, '0')}` },
      can: { assign: can(req.auth, 'sale.ban') && !closed, close: can(req.auth, 'sale.confirm') && status === 'OPEN' && month < today.slice(0, 7), submit: can(req.auth, 'sale.confirm') && status === 'CLOSED', send: can(req.auth, 'sale.confirm') && status === 'APPROVED', manual: can(req.auth, 'sale.confirm') && status === 'OPEN', answer: can(req.auth, 'sale.ban') && status === 'CLOSED' },
    };
  }

  /** The Quy chế's starting items for a person's seat. */
  @Get('template')
  @Need('sale.ban')
  async template(@Query('userId') userId: string) {
    const p = (await people(this.prisma)).find((x) => x.userId === userId);
    if (!p) throw new NotFoundException('Người này không giữ vị trí nào của Ban.');
    return { seat: p.seat, items: KPI_TEMPLATES[p.seat] ?? [] };
  }

  /** My sheets, newest first, with this month's live progress (desk). */
  @Get('mine')
  async mine(@Req() req: AuthedRequest) {
    const r = (await banWide(this.prisma)).ops;
    const sheets = await this.prisma.saleBanKpi.findMany({ where: { userId: req.auth.sub, assignedAt: { not: null } }, orderBy: { month: 'desc' }, take: 12 });
    const months = new Map((await this.prisma.saleBanKpiMonth.findMany({ where: { month: { in: sheets.map((s) => s.month) } } })).map((m) => [m.month, m.status]));
    return {
      items: await Promise.all(sheets.map(async (s) => {
        const closed = LIVE_MONTH.includes(months.get(s.month) ?? 'OPEN');
        const items = closed ? (s.items as unknown as KpiItem[]) : await withActuals(this.prisma, s.items as unknown as KpiItem[], s.month, s.userId, s.positionCode);
        return { ...this.view(s, items, closed && s.score !== null ? Number(s.score) : kpiScore(items, r.kpiCap), r), monthStatus: months.get(s.month) ?? 'OPEN' };
      })),
      rules: { kpiFloor: r.kpiFloor, kpiCap: r.kpiCap },
    };
  }

  /** Step 3: the Giám đốc Ban writes a person's sheet for a month not yet closed. */
  @Post()
  @Need('sale.ban')
  async create(@Body(body(SheetDto)) dto: SheetDto, @Req() req: AuthedRequest) {
    await this.open(dto.month);
    const p = (await people(this.prisma)).find((x) => x.userId === dto.userId);
    if (!p) throw new BadRequestException('Người này không giữ vị trí nào của Ban.');
    const items = await this.items(dto);
    try {
      return await this.prisma.saleBanKpi.create({ data: { month: dto.month, userId: dto.userId, positionCode: p.seat, items: items as unknown as Prisma.InputJsonValue, newcomer: !!dto.newcomer, createdById: req.auth.sub } });
    } catch {
      throw new ConflictException('Người này đã có bảng KPI tháng này; sửa bảng đang có.');
    }
  }

  /** Before it is given the sheet changes freely; after, a change needs its reason (QT-18 (a)) and the person hears. */
  @Patch(':id')
  @Need('sale.ban')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(SheetFields)) dto: SheetFields) {
    const s = await this.find(id);
    await this.open(s.month);
    const items = await this.items(dto);
    if (s.assignedAt && !dto.adjustNote?.trim()) throw new BadRequestException('Chỉ tiêu đã giao: ghi lý do điều chỉnh.');
    const saved = await this.prisma.saleBanKpi.update({ where: { id }, data: { items: items as unknown as Prisma.InputJsonValue, newcomer: !!dto.newcomer, ...(s.assignedAt && { adjustNote: dto.adjustNote!, ackAt: null }) } });
    if (s.assignedAt) await this.notifications.notify([s.userId], { title: `KPI tháng ${s.month.slice(5)}/${s.month.slice(0, 4)} đã được điều chỉnh`, body: dto.adjustNote, link: MY_LINK });
    return saved;
  }

  @Delete(':id')
  @Need('sale.ban')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const s = await this.find(id);
    if (s.assignedAt) throw new ConflictException('Bảng đã giao không xoá được; điều chỉnh chỉ tiêu và ghi lý do.');
    await this.prisma.saleBanKpi.delete({ where: { id } });
    return { ok: true };
  }

  /** Gives every sheet of the month not given yet; each person is told and confirms receiving it. */
  @Post('assign')
  @HttpCode(200)
  @Need('sale.ban')
  async assign(@Body(body(MonthDto)) dto: MonthDto) {
    await this.open(dto.month);
    const drafts = await this.prisma.saleBanKpi.findMany({ where: { month: dto.month, assignedAt: null } });
    if (!drafts.length) throw new BadRequestException('Không có bảng nào chờ giao.');
    await this.prisma.saleBanKpi.updateMany({ where: { id: { in: drafts.map((d) => d.id) } }, data: { assignedAt: new Date() } });
    await this.notifications.notify(drafts.map((d) => d.userId), { title: `KPI tháng ${dto.month.slice(5)}/${dto.month.slice(0, 4)} đã được giao`, body: 'Xem chỉ tiêu và xác nhận đã nhận', link: MY_LINK });
    return { assigned: drafts.length };
  }

  @Post(':id/ack')
  @HttpCode(200)
  async ack(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const s = await this.own(id, req);
    if (!s.assignedAt) throw new ConflictException('Bảng chưa được giao.');
    return this.prisma.saleBanKpi.update({ where: { id }, data: { ackAt: new Date() } });
  }

  /** Step 5: Kế toán Ban freezes the month's actuals from the data and scores each sheet; each person confirms or complains. */
  @Post('close')
  @HttpCode(200)
  @Need('sale.confirm')
  async close(@Body(body(MonthDto)) dto: MonthDto, @Req() req: AuthedRequest) {
    if (dto.month >= vnToday().slice(0, 7)) throw new ConflictException('Chốt KPI khi tháng đã kết thúc.');
    await this.open(dto.month);
    const r = (await banWide(this.prisma)).ops;
    const sheets = await this.prisma.saleBanKpi.findMany({ where: { month: dto.month, assignedAt: { not: null } } });
    if (!sheets.length) throw new BadRequestException('Tháng này chưa giao KPI cho ai.');
    for (const s of sheets) {
      const items = await withActuals(this.prisma, s.items as unknown as KpiItem[], s.month, s.userId, s.positionCode);
      if (items.some((i) => i.metric === 'MANUAL' && i.actual === null)) throw new BadRequestException(`Nhập kết quả chỉ tiêu theo công việc của bảng ${s.month} trước khi chốt.`);
      const score = kpiScore(items, r.kpiCap);
      await this.prisma.saleBanKpi.update({ where: { id: s.id }, data: { items: items as unknown as Prisma.InputJsonValue, score, payRate: payRate(score, r) } });
    }
    await this.prisma.saleBanKpiMonth.upsert({ where: { month: dto.month }, create: { month: dto.month, status: 'CLOSED', closedAt: new Date(), closedById: req.auth.sub }, update: { status: 'CLOSED', closedAt: new Date(), closedById: req.auth.sub } });
    await this.notifications.notify(sheets.map((s) => s.userId), { title: `Kết quả KPI tháng ${dto.month.slice(5)}/${dto.month.slice(0, 4)} đã chốt`, body: 'Xem và xác nhận, hoặc khiếu nại', link: MY_LINK });
    // QT-18 (c): below the floor for the set months running puts a person under review; the Giám đốc Ban plans the 30 days.
    const names = await namesOf(this.prisma, sheets.map((s) => s.userId));
    const low: string[] = [];
    for (const s of sheets) {
      const scores = (await this.prisma.saleBanKpi.findMany({ where: { userId: s.userId, month: { lte: dto.month }, score: { not: null } }, orderBy: { month: 'desc' }, take: r.kpiLowMonths, select: { score: true } })).map((x) => Number(x.score));
      if (lowRun(scores, r)) low.push(names.get(s.userId) ?? '');
    }
    if (low.length) await this.notifications.notify(await holdersOf(this.prisma, BAN_HEAD), { title: `${low.length} người dưới ${r.kpiFloor} % KPI ${r.kpiLowMonths} tháng liền`, body: `${low.join(', ')}: lập kế hoạch cải thiện 30 ngày`, link: kpiLink(dto.month) });
    return { closed: sheets.length, low: low.length };
  }

  /** Kế toán Ban types the result of a work-based item before closing. */
  @Post(':id/manual')
  @HttpCode(200)
  @Need('sale.confirm')
  async manual(@Param('id', ParseUUIDPipe) id: string, @Body(body(ManualDto)) dto: ManualDto) {
    const s = await this.find(id);
    await this.open(s.month);
    const actuals = dto.actuals;
    const items = s.items as unknown as KpiItem[];
    if (actuals.length !== items.length) throw new BadRequestException('Nhập kết quả cho từng chỉ tiêu theo công việc.');
    const next = items.map((i, n) => (i.metric === 'MANUAL' ? { ...i, actual: typeof actuals[n] === 'number' && actuals[n] >= 0 ? (actuals[n] as number) : null } : i));
    return this.prisma.saleBanKpi.update({ where: { id }, data: { items: next as unknown as Prisma.InputJsonValue } });
  }

  @Post(':id/confirm')
  @HttpCode(200)
  async confirm(@Param('id', ParseUUIDPipe) id: string, @Body(body(ConfirmDto)) dto: ConfirmDto, @Req() req: AuthedRequest) {
    const s = await this.own(id, req);
    if ((await this.prisma.saleBanKpiMonth.findUnique({ where: { month: s.month } }))?.status !== 'CLOSED') throw new ConflictException('Kết quả chưa chốt hoặc đã trình duyệt.');
    if (dto.complaint?.trim()) {
      await this.notifications.notify(await holdersOf(this.prisma, BAN_HEAD), { title: `Khiếu nại kết quả KPI tháng ${s.month.slice(5)}`, body: dto.complaint, link: kpiLink(s.month) });
      return this.prisma.saleBanKpi.update({ where: { id }, data: { complaint: dto.complaint, confirmedAt: null } });
    }
    return this.prisma.saleBanKpi.update({ where: { id }, data: { confirmedAt: new Date() } });
  }

  /** Step 5: the Giám đốc Ban rules on a complaint, may correct a figure, and the sheet is scored again. */
  @Post(':id/answer')
  @HttpCode(200)
  @Need('sale.ban')
  async answer(@Param('id', ParseUUIDPipe) id: string, @Body(body(AnswerDto)) dto: AnswerDto) {
    const s = await this.find(id);
    if ((await this.prisma.saleBanKpiMonth.findUnique({ where: { month: s.month } }))?.status !== 'CLOSED') throw new ConflictException('Chỉ trả lời khi kết quả đã chốt và chưa trình duyệt.');
    const r = (await banWide(this.prisma)).ops;
    let items = s.items as unknown as KpiItem[];
    if (dto.actuals) {
      if (dto.actuals.length !== items.length) throw new BadRequestException('Kết quả sửa phải đủ từng chỉ tiêu.');
      items = items.map((i, n) => ({ ...i, actual: typeof dto.actuals![n] === 'number' ? dto.actuals![n]! : i.actual }));
    }
    const score = kpiScore(items, r.kpiCap);
    const saved = await this.prisma.saleBanKpi.update({ where: { id }, data: { answer: dto.answer, remark: dto.remark ?? s.remark, items: items as unknown as Prisma.InputJsonValue, score, payRate: payRate(score, r) } });
    await this.notifications.notify([s.userId], { title: `Giám đốc Ban đã trả lời khiếu nại KPI tháng ${s.month.slice(5)}`, body: dto.answer, link: MY_LINK });
    return saved;
  }

  /** The closed month goes to the Giám đốc Ban for approval as one batch. */
  @Post('submit')
  @HttpCode(200)
  @Need('sale.confirm')
  async submit(@Body(body(MonthDto)) dto: MonthDto, @Req() req: AuthedRequest) {
    const m = await this.prisma.saleBanKpiMonth.findUnique({ where: { month: dto.month } });
    if (m?.status !== 'CLOSED') throw new ConflictException('Chốt kết quả trước khi trình.');
    const open = await this.prisma.saleBanKpi.count({ where: { month: dto.month, complaint: { not: '' }, answer: '' } });
    if (open) throw new ConflictException(`Còn ${open} khiếu nại chưa được Giám đốc Ban trả lời.`);
    const request = await this.approvals.submit({ ruleCode: KPI_RULE, docRef: `SALE_KPI_BAN/${dto.month}/${Date.now()}`, title: `Kết quả KPI tháng ${dto.month.slice(5)}/${dto.month.slice(0, 4)} của Ban Dự án Kinh doanh`, link: kpiLink(dto.month), amount: 0, createdById: req.auth.sub, payload: { month: dto.month } });
    return this.prisma.saleBanKpiMonth.update({ where: { month: dto.month }, data: { status: 'IN_APPROVAL', approvalRequestId: request.id } });
  }

  /** Step 6: the approved results go to HR for performance pay; HR is told. */
  @Post('send')
  @HttpCode(200)
  @Need('sale.confirm')
  async send(@Body(body(MonthDto)) dto: MonthDto, @Req() req: AuthedRequest) {
    const m = await this.prisma.saleBanKpiMonth.findUnique({ where: { month: dto.month } });
    if (m?.status !== 'APPROVED') throw new ConflictException('Kết quả chưa được Giám đốc Ban duyệt.');
    const saved = await this.prisma.saleBanKpiMonth.update({ where: { month: dto.month }, data: { status: 'SENT', sentAt: new Date(), sentById: req.auth.sub } });
    await this.notifications.notify(await this.notifications.holdersWith('ops.payroll'), { title: `Ban Dự án Kinh doanh gửi kết quả KPI tháng ${dto.month.slice(5)}/${dto.month.slice(0, 4)}`, body: 'Tỷ lệ chi lương hiệu suất của từng người', link: kpiLink(dto.month) });
    return saved;
  }

  private view(s: SaleBanKpi, items: KpiItem[], score: number | null, r: { kpiFloor: number; kpiCap: number }) {
    return {
      id: s.id, month: s.month, positionCode: s.positionCode, items, newcomer: s.newcomer, score, payRate: score === null ? null : payRate(score, r),
      assignedAt: s.assignedAt, ackAt: s.ackAt, confirmedAt: s.confirmedAt, complaint: s.complaint, answer: s.answer, adjustNote: s.adjustNote, remark: s.remark,
    };
  }

  private async items(dto: SheetFields): Promise<KpiItem[]> {
    const r = (await banWide(this.prisma)).ops;
    const items: KpiItem[] = dto.items.map((i) => ({ metric: i.metric, name: i.name, unit: KPI_METRICS[i.metric]!.unit, weight: i.weight, target: i.target, actual: i.metric === 'MANUAL' ? (i.actual ?? null) : null, down: !!KPI_METRICS[i.metric]!.down }));
    // QT-18 (b): a newcomer's first month is set by the work, so every item is typed by hand.
    if (dto.newcomer && items.some((i) => i.metric !== 'MANUAL')) throw new BadRequestException('Tháng đầu của nhân sự mới giao theo công việc: chọn chỉ tiêu theo công việc.');
    const why = checkItems(items, r);
    if (why) throw new BadRequestException(why);
    return items;
  }

  private async open(month: string) {
    const m = await this.prisma.saleBanKpiMonth.findUnique({ where: { month } });
    if (m && m.status !== 'OPEN') throw new ConflictException('Tháng này đã chốt KPI.');
  }

  /** A batch the Giám đốc Ban turned down goes back to closed, so a figure can be corrected and sent again. */
  private async release() {
    const held = await this.prisma.saleBanKpiMonth.findMany({ where: { status: 'IN_APPROVAL' } });
    const gone = await lapsed(this.prisma, held.map((h) => h.approvalRequestId));
    for (const h of held) if (h.approvalRequestId && gone.has(h.approvalRequestId)) await this.prisma.saleBanKpiMonth.update({ where: { month: h.month }, data: { status: 'CLOSED', approvalRequestId: null } });
  }

  private async find(id: string) {
    const s = await this.prisma.saleBanKpi.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('Không tìm thấy bảng KPI.');
    return s;
  }

  private async own(id: string, req: AuthedRequest) {
    const s = await this.find(id);
    if (s.userId !== req.auth.sub) throw new ForbiddenException('Đây không phải bảng KPI của bạn.');
    return s;
  }
}
