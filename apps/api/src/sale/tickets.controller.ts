import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, fold, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { listParam, paged, pageArgs, type ListQuery } from '../common/list';
import type { Prisma, SaleTicket, SaleTicketStatus } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { BAN_ACCOUNTANT, BAN_CARE, BAN_HEAD, BAN_LEASE, BAN_TITLES, isBan } from './ban';
import { banRules } from './ban-rules';
import { nextCode } from './common';
import { namesOf } from './leads';

const KINDS = ['REQUEST', 'COMPLAINT', 'WARRANTY'] as const;
const CATEGORIES = ['MONEY', 'QUALITY', 'LEGAL', 'STAFF', 'OTHER'] as const;
const CHANNELS = ['HOTLINE', 'EMAIL', 'ZALO', 'APP', 'AGENT', 'WALK_IN', 'HANDOVER'] as const;
const DEPARTMENTS = ['CSKH', 'TECH', 'SALES', 'ACCOUNTING', 'BQL'] as const;
/** «Chờ duyệt phương án»: the head of the department in charge approves the plan; the Giám đốc Ban for a Ban project. */
export const PLAN_HEAD: Record<(typeof DEPARTMENTS)[number], string> = { CSKH: 'HOME-SAL-01', SALES: 'HOME-SAL-01', TECH: 'HOME-PMO-01', ACCOUNTING: 'HOME-FIN-01', BQL: BAN_HEAD };
const STATUSES: SaleTicketStatus[] = ['OPEN', 'IN_PROGRESS', 'ANSWERED', 'ESCALATED', 'CLOSED'];
/** QT-KD-04 step 2: who handles each kind of matter. */
export const TICKET_SEAT: Record<(typeof CATEGORIES)[number], string> = { MONEY: 'HOME-FIN-02', QUALITY: 'HOME-PMO-03', LEGAL: 'HOME-ADM-02', STAFF: 'HOME-SAL-01', OTHER: 'HOME-SAL-02' };
/** QT-16 step 4 for a Ban project: technical to the lease manager, payment to Kế toán Ban, legal and books to the pink-book officer, the rest stays with CSKH; (a) staff conduct straight to the Giám đốc Ban. */
export const BAN_TICKET_SEAT: Record<(typeof CATEGORIES)[number], string> = { MONEY: BAN_ACCOUNTANT, QUALITY: BAN_LEASE, LEGAL: BAN_TITLES, STAFF: BAN_HEAD, OTHER: BAN_CARE };
/** QT-KD-04 SLA: settle within seven days, thirty for a legal matter (the answer clock is SLA_HOURS). */
const RESOLVE_DAYS = { LEGAL: 30, other: 7 };
const DAY = 86_400_000;
const PRIORITIES = ['NORMAL', 'HIGH', 'URGENT'] as const;
type Priority = (typeof PRIORITIES)[number];
/** BR-KD-110: the Khối answers within these hours of receipt when no deadline is typed. */
const SLA_HOURS: Record<Priority, number> = { URGENT: 24, HIGH: 48, NORMAL: 72 };

/** Their «SLA» column: «Quá hạn Nh», «Còn Nh» under 12 hours, «Trong hạn», «Đã phản hồi». */
export function slaText(t: Pick<SaleTicket, 'answeredAt' | 'status' | 'respondBy'>, now = new Date()) {
  if (t.answeredAt || t.status === 'ANSWERED' || t.status === 'CLOSED') return 'Đã phản hồi';
  const left = (t.respondBy.getTime() - now.getTime()) / 3_600_000;
  return left < 0 ? `Quá hạn ${Math.ceil(-left)}h` : left < 12 ? `Còn ${Math.floor(left)}h` : 'Trong hạn';
}

class TicketDto {
  @IsUUID() customerId!: string;
  @IsOptional() @IsUUID() contractId?: string | null;
  @IsIn(KINDS) kind!: (typeof KINDS)[number];
  @IsIn(CATEGORIES) category!: (typeof CATEGORIES)[number];
  @IsIn(CHANNELS) channel!: (typeof CHANNELS)[number];
  @Transform(trim) @IsString() @Length(2, 300) title!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 5000) body?: string;
  @IsOptional() @IsBoolean() urgent?: boolean;
  @IsOptional() @IsIn(PRIORITIES) priority?: Priority;
  @IsOptional() @IsDateString() receivedAt?: string | null;
  /** «Hạn phản hồi»: empty takes the SLA of the priority. */
  @IsOptional() @IsDateString() respondBy?: string | null;
  @IsOptional() @IsString() @Length(1, 20) projectCode?: string | null;
  @IsOptional() @IsIn(DEPARTMENTS) department?: (typeof DEPARTMENTS)[number];
}
class PlanDto {
  @Transform(lines) @IsString() @Length(5, 4000) plan!: string;
}
class PlanReviewDto {
  @IsBoolean() approve!: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
}
class AnswerDto {
  @Transform(lines) @IsString() @Length(2, 5000) answer!: string;
  /** QT-16 step 8: the cause, for the monthly report of repeated causes. */
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) cause?: string;
}
class CloseDto {
  @IsOptional() @IsInt() @Min(1) @Max(5) rating?: number;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) ratingNote?: string;
  /** Step 6: closed after the failed calls allowed, with a note, no rating. */
  @IsOptional() @IsBoolean() unreachable?: boolean;
}
class AttemptDto {
  @Transform(trim) @IsString() @Length(2, 500) note!: string;
}

export const ticketLink = (id: string) => `/cham-soc-khach-hang?id=${id}`;
export const respondLate = (t: Pick<SaleTicket, 'answeredAt' | 'status' | 'respondBy'>, now = new Date()) => !t.answeredAt && t.status !== 'CLOSED' && t.respondBy < now;
export const resolveLate = (t: Pick<SaleTicket, 'status' | 'resolveBy'>, now = new Date()) => t.status !== 'CLOSED' && t.resolveBy < now;

/**
 * SL-08 / QT-KD-04: requests and complaints from every channel, routed by matter to the seat that answers, timed
 * against the SLA, escalated to BOD-01 when the customer disagrees, closed with a satisfaction score. A seat a
 * ticket is routed to sees and answers it without the sales rights.
 */
@Controller('sale/tickets')
@UseGuards(AccessTokenGuard)
export class SaleTicketsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  @Get()
  async list(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const now = new Date();
    const status = listParam(q.status, STATUSES);
    const kind = listParam(q.kind, KINDS);
    const category = listParam(q.category, CATEGORIES);
    const text = q.q?.trim();
    const base = this.visible(req);
    const late: Prisma.SaleTicketWhereInput = { status: { not: 'CLOSED' }, OR: [{ resolveBy: { lt: now } }, { answeredAt: null, respondBy: { lt: now } }] };
    const where: Prisma.SaleTicketWhereInput = {
      AND: [
        base,
        text ? { OR: [{ code: { contains: text, mode: 'insensitive' } }, { title: { contains: text, mode: 'insensitive' } }, { customer: { search: { contains: fold(text) } } }] } : {},
        status ? { status: { in: status } } : {},
        kind ? { kind: { in: kind } } : {},
        category ? { category: { in: category } } : {},
        q.late === 'true' ? late : {},
      ],
    };
    const [page, open, lateCount, rated] = await Promise.all([
      paged(this.prisma.saleTicket.findMany({ where, include: { customer: { select: { code: true, name: true, phone: true } }, contract: { select: { code: true, contractNo: true, unit: { select: { code: true } } } } }, ...pageArgs(q, ['code', 'createdAt', 'resolveBy', 'respondBy'], 'createdAt:desc', 'code') }), this.prisma.saleTicket.count({ where })),
      this.prisma.saleTicket.count({ where: { ...base, status: { not: 'CLOSED' } } }),
      this.prisma.saleTicket.count({ where: { AND: [base, late] } }),
      this.prisma.saleTicket.aggregate({ where: { ...base, rating: { not: null } }, _avg: { rating: true }, _count: { rating: true } }),
    ]);
    const counts = await this.prisma.saleTicket.groupBy({ by: ['status'], where: { AND: [base, kind ? { kind: { in: kind } } : {}, category ? { category: { in: category } } : {}] }, _count: true });
    const names = await namesOf(this.prisma, page.items.map((t) => t.assignedToId));
    const ban = new Map(await Promise.all([...new Set(page.items.map((t) => t.projectCode))].map(async (p) => [p, await isBan(this.prisma, p)] as const)));
    return {
      ...page,
      items: page.items.map((t) => ({ ...t, sla: slaText(t, now), assignee: t.assignedToId ? names.get(t.assignedToId) ?? null : null, respondLate: respondLate(t, now), resolveLate: resolveLate(t, now), canAnswer: this.answers(req, t), canReviewPlan: this.reviews(req, t, !!ban.get(t.projectCode)) })),
      kpi: { open, late: lateCount, rating: rated._avg.rating, rated: rated._count.rating },
      counts: Object.fromEntries(counts.map((c) => [c.status, c._count])),
      canEdit: can(req.auth, 'sale.care'),
    };
  }

  /** Contracts of one customer, for the ticket form. */
  @Get('contracts')
  @Need('sale.care')
  async contracts(@Query('customerId', ParseUUIDPipe) customerId: string) {
    const rows = await this.prisma.saleContract.findMany({ where: { customerId, status: { not: 'CANCELLED' } }, select: { id: true, code: true, contractNo: true, unit: { select: { code: true } } }, orderBy: { createdAt: 'desc' } });
    return rows.map((k) => ({ value: k.id, label: `${k.contractNo ?? k.code} · ${k.unit.code}` }));
  }

  /** QT-16 step 8: the month's tickets by category, on time, answered within the first-answer hours, and the most repeated causes. */
  @Get('report')
  @Need('sale.view')
  async report(@Query('month') month: string, @Query('project') project?: string) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month ?? '')) throw new BadRequestException('Chọn tháng.');
    const from = new Date(`${month}-01T00:00:00+07:00`);
    const to = new Date(new Date(from).setUTCMonth(from.getUTCMonth() + 1));
    const rows = await this.prisma.saleTicket.findMany({ where: { createdAt: { gte: from, lt: to }, ...(project && { projectCode: project }) }, select: { category: true, status: true, answeredAt: true, respondBy: true, resolveBy: true, closedAt: true, cause: true, rating: true } });
    const now = new Date();
    const pctOf = (n: number, d: number) => (d ? Math.round((n * 1000) / d) / 10 : null);
    const causes = new Map<string, number>();
    for (const t of rows) if (t.cause.trim()) causes.set(t.cause.trim().toLowerCase(), (causes.get(t.cause.trim().toLowerCase()) ?? 0) + 1);
    const rated = rows.filter((t) => t.rating !== null);
    return {
      total: rows.length,
      byCategory: CATEGORIES.map((c) => ({ category: c, count: rows.filter((t) => t.category === c).length })),
      answeredInTime: pctOf(rows.filter((t) => t.answeredAt && t.answeredAt <= t.respondBy).length, rows.length),
      resolvedInTime: pctOf(rows.filter((t) => t.closedAt ? t.closedAt <= t.resolveBy : t.resolveBy >= now).length, rows.length),
      open: rows.filter((t) => t.status !== 'CLOSED').length,
      rating: rated.length ? Math.round((rated.reduce((x, t) => x + t.rating!, 0) / rated.length) * 10) / 10 : null,
      causes: [...causes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([cause, count]) => ({ cause, count })),
    };
  }

  @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const t = await this.find(id, req);
    const full = await this.prisma.saleTicket.findUniqueOrThrow({ where: { id }, include: { customer: { select: { code: true, name: true, phone: true } }, contract: { select: { code: true, contractNo: true } } } });
    const names = await namesOf(this.prisma, [t.assignedToId]);
    return { ...full, sla: slaText(t), assignee: t.assignedToId ? names.get(t.assignedToId) ?? null : null, respondLate: respondLate(t), resolveLate: resolveLate(t), canAnswer: this.answers(req, t), canReviewPlan: this.reviews(req, t, await isBan(this.prisma, t.projectCode)) };
  }

  @Post()
  @Need('sale.care')
  async create(@Body(body(TicketDto)) dto: TicketDto, @Req() req: AuthedRequest) {
    const project = await this.checkContract(dto);
    const now = new Date();
    const priority = dto.priority ?? (dto.urgent ? 'URGENT' : 'NORMAL');
    const received = dto.receivedAt ? new Date(dto.receivedAt) : now;
    const clock = await this.clock(project, dto.category, priority, received, dto.respondBy);
    const t = await this.prisma.saleTicket.create({
      data: {
        code: await nextCode(this.prisma.saleTicket, 'YC', now), customerId: dto.customerId, contractId: dto.contractId ?? null, kind: dto.kind, category: dto.category, channel: dto.channel,
        title: dto.title, body: dto.body ?? '', projectCode: project, urgent: priority === 'URGENT', priority, receivedAt: received, department: dto.department ?? 'CSKH', ...clock, createdById: req.auth.sub,
      },
    });
    await this.tellSeat(t, req.auth.sub);
    return t;
  }

  /** Changing the matter routes the ticket to the new seat; the SLA clock keeps running from receipt. */
  @Patch(':id')
  @Need('sale.care')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(TicketDto)) dto: TicketDto, @Req() req: AuthedRequest) {
    const t = await this.find(id, req);
    if (t.status === 'CLOSED') throw new ConflictException('Phiếu đã đóng.');
    const project = await this.checkContract(dto);
    const priority = dto.priority ?? (dto.urgent ? 'URGENT' : 'NORMAL');
    const received = dto.receivedAt ? new Date(dto.receivedAt) : t.receivedAt ?? t.createdAt;
    const clock = await this.clock(project, dto.category, priority, received, dto.respondBy);
    const seat = clock.assignedSeat;
    const moved = dto.category !== t.category || priority !== t.priority || received.getTime() !== (t.receivedAt ?? t.createdAt).getTime();
    const resolveBy = moved ? clock.resolveBy : t.resolveBy;
    const respondBy = moved || dto.respondBy ? clock.respondBy : t.respondBy;
    const saved = await this.prisma.saleTicket.update({ where: { id }, data: { customerId: dto.customerId, contractId: dto.contractId ?? null, kind: dto.kind, category: dto.category, channel: dto.channel, title: dto.title, body: dto.body ?? '', projectCode: project, urgent: priority === 'URGENT', priority, receivedAt: received, department: dto.department ?? t.department, assignedSeat: seat, resolveBy, respondBy } });
    if (seat !== t.assignedSeat) await this.tellSeat(saved, req.auth.sub);
    return saved;
  }

  @Delete(':id')
  @Need('sale.care')
  async remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const t = await this.find(id, req);
    if (t.status !== 'OPEN' || t.answeredAt) throw new ConflictException('Phiếu đã xử lý nên không xoá được, hãy đóng phiếu.');
    await this.prisma.saleTicket.delete({ where: { id } });
    return { ok: true };
  }

  @Post(':id/answer')
  @HttpCode(200)
  async answer(@Param('id', ParseUUIDPipe) id: string, @Body(body(AnswerDto)) dto: AnswerDto, @Req() req: AuthedRequest) {
    const t = await this.find(id, req);
    if (!this.answers(req, t)) throw new ForbiddenException('Bạn không có quyền trả lời phiếu này.');
    if (t.status === 'CLOSED') throw new ConflictException('Phiếu đã đóng.');
    if (t.planStatus === 'PENDING') throw new ConflictException('Phương án xử lý đang chờ trưởng bộ phận duyệt.');
    const saved = await this.prisma.saleTicket.update({ where: { id }, data: { answer: dto.answer, answeredAt: t.answeredAt ?? new Date(), assignedToId: req.auth.sub, status: 'ANSWERED', ...(dto.cause !== undefined && { cause: dto.cause }) } });
    if (t.createdById && t.createdById !== req.auth.sub) await this.notifications.notify([t.createdById], { title: `Đã trả lời phiếu ${t.code}`, body: t.title, link: ticketLink(id) });
    return saved;
  }

  /** «Phương án xử lý»: proposed by whoever handles the ticket, then «Chờ duyệt phương án» with the department head. */
  @Post(':id/plan')
  @HttpCode(200)
  async plan(@Param('id', ParseUUIDPipe) id: string, @Body(body(PlanDto)) dto: PlanDto, @Req() req: AuthedRequest) {
    const t = await this.find(id, req);
    if (!this.answers(req, t)) throw new ForbiddenException('Bạn không có quyền xử lý phiếu này.');
    if (t.status === 'CLOSED') throw new ConflictException('Phiếu đã đóng.');
    const saved = await this.prisma.saleTicket.update({ where: { id }, data: { plan: dto.plan, planStatus: 'PENDING', planNote: '', planById: req.auth.sub, ...(t.status === 'OPEN' && { status: 'IN_PROGRESS', assignedToId: req.auth.sub }) } });
    const heads = (await this.notifications.holdersOf(await this.planHead(t))).filter((u) => u !== req.auth.sub);
    await this.notifications.notify(heads, { title: `Duyệt phương án xử lý phiếu ${t.code}`, body: dto.plan.slice(0, 200), link: ticketLink(id) });
    return saved;
  }

  @Post(':id/plan/review')
  @HttpCode(200)
  async reviewPlan(@Param('id', ParseUUIDPipe) id: string, @Body(body(PlanReviewDto)) dto: PlanReviewDto, @Req() req: AuthedRequest) {
    const t = await this.find(id, req);
    if (t.planStatus !== 'PENDING') throw new ConflictException('Phiếu không có phương án chờ duyệt.');
    if (!(req.auth.positions ?? []).includes(await this.planHead(t))) throw new ForbiddenException('Trưởng bộ phận phụ trách mới duyệt phương án.');
    if (!dto.approve && !dto.note) throw new BadRequestException('Ghi lý do trả lại phương án.');
    const saved = await this.prisma.saleTicket.update({ where: { id }, data: { planStatus: dto.approve ? 'APPROVED' : 'RETURNED', planNote: dto.note ?? '' } });
    if (t.planById && t.planById !== req.auth.sub) await this.notifications.notify([t.planById], { title: `Phương án phiếu ${t.code} ${dto.approve ? 'đã được duyệt' : 'bị trả lại'}`, body: dto.note ?? '', link: ticketLink(id) });
    return saved;
  }

  /** Their «Nhận xử lý»: the seat a ticket is routed to takes it. */
  @Post(':id/start')
  @HttpCode(200)
  async start(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const t = await this.find(id, req);
    if (!this.answers(req, t)) throw new ForbiddenException('Bạn không có quyền xử lý phiếu này.');
    if (t.status !== 'OPEN') throw new ConflictException('Chỉ nhận xử lý phiếu mới tiếp nhận.');
    return this.prisma.saleTicket.update({ where: { id }, data: { status: 'IN_PROGRESS', assignedToId: req.auth.sub } });
  }

  /** Their «Mở lại»: an answered or closed ticket goes back to work; the rating of a closed one is dropped. */
  @Post(':id/reopen')
  @HttpCode(200)
  @Need('sale.care')
  async reopen(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const t = await this.find(id, req);
    if (t.status !== 'ANSWERED' && t.status !== 'CLOSED') throw new ConflictException('Chỉ mở lại phiếu đã trả lời hoặc đã đóng.');
    return this.prisma.saleTicket.update({ where: { id }, data: { status: 'IN_PROGRESS', closedAt: null, rating: null, ratingNote: '' } });
  }

  /** QT-KD-04 step 4: the customer does not accept the answer. */
  @Post(':id/escalate')
  @HttpCode(200)
  @Need('sale.care')
  async escalate(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const t = await this.find(id, req);
    if (t.status === 'CLOSED' || t.status === 'ESCALATED') throw new ConflictException('Phiếu đã đóng hoặc đã báo cấp trên.');
    const saved = await this.prisma.saleTicket.update({ where: { id }, data: { status: 'ESCALATED', escalatedAt: new Date() } });
    // QT-16 step 7: for the Ban the Giám đốc Ban meets the customer.
    if (await isBan(this.prisma, t.projectCode)) {
      await this.notifications.notify((await this.notifications.holdersOf(BAN_HEAD)).filter((u) => u !== req.auth.sub), { title: `Khách không đồng ý kết quả: ${t.code}`, body: t.title, link: ticketLink(id) });
      return saved;
    }
    const seats = ['HOME-BOD-01', ...(t.category === 'LEGAL' ? [] : ['HOME-ADM-02'])];
    const people = (await Promise.all(seats.map((s) => this.notifications.holdersOf(s)))).flat().filter((u) => u !== req.auth.sub);
    await this.notifications.notify(people, { title: `Khiếu nại cần Giám đốc Khối xử lý: ${t.code}`, body: t.title, link: ticketLink(id) });
    return saved;
  }

  @Post(':id/close')
  @HttpCode(200)
  @Need('sale.care')
  async close(@Param('id', ParseUUIDPipe) id: string, @Body(body(CloseDto)) dto: CloseDto, @Req() req: AuthedRequest) {
    const t = await this.find(id, req);
    if (t.status === 'CLOSED') throw new ConflictException('Phiếu đã đóng.');
    if (dto.unreachable) {
      const { crm } = await banRules(this.prisma, t.projectCode ?? '');
      const tries = (t.attempts as unknown[]).length;
      if (tries < crm.ticketAttempts) throw new ConflictException(`Đóng phiếu khi đã gọi ${crm.ticketAttempts} lần không liên lạc được (mới ${tries} lần).`);
      return this.prisma.saleTicket.update({ where: { id }, data: { status: 'CLOSED', closedAt: new Date(), ratingNote: dto.ratingNote || `Không liên lạc được khách sau ${tries} lần` } });
    }
    if (!t.answer) throw new BadRequestException('Trả lời khách trước khi đóng phiếu.');
    if (!dto.rating) throw new BadRequestException('Ghi mức hài lòng của khách.');
    return this.prisma.saleTicket.update({ where: { id }, data: { status: 'CLOSED', closedAt: new Date(), rating: dto.rating, ratingNote: dto.ratingNote ?? '' } });
  }

  /** Step 6: a failed call to the customer, logged. */
  @Post(':id/attempt')
  @HttpCode(200)
  @Need('sale.care')
  async attempt(@Param('id', ParseUUIDPipe) id: string, @Body(body(AttemptDto)) dto: AttemptDto, @Req() req: AuthedRequest) {
    const t = await this.find(id, req);
    if (t.status === 'CLOSED') throw new ConflictException('Phiếu đã đóng.');
    return this.prisma.saleTicket.update({ where: { id }, data: { attempts: [...(t.attempts as unknown[]), { at: new Date().toISOString(), byId: req.auth.sub, note: dto.note }] as Prisma.InputJsonValue } });
  }

  /** The seat and the deadlines: the Ban's hours and seats for a Ban project, the Khối's otherwise. */
  private async clock(project: string | null, category: (typeof CATEGORIES)[number], priority: Priority, from: Date, due?: string | null) {
    const urgent = priority === 'URGENT';
    if (await isBan(this.prisma, project)) {
      const { crm } = await banRules(this.prisma, project!);
      return { assignedSeat: BAN_TICKET_SEAT[category], respondBy: new Date(from.getTime() + crm.ticketRespondHours * 3_600_000), resolveBy: new Date(from.getTime() + (urgent ? crm.ticketUrgentHours * 3_600_000 : crm.ticketResolveDays * DAY)) };
    }
    return { assignedSeat: TICKET_SEAT[category], respondBy: due ? new Date(due) : new Date(from.getTime() + SLA_HOURS[priority] * 3_600_000), resolveBy: new Date(from.getTime() + (category === 'LEGAL' ? RESOLVE_DAYS.LEGAL : RESOLVE_DAYS.other) * DAY) };
  }

  private visible(req: AuthedRequest): Prisma.SaleTicketWhereInput {
    if (can(req.auth, 'sale.view')) return {};
    const mine = req.auth.positions ?? [];
    const headed = DEPARTMENTS.filter((d) => mine.includes(PLAN_HEAD[d]));
    return { OR: [{ assignedSeat: { in: mine } }, ...(headed.length ? [{ planStatus: 'PENDING', department: { in: [...headed] } }] : [])] };
  }

  private async planHead(t: Pick<SaleTicket, 'department' | 'projectCode'>) {
    return this.headOf(t, await isBan(this.prisma, t.projectCode));
  }

  private headOf(t: Pick<SaleTicket, 'department'>, ban: boolean) {
    return ban ? BAN_HEAD : PLAN_HEAD[t.department as (typeof DEPARTMENTS)[number]] ?? PLAN_HEAD.CSKH;
  }

  private reviews(req: AuthedRequest, t: Pick<SaleTicket, 'department' | 'planStatus'>, ban: boolean) {
    return t.planStatus === 'PENDING' && (req.auth.positions ?? []).includes(this.headOf(t, ban));
  }

  private answers(req: AuthedRequest, t: Pick<SaleTicket, 'assignedSeat'>) {
    return can(req.auth, 'sale.care') || (!!t.assignedSeat && (req.auth.positions ?? []).includes(t.assignedSeat));
  }

  /** The ticket's project: the contract's, else the one picked. */
  private async checkContract(dto: TicketDto): Promise<string | null> {
    if (!(await this.prisma.saleCustomer.findUnique({ where: { id: dto.customerId }, select: { id: true } }))) throw new BadRequestException('Không tìm thấy khách hàng.');
    if (!dto.contractId) return dto.projectCode ?? null;
    const k = await this.prisma.saleContract.findFirst({ where: { id: dto.contractId, customerId: dto.customerId }, select: { projectCode: true } });
    if (!k) throw new BadRequestException('Hợp đồng không thuộc khách hàng này.');
    return k.projectCode;
  }

  private async tellSeat(t: SaleTicket, by: string) {
    const people = (await this.notifications.holdersOf(t.assignedSeat!)).filter((u) => u !== by);
    await this.notifications.notify(people, { title: `${t.category === 'STAFF' ? 'Phản ánh về nhân sự' : `Phiếu ${t.kind === 'COMPLAINT' ? 'khiếu nại' : 'yêu cầu'} mới`}: ${t.code}`, body: `${t.title}${t.urgent ? ' · khẩn' : ''} · trả lời trước ${t.respondBy.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}`, link: ticketLink(t.id) });
  }

  private async find(id: string, req: AuthedRequest) {
    const t = await this.prisma.saleTicket.findFirst({ where: { id, ...this.visible(req) } });
    if (!t) throw new NotFoundException('Không tìm thấy phiếu.');
    return t;
  }
}
