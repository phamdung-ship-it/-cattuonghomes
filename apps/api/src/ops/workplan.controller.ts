import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Matches, Max, Min, ValidateNested } from 'class-validator';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import type { WorkItem, WorkItemState, WorkPlan } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { meetingLink } from './meetings.controller';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { fiscalQuarterOf, fiscalYearOf } from '../finance/rules';

export const WORK_PLAN_RULE = 'WORK_PLAN';
/** Phụ lục L 5.1: at most five measurable goals a month. */
const MAX_GOALS = 5;
/** Phụ lục L 1.3: next month's plan is made on the 25th; the month is assessed from then on. */
export const PLAN_DAY = 25;
/** Phụ lục L 5.2: the month is reported by the 5th of the next. */
export const REVIEW_DAY = 5;
const VIEW_ALL = 'ops.bsc' as const;

export const nextMonth = (m: string) => { const d = new Date(`${m}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 7); };
export const prevMonth = (m: string) => { const d = new Date(`${m}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); };
export const monthEnd = (m: string) => { const d = new Date(`${nextMonth(m)}-01T00:00:00Z`); d.setUTCDate(0); return d.toISOString().slice(0, 10); };
export const weekOf = (due: string) => Math.min(5, Math.ceil(Number(due.slice(8, 10)) / 7));

class GoalDto {
  @Transform(trim) @IsString() @Length(2, 300) text!: string;
  @IsOptional() @IsUUID() kpiId?: string | null;
  /** A department objective (L17), for a Khối that sets objectives instead of KPIs. */
  @IsOptional() @IsUUID() objectiveId?: string | null;
}
class AiUseDto {
  @Transform(trim) @IsString() @Length(2, 300) text!: string;
  @IsNumber() @Min(0) @Max(500) hours!: number;
}
class RiskDto {
  @Transform(trim) @IsString() @Length(2, 500) text!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) help?: string;
}
class PlanDto {
  @IsArray() @ArrayMaxSize(MAX_GOALS) @ValidateNested({ each: true }) @Type(() => GoalDto) goals!: GoalDto[];
  @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => AiUseDto) aiUses!: AiUseDto[];
  @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => RiskDto) risks!: RiskDto[];
}
class MonthDto {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/) month!: string;
}
class ItemDto {
  @Transform(trim) @IsString() @Length(2, 300) title!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) result?: string;
  @IsDateString({ strict: true }) dueOn!: string;
  @IsOptional() @IsInt() @Min(1) @Max(5) week?: number;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_GOALS - 1) goal?: number | null;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsUUID('all', { each: true }) collaboratorIds?: string[];
  /** The department plan action it carries out. */
  @IsOptional() @IsUUID() actionId?: string | null;
  @IsOptional() @IsString() @Length(1, 20) projectCode?: string | null;
}
class NewItemDto extends ItemDto {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/) month!: string;
  /** The head handing work to someone on the team; empty for one's own plan. */
  @IsOptional() @IsUUID() userId?: string;
  @IsOptional() @IsUUID() meetingActionId?: string;
}
class StateDto {
  @IsIn(['DOING', 'REVIEW', 'DONE', 'CANCELLED']) state!: 'DOING' | 'REVIEW' | 'DONE' | 'CANCELLED';
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}
class CommentDto {
  @Transform(lines) @IsString() @Length(1, 2000) body!: string;
}
class ScoreDto {
  @IsInt() @Min(0) @Max(100) score!: number;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}

type Goal = { text: string; kpiId?: string | null; objectiveId?: string | null };
/** Phụ lục L 5.1: a deliverable comes from the department plan or a meeting; anything else is unplanned and shows as such. */
const sourceOf = (i: Pick<WorkItem, 'actionId' | 'meetingActionId' | 'projectCode'>, names?: Map<string, string>) => (i.projectCode ? `Dự án ${names?.get(i.projectCode) ?? i.projectCode}` : i.actionId ? 'Kế hoạch phòng' : i.meetingActionId ? 'Sau họp' : 'Phát sinh');
const OPEN: WorkItemState[] = ['TODO', 'DOING', 'REVIEW'];

/**
 * OP-03 / Phụ lục L 5.1: a seat holder's month — goals tied to KPIs, the deliverables (own, handed down by the head or
 * taken from a meeting conclusion) on a four-week schedule, work done with AI, risks — approved by the head, worked
 * with collaborators and comments, each deliverable accepted by the head, and the month assessed and confirmed.
 */
@Controller('work-plans')
@UseGuards(AccessTokenGuard)
export class WorkPlanController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {
    approvals.onApproved(WORK_PLAN_RULE, async (r) => {
      const id = (r.payload as { id: string }).id;
      const moved = await this.prisma.workPlan.updateMany({ where: { id, state: 'PENDING' }, data: { state: 'APPROVED', approvedAt: new Date() } });
      if (!moved.count) throw new ConflictException('Kế hoạch không còn chờ duyệt.');
      const p = await this.prisma.workPlan.findUniqueOrThrow({ where: { id } });
      await this.notifications.notify([p.userId], { title: `Kế hoạch tháng ${vnMonth(p.month)} đã được duyệt`, body: '', link: `/ke-hoach-thang?month=${p.month}` });
    });
  }

  /** My plan for a month, with what can go into it. */
  @Get('mine')
  async mine(@Query('month') month: string | undefined, @Req() req: AuthedRequest) {
    const m = /^\d{4}-\d{2}$/.test(month ?? '') ? month! : vnDay(new Date()).slice(0, 7);
    await this.catchUp();
    const plan = await this.prisma.workPlan.findUnique({ where: { userId_month: { userId: req.auth.sub, month: m } } });
    const seat = await this.seatOf(req.auth.sub);
    const [view, team, helping] = await Promise.all([
      plan ? this.view(plan, req) : null,
      this.teamSeats(req),
      this.helping(req.auth.sub, m),
    ]);
    return { month: m, today: vnDay(new Date()), seat: seat?.title ?? null, canCreate: !!seat && !plan, isHead: team.length > 0 || can(req.auth, VIEW_ALL), plan: view, helping };
  }

  /** The people whose seats report to mine (everyone for BSC), each with the month's plan in numbers. */
  @Get('team')
  async team(@Query('month') month: string | undefined, @Req() req: AuthedRequest) {
    const m = /^\d{4}-\d{2}$/.test(month ?? '') ? month! : vnDay(new Date()).slice(0, 7);
    await this.catchUp();
    const all = can(req.auth, VIEW_ALL);
    const team = await this.teamSeats(req);
    const seats = all ? null : team;
    const departments = new Map((await this.prisma.department.findMany({ select: { code: true, name: true } })).map((d) => [d.code, d.name]));
    const today = new Date(vnDay(new Date()));
    const holders = await this.prisma.positionHolder.findMany({
      where: { startsOn: { lte: today }, OR: [{ endsOn: null }, { endsOn: { gte: today } }], user: { status: 'ACTIVE' }, ...(seats ? { positionCode: { in: seats } } : {}) },
      select: { userId: true, user: { select: { fullName: true } }, position: { select: { code: true, title: true, department: true, sortOrder: true } } },
      orderBy: { position: { sortOrder: 'asc' } },
    });
    const plans = await this.prisma.workPlan.findMany({ where: { month: m, userId: { in: holders.map((h) => h.userId) } }, include: { items: { select: { state: true, dueOn: true } } } });
    const byUser = new Map(plans.map((p) => [p.userId, p]));
    const seen = new Set<string>();
    const tday = vnDay(new Date());
    return {
      month: m,
      rows: holders.filter((h) => !seen.has(h.userId) && seen.add(h.userId)).map((h) => {
        const p = byUser.get(h.userId);
        const items = p?.items.filter((i) => i.state !== 'MOVED' && i.state !== 'CANCELLED') ?? [];
        return {
          userId: h.userId, name: h.user.fullName, seat: h.position.title, department: departments.get(h.position.department) ?? h.position.department, mine: team.includes(h.position.code),
          plan: p ? { id: p.id, state: p.state, score: p.score, selfScore: p.selfScore } : null,
          items: items.length, done: items.filter((i) => i.state === 'DONE').length, review: items.filter((i) => i.state === 'REVIEW').length,
          overdue: items.filter((i) => OPEN.includes(i.state) && day(i.dueOn)! < tday).length,
        };
      }),
    };
  }

  /**
   * «Công việc của tôi» as the Khối used it in HTQT: what I do this month and what is still open from before — my plan's
   * deliverables, what I help with, meeting conclusions not yet in a plan — and what I handed to others.
   */
  @Get('board')
  async board(@Req() req: AuthedRequest) {
    const me = req.auth.sub;
    const month = vnDay(new Date()).slice(0, 7);
    const months = { gte: prevMonth(month) };
    const live = { state: { notIn: ['MOVED' as const] }, plan: { month: months } };
    const team = await this.teamSeats(req);
    const [mine, helping, given, actions] = await Promise.all([
      this.prisma.workItem.findMany({ where: { ...live, plan: { userId: me, month: months } }, include: { plan: true, _count: { select: { comments: true } } } }),
      this.prisma.workItem.findMany({ where: { ...live, collaboratorIds: { has: me } }, include: { plan: true, _count: { select: { comments: true } } } }),
      // Handed down by me, or done by my team and waiting for me to accept it.
      this.prisma.workItem.findMany({ where: { ...live, plan: { userId: { not: me }, month: months }, OR: [{ assignedById: me }, { state: 'REVIEW', plan: { positionCode: { in: team } } }] }, include: { plan: true, _count: { select: { comments: true } } } }),
      this.prisma.meetingAction.findMany({ where: { ownerId: me, decision: false, OR: [{ doneAt: null }, { doneAt: { gte: new Date(`${month}-01`) } }] }, include: { meeting: { select: { id: true, title: true, kind: true, projectCode: true } } } }),
    ]);
    const linked = new Set((await this.prisma.workItem.findMany({ where: { meetingActionId: { in: actions.map((a) => a.id) } }, select: { meetingActionId: true } })).map((i) => i.meetingActionId));
    const names = await this.names([...mine, ...helping, ...given].flatMap((i) => [i.plan.userId, i.assignedById, ...i.collaboratorIds]));
    const heads = new Map<string, Role | null>();
    const card = async (i: (typeof mine)[number], role: Role) => {
      // A deliverable's head role is worked out once per plan, not per card.
      if (!heads.has(i.planId)) heads.set(i.planId, role === 'owner' ? 'owner' : await this.role(i.plan, req));
      const r = heads.get(i.planId) ?? role;
      return { ...this.itemView(i, names), kind: 'plan' as const, owner: names.get(i.plan.userId) ?? '—', planId: i.planId, month: i.plan.month, planState: i.plan.state, comments: i._count.comments, source: sourceOf(i, names), can: this.itemCan(i, i.plan, r === 'helper' ? 'helper' : r) };
    };
    const today = vnDay(new Date());
    return {
      today,
      month,
      isHead: team.length > 0,
      mine: [
        ...(await Promise.all(mine.map((i) => card(i, 'owner')))),
        ...(await Promise.all(helping.filter((i) => i.plan.userId !== me).map(async (i) => ({ ...(await card(i, 'helper')), source: 'Phối hợp' })))),
        ...actions.filter((a) => !linked.has(a.id)).map((a) => ({
          id: a.id, kind: 'meeting' as const, title: a.content, dueOn: day(a.dueOn), state: a.doneAt ? 'DONE' : 'TODO', overdue: !a.doneAt && !!a.dueOn && day(a.dueOn)! < today,
          source: 'Sau họp', meeting: a.meeting.title, link: a.meeting.kind === 'SITE' ? `/giao-ban?project=${a.meeting.projectCode}` : meetingLink(a.meetingId),
        })),
      ],
      given: await Promise.all(given.map((i) => card(i, 'head'))),
    };
  }

  /** What a person's department plan has for a month: the quarter's focus tasks and the monthly actions still open. */
  @Get('dept-actions')
  async deptActions(@Query('month') month: string, @Query('userId') userId: string | undefined, @Req() req: AuthedRequest) {
    if (!/^\d{4}-\d{2}$/.test(month ?? '')) throw new BadRequestException('Thiếu tháng.');
    const seat = await this.seatOf(userId ?? req.auth.sub);
    if (!seat) return [];
    const dept = (await this.prisma.position.findUnique({ where: { code: seat.code }, select: { department: true } }))?.department;
    const rows = await this.prisma.deptAction.findMany({
      where: { done: false, plan: { departmentCode: dept ?? '', year: fiscalYearOf(month) }, OR: [{ quarter: fiscalQuarterOf(month) }, { quarter: null }] },
      orderBy: [{ quarter: { sort: 'asc', nulls: 'last' } }, { sortOrder: 'asc' }],
      select: { id: true, title: true, quarter: true },
    });
    return rows.map((a) => ({ value: a.id, label: a.title, quarter: a.quarter }));
  }

  /** Meeting conclusions handed to me that are not in a plan yet. */
  @Get('meeting-actions')
  async meetingActions(@Req() req: AuthedRequest) {
    const rows = await this.prisma.meetingAction.findMany({ where: { ownerId: req.auth.sub, decision: false, doneAt: null }, include: { meeting: { select: { title: true, heldOn: true } } }, orderBy: { dueOn: 'asc' } });
    const taken = new Set((await this.prisma.workItem.findMany({ where: { meetingActionId: { in: rows.map((r) => r.id) } }, select: { meetingActionId: true } })).map((i) => i.meetingActionId));
    return rows.filter((r) => !taken.has(r.id)).map((r) => ({ id: r.id, content: r.content, dueOn: day(r.dueOn), meeting: r.meeting.title }));
  }

  /** Everyone holding a seat, for collaborators. */
  @Get('people')
  async people() {
    const today = new Date(vnDay(new Date()));
    const holders = await this.prisma.positionHolder.findMany({
      where: { startsOn: { lte: today }, OR: [{ endsOn: null }, { endsOn: { gte: today } }], user: { status: 'ACTIVE' } },
      select: { user: { select: { id: true, fullName: true } }, position: { select: { title: true } } },
    });
    const by = new Map<string, string>();
    for (const h of holders) by.set(h.user.id, by.has(h.user.id) ? by.get(h.user.id)! : `${h.user.fullName} · ${h.position.title}`);
    return [...by].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, 'vi'));
  }

  @Get('items/:id')
  async item(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const { item, plan, role } = await this.itemFor(id, req);
    const comments = await this.prisma.workComment.findMany({ where: { itemId: id }, orderBy: { createdAt: 'asc' } });
    const names = await this.names([plan.userId, item.assignedById, item.acceptedById, ...item.collaboratorIds, ...comments.map((c) => c.userId)]);
    return {
      ...this.itemView(item, names),
      plan: { id: plan.id, month: plan.month, state: plan.state, owner: names.get(plan.userId) ?? '—', goals: (plan.goals as Goal[]).map((g) => g.text) },
      action: item.actionId ? await this.prisma.deptAction.findUnique({ where: { id: item.actionId }, select: { id: true, title: true, quarter: true } }) : null,
      comments: comments.map((c) => ({ id: c.id, body: c.body, by: names.get(c.userId) ?? '—', mine: c.userId === req.auth.sub, at: c.createdAt })),
      can: this.itemCan(item, plan, role),
    };
  }

  @Get(':id')
  async one(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.catchUp();
    const plan = await this.prisma.workPlan.findUnique({ where: { id } });
    if (!plan) throw new NotFoundException('Không có kế hoạch này.');
    const role = await this.role(plan, req);
    if (!role) throw new ForbiddenException('Bạn không xem được kế hoạch này.');
    return this.view(plan, req);
  }

  /** Starts my plan for a month; what the month before left open is carried in. */
  @Post()
  async create(@Body(body(MonthDto)) dto: MonthDto, @Req() req: AuthedRequest) {
    const plan = await this.ensure(req.auth.sub, dto.month);
    return { id: plan.id };
  }

  @Put(':id')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(PlanDto)) dto: PlanDto, @Req() req: AuthedRequest) {
    const plan = await this.own(id, req);
    if (plan.state === 'CLOSED') throw new ConflictException('Tháng này đã chốt đánh giá.');
    // Goals are what the head approved; after that only AI use and risks change.
    const goalsLocked = plan.state !== 'DRAFT';
    const picked = dto.goals.flatMap((g) => (g.objectiveId ? [g.objectiveId] : []));
    if (!goalsLocked && picked.length) {
      const allowed = new Set((await this.objectivesFor(plan)).map((o) => o.value));
      if (picked.some((o) => !allowed.has(o))) throw new BadRequestException('Mục tiêu không thuộc mục tiêu năm của phòng.');
    }
    await this.prisma.workPlan.update({
      where: { id },
      data: {
        ...(goalsLocked ? {} : { goals: dto.goals.map((g) => ({ text: g.text, kpiId: g.kpiId ?? null, objectiveId: g.objectiveId ?? null })) }),
        aiUses: dto.aiUses.map((a) => ({ text: a.text, hours: a.hours })),
        risks: dto.risks.map((r) => ({ text: r.text, help: r.help ?? '' })),
      },
    });
    const fresh = dto.risks.filter((r) => r.help && !(plan.risks as { text: string }[]).some((x) => x.text === r.text));
    if (fresh.length) await this.tellHead(plan, `${await this.nameOf(plan.userId)} cần hỗ trợ: ${fresh[0]!.text}`, `/ke-hoach-thang/${id}`);
    return { ok: true };
  }

  @Post(':id/submit')
  @HttpCode(200)
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const plan = await this.own(id, req);
    if (plan.state !== 'DRAFT') throw new ConflictException('Kế hoạch đã gửi duyệt.');
    const items = await this.prisma.workItem.count({ where: { planId: id, state: { notIn: ['MOVED', 'CANCELLED'] } } });
    if (!items) throw new BadRequestException('Kế hoạch cần ít nhất một việc phải xong.');
    if (!(plan.goals as Goal[]).length) throw new BadRequestException('Kế hoạch cần ít nhất một mục tiêu tháng.');
    if (!(await this.headSeat(plan.positionCode))) {
      await this.prisma.workPlan.update({ where: { id }, data: { state: 'APPROVED', submittedAt: new Date(), approvedAt: new Date() } });
      return { approved: true };
    }
    const name = await this.nameOf(plan.userId);
    const request = await this.approvals.submit({
      ruleCode: WORK_PLAN_RULE, docRef: `KHT-${plan.month}-${plan.positionCode}`, title: `Kế hoạch tháng ${vnMonth(plan.month)}: ${name}`, amount: 0,
      link: `/ke-hoach-thang/${id}`, createdById: req.auth.sub, preparerPosition: plan.positionCode, payload: { id },
    });
    await this.prisma.workPlan.update({ where: { id }, data: { state: 'PENDING', requestId: request.id, submittedAt: new Date() } });
    return { approved: false };
  }

  /** The holder's own assessment of the month, from the 25th on. */
  @Post(':id/review')
  @HttpCode(200)
  async review(@Param('id', ParseUUIDPipe) id: string, @Body(body(ScoreDto)) dto: ScoreDto, @Req() req: AuthedRequest) {
    const plan = await this.own(id, req);
    if (plan.state !== 'APPROVED') throw new ConflictException('Chỉ tự đánh giá kế hoạch đã duyệt và chưa đánh giá.');
    if (vnDay(new Date()) < `${plan.month}-${PLAN_DAY}`) throw new BadRequestException(`Tự đánh giá từ ngày ${PLAN_DAY}/${plan.month.slice(5)}.`);
    const head = await this.headSeat(plan.positionCode);
    await this.prisma.workPlan.update({
      where: { id },
      data: head ? { state: 'REVIEW', selfScore: dto.score, selfNote: dto.note ?? '' } : { state: 'CLOSED', selfScore: dto.score, selfNote: dto.note ?? '', score: dto.score, confirmedById: req.auth.sub, confirmedAt: new Date() },
    });
    if (head) await this.tellHead(plan, `Xác nhận đánh giá tháng ${vnMonth(plan.month)}: ${await this.nameOf(plan.userId)}`, `/ke-hoach-thang/${id}`);
    return { ok: true };
  }

  /** The head confirms the month's score; it is what the monthly KPI reads. */
  @Post(':id/confirm')
  @HttpCode(200)
  async confirm(@Param('id', ParseUUIDPipe) id: string, @Body(body(ScoreDto)) dto: ScoreDto, @Req() req: AuthedRequest) {
    const plan = await this.prisma.workPlan.findUnique({ where: { id } });
    if (!plan) throw new NotFoundException('Không có kế hoạch này.');
    if ((await this.role(plan, req)) !== 'head') throw new ForbiddenException('Chỉ trưởng bộ phận xác nhận đánh giá.');
    if (plan.state !== 'REVIEW') throw new ConflictException('Kế hoạch chưa tự đánh giá hoặc đã chốt.');
    await this.prisma.workPlan.update({ where: { id }, data: { state: 'CLOSED', score: dto.score, headNote: dto.note ?? '', confirmedById: req.auth.sub, confirmedAt: new Date() } });
    await this.notifications.notify([plan.userId], { title: `Đánh giá tháng ${vnMonth(plan.month)}: ${dto.score} điểm`, body: dto.note ?? '', link: `/ke-hoach-thang?month=${plan.month}` });
    return { ok: true };
  }

  /** A deliverable into my plan, or one handed down by the head; a meeting conclusion keeps its link. */
  @Post('items')
  async addItem(@Body(body(NewItemDto)) dto: NewItemDto, @Req() req: AuthedRequest) {
    const userId = dto.userId ?? req.auth.sub;
    if (userId !== req.auth.sub) {
      const seat = await this.seatOf(userId);
      if (!seat || !(await this.isHeadOf(seat.code, req))) throw new ForbiddenException('Chỉ giao việc cho người trong bộ phận mình.');
    }
    if (dto.meetingActionId) {
      const a = await this.prisma.meetingAction.findUnique({ where: { id: dto.meetingActionId } });
      if (!a || a.ownerId !== userId || a.doneAt) throw new BadRequestException('Kết luận họp này không giao cho người lập kế hoạch hoặc đã xong.');
    }
    const plan = await this.ensure(userId, dto.month);
    if (plan.state === 'CLOSED') throw new ConflictException('Tháng này đã chốt đánh giá.');
    this.inMonth(dto.dueOn, plan.month);
    await this.checkAction(dto.actionId, plan);
    const n = await this.prisma.workItem.count({ where: { planId: plan.id } });
    try {
      await this.project(dto.projectCode);
      const item = await this.prisma.workItem.create({ data: { planId: plan.id, ...this.fields(dto, plan), assignedById: req.auth.sub, meetingActionId: dto.meetingActionId ?? null, sortOrder: n } });
      if (userId !== req.auth.sub) await this.notifications.notify([userId], { title: `Việc mới được giao: ${dto.title}`, body: `Hạn ${vn(dto.dueOn)}`, link: itemLink(item.id) });
      await this.tellCollaborators(item, [], req.auth.sub);
      return { id: item.id, planId: plan.id };
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002') throw new ConflictException('Kết luận họp này đã nằm trong kế hoạch.');
      throw e;
    }
  }

  @Put('items/:id')
  async updateItem(@Param('id', ParseUUIDPipe) id: string, @Body(body(ItemDto)) dto: ItemDto, @Req() req: AuthedRequest) {
    const { item, plan, role } = await this.itemFor(id, req);
    if (!this.itemCan(item, plan, role).edit) throw new ForbiddenException('Bạn không sửa được việc này.');
    this.inMonth(dto.dueOn, plan.month);
    if (dto.actionId !== item.actionId) await this.checkAction(dto.actionId, plan);
    await this.project(dto.projectCode);
    await this.prisma.workItem.update({ where: { id }, data: this.fields(dto, plan) });
    await this.tellCollaborators({ ...item, collaboratorIds: dto.collaboratorIds ?? [] }, item.collaboratorIds, req.auth.sub);
    return { ok: true };
  }

  @Delete('items/:id')
  async removeItem(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const { item, plan, role } = await this.itemFor(id, req);
    if (!this.itemCan(item, plan, role).remove) throw new ForbiddenException('Việc trong kế hoạch đã duyệt chỉ huỷ được, không xoá.');
    await this.prisma.workItem.delete({ where: { id } });
    return { ok: true };
  }

  /**
   * The holder starts and reports done; the head accepts or sends it back. A seat with nobody above it closes its own work.
   * A meeting conclusion is closed with the item.
   */
  @Post('items/:id/state')
  @HttpCode(200)
  async state(@Param('id', ParseUUIDPipe) id: string, @Body(body(StateDto)) dto: StateDto, @Req() req: AuthedRequest) {
    const { item, plan, role } = await this.itemFor(id, req);
    const c = this.itemCan(item, plan, role);
    const allowed = { DOING: c.start || c.reopen, REVIEW: c.report, DONE: c.accept || (c.report && !(await this.headSeat(plan.positionCode))), CANCELLED: c.cancel }[dto.state];
    if (!allowed) throw new ConflictException('Không chuyển được việc sang trạng thái này.');
    if ((dto.state === 'REVIEW' || dto.state === 'CANCELLED' || (dto.state === 'DOING' && item.state === 'REVIEW')) && !dto.note?.trim()) throw new BadRequestException('Cần ghi kết quả hoặc lý do.');
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.workItem.update({
        where: { id },
        data: {
          state: dto.state,
          ...(dto.state === 'REVIEW' ? { doneNote: dto.note ?? '', doneAt: now } : {}),
          ...(dto.state === 'DONE' ? { acceptedById: req.auth.sub, doneAt: item.doneAt ?? now, ...(item.state !== 'REVIEW' && dto.note ? { doneNote: dto.note } : {}) } : {}),
          ...(dto.state === 'DOING' && item.state === 'REVIEW' ? { doneAt: null } : {}),
        },
      });
      // Sent back or cancelled: the reason stays in the thread so the holder sees why.
      if (dto.note && (dto.state === 'CANCELLED' || (dto.state === 'DOING' && item.state === 'REVIEW'))) await tx.workComment.create({ data: { itemId: id, userId: req.auth.sub, body: dto.note } });
      if (dto.state === 'DONE' && item.meetingActionId) await tx.meetingAction.updateMany({ where: { id: item.meetingActionId, doneAt: null }, data: { doneAt: now, doneNote: item.doneNote || dto.note || '' } });
    });
    if (dto.state === 'REVIEW') await this.tellHead(plan, `Chờ nghiệm thu: ${item.title}`, itemLink(id));
    if (role === 'head' && dto.state !== 'REVIEW') {
      const label = dto.state === 'DONE' ? 'Đã nghiệm thu' : dto.state === 'CANCELLED' ? 'Đã huỷ' : 'Làm lại';
      await this.notifications.notify([plan.userId], { title: `${label}: ${item.title}`, body: dto.note ?? '', link: itemLink(id) });
    }
    return { ok: true };
  }

  @Post('items/:id/comments')
  async comment(@Param('id', ParseUUIDPipe) id: string, @Body(body(CommentDto)) dto: CommentDto, @Req() req: AuthedRequest) {
    const { item, plan } = await this.itemFor(id, req);
    const c = await this.prisma.workComment.create({ data: { itemId: id, userId: req.auth.sub, body: dto.body } });
    const head = await this.headSeat(plan.positionCode);
    const heads = head ? await this.notifications.holdersOf(head) : [];
    const to = [plan.userId, ...item.collaboratorIds, ...heads].filter((u) => u !== req.auth.sub);
    await this.notifications.notify(to, { title: `${await this.nameOf(req.auth.sub)} bình luận: ${item.title}`, body: dto.body.slice(0, 200), link: itemLink(id) });
    return { id: c.id };
  }

  @Delete('comments/:id')
  async uncomment(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const c = await this.prisma.workComment.findUnique({ where: { id } });
    if (!c || c.userId !== req.auth.sub) throw new ForbiddenException('Chỉ xoá được bình luận của mình.');
    await this.prisma.workComment.delete({ where: { id } });
    return { ok: true };
  }

  private async view(plan: WorkPlan, req: AuthedRequest) {
    const role = await this.role(plan, req);
    const items = await this.prisma.workItem.findMany({ where: { planId: plan.id }, orderBy: [{ week: 'asc' }, { dueOn: 'asc' }, { sortOrder: 'asc' }], include: { _count: { select: { comments: true } } } });
    const head = await this.headSeat(plan.positionCode);
    const [names, seat, headTitle, kpis, objectives] = await Promise.all([
      this.names([plan.userId, plan.confirmedById, ...items.flatMap((i) => [i.assignedById, i.acceptedById, ...i.collaboratorIds])]),
      this.prisma.position.findUnique({ where: { code: plan.positionCode }, select: { title: true, department: true } }),
      head ? this.prisma.position.findUnique({ where: { code: head }, select: { title: true } }) : null,
      this.kpisFor(plan),
      this.objectivesFor(plan),
    ]);
    const today = vnDay(new Date());
    const live = items.filter((i) => i.state !== 'MOVED' && i.state !== 'CANCELLED');
    const due = live.filter((i) => day(i.dueOn)! <= [today, monthEnd(plan.month)].sort()[0]!);
    const onTime = due.length ? Math.round((due.filter((i) => i.state === 'DONE' && i.doneAt && vnDay(i.doneAt) <= day(i.dueOn)!).length / due.length) * 100) : null;
    const owner = role === 'owner';
    return {
      id: plan.id, month: plan.month, state: plan.state, owner: names.get(plan.userId) ?? '—', ownerId: plan.userId, seat: seat?.title ?? plan.positionCode, head: headTitle?.title ?? null,
      goals: plan.goals as Goal[], aiUses: plan.aiUses as { text: string; hours: number }[], risks: plan.risks as { text: string; help: string }[],
      submittedAt: plan.submittedAt, approvedAt: plan.approvedAt, requestId: plan.requestId,
      selfScore: plan.selfScore, selfNote: plan.selfNote, score: plan.score, headNote: plan.headNote, confirmedBy: plan.confirmedById ? names.get(plan.confirmedById) ?? '—' : null,
      onTime, kpis, objectives,
      items: items.map((i) => ({ ...this.itemView(i, names), comments: i._count.comments, can: this.itemCan(i, plan, role) })),
      role,
      can: {
        edit: owner && plan.state !== 'CLOSED',
        goals: owner && plan.state === 'DRAFT',
        add: (owner || role === 'head') && plan.state !== 'CLOSED',
        submit: owner && plan.state === 'DRAFT',
        review: owner && plan.state === 'APPROVED' && today >= `${plan.month}-${PLAN_DAY}`,
        confirm: role === 'head' && plan.state === 'REVIEW',
        approve: role === 'head' && plan.state === 'PENDING',
      },
    };
  }

  private itemView(i: WorkItem, names: Map<string, string>) {
    const today = vnDay(new Date());
    return {
      id: i.id, title: i.title, result: i.result, dueOn: day(i.dueOn)!, week: i.week, state: i.state, goal: i.goal,
      collaboratorIds: i.collaboratorIds, collaborators: i.collaboratorIds.map((u) => names.get(u) ?? '—'),
      assignedBy: names.get(i.assignedById) ?? '—', fromMeeting: !!i.meetingActionId, carried: !!i.fromId, source: sourceOf(i, names), actionId: i.actionId, projectCode: i.projectCode,
      doneNote: i.doneNote, doneAt: i.doneAt, acceptedBy: i.acceptedById ? names.get(i.acceptedById) ?? '—' : null,
      overdue: OPEN.includes(i.state) && day(i.dueOn)! < today,
    };
  }

  private itemCan(i: WorkItem, plan: WorkPlan, role: Role | null) {
    const owner = role === 'owner';
    const head = role === 'head';
    const live = plan.state !== 'CLOSED' && OPEN.includes(i.state);
    const working = live && plan.state !== 'DRAFT' && plan.state !== 'PENDING';
    return {
      edit: (owner || head) && live && i.state !== 'REVIEW',
      remove: (owner && plan.state === 'DRAFT') || (head && i.assignedById !== plan.userId && i.state === 'TODO' && plan.state !== 'CLOSED'),
      start: owner && working && i.state === 'TODO',
      report: owner && working && i.state !== 'REVIEW',
      // The result files are the owner's to add while the plan is open, also on a draft plan and while waiting for acceptance.
      files: owner && plan.state !== 'CLOSED' && i.state !== 'CANCELLED',
      accept: head && working && i.state === 'REVIEW',
      reopen: head && working && i.state === 'REVIEW',
      cancel: (owner || head) && working && i.state !== 'REVIEW',
      comment: !!role,
    };
  }

  private async project(code: string | null | undefined) {
    if (!code) return;
    const [project, work] = await Promise.all([this.prisma.project.findUnique({ where: { code }, select: { code: true } }), this.prisma.workProject.findUnique({ where: { code }, select: { active: true } })]);
    if (!project && !work?.active) throw new BadRequestException('Không có dự án này.');
  }

  private fields(dto: ItemDto, plan: WorkPlan) {
    if (dto.goal != null && dto.goal >= (plan.goals as Goal[]).length) throw new BadRequestException('Mục tiêu không có trong kế hoạch.');
    return { title: dto.title, result: dto.result ?? '', dueOn: new Date(dto.dueOn), week: dto.week ?? weekOf(dto.dueOn), goal: dto.goal ?? null, actionId: dto.actionId ?? null, projectCode: dto.projectCode ?? null, collaboratorIds: [...new Set(dto.collaboratorIds ?? [])].filter((u) => u !== plan.userId) };
  }

  private inMonth(due: string, month: string) {
    if (due.slice(0, 7) !== month) throw new BadRequestException(`Hạn phải trong tháng ${vnMonth(month)}.`);
  }

  /** The plan for a person and month, made on first use; unfinished work of the month before moves in. */
  private async ensure(userId: string, month: string): Promise<WorkPlan> {
    const found = await this.prisma.workPlan.findUnique({ where: { userId_month: { userId, month } } });
    if (found) return found;
    const seat = await this.seatOf(userId);
    if (!seat) throw new ForbiddenException('Chỉ người giữ vị trí trong Khối lập kế hoạch tháng.');
    if (month < prevMonth(vnDay(new Date()).slice(0, 7))) throw new BadRequestException('Không lập kế hoạch cho tháng đã qua.');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`work-plan:${userId}:${month}`}))`;
      const again = await tx.workPlan.findUnique({ where: { userId_month: { userId, month } } });
      if (again) return again;
      const before = await tx.workPlan.findUnique({ where: { userId_month: { userId, month: prevMonth(month) } }, include: { items: { where: { state: { in: OPEN } } } } });
      const plan = await tx.workPlan.create({ data: { userId, month, positionCode: seat.code, goals: await this.inheritedGoals(seat.department, month, before ? (before.goals as Goal[]) : []) } });
      for (const [n, i] of (before?.items ?? []).entries()) {
        const due = `${month}-07`;
        await tx.workItem.create({ data: { planId: plan.id, title: i.title, result: i.result, dueOn: new Date(due), week: 1, state: i.state === 'REVIEW' ? 'DOING' : i.state, collaboratorIds: i.collaboratorIds, assignedById: i.assignedById, actionId: i.actionId, fromId: i.id, sortOrder: n } });
        await tx.workItem.update({ where: { id: i.id }, data: { state: 'MOVED' } });
      }
      return plan;
    });
  }

  /** The action must be in the plan owner's department plan for that year, of the month's quarter or a monthly one, and still open. */
  private async checkAction(actionId: string | null | undefined, plan: WorkPlan) {
    if (!actionId) return;
    const a = await this.prisma.deptAction.findUnique({ where: { id: actionId }, include: { plan: true } });
    const dept = (await this.prisma.position.findUnique({ where: { code: plan.positionCode }, select: { department: true } }))?.department;
    if (!a || a.done || a.plan.departmentCode !== dept || a.plan.year !== fiscalYearOf(plan.month) || (a.quarter !== null && a.quarter !== fiscalQuarterOf(plan.month))) {
      throw new BadRequestException('Hành động này không thuộc kế hoạch phòng của tháng này.');
    }
  }

  private async catchUp() {
    const pending = await this.prisma.workPlan.findMany({ where: { state: 'PENDING', requestId: { not: null } }, select: { id: true, requestId: true } });
    const moved = await lapsed(this.prisma, pending.map((p) => p.requestId));
    const back = pending.filter((p) => moved.has(p.requestId!)).map((p) => p.id);
    if (back.length) await this.prisma.workPlan.updateMany({ where: { id: { in: back } }, data: { state: 'DRAFT' } });
  }

  private async helping(userId: string, month: string) {
    const items = await this.prisma.workItem.findMany({ where: { collaboratorIds: { has: userId }, plan: { month }, state: { notIn: ['MOVED'] } }, include: { plan: { select: { id: true, userId: true } } }, orderBy: { dueOn: 'asc' } });
    const names = await this.names(items.flatMap((i) => [i.plan.userId, i.assignedById, ...i.collaboratorIds]));
    return items.map((i) => ({ ...this.itemView(i, names), planId: i.plan.id, owner: names.get(i.plan.userId) ?? '—' }));
  }

  private async kpisFor(plan: WorkPlan) {
    const seat = await this.prisma.position.findUnique({ where: { code: plan.positionCode }, select: { department: true } });
    const rows = await this.prisma.kpi.findMany({
      where: { year: Number(plan.month.slice(0, 4)), OR: [{ level: 'POSITION', positionCode: plan.positionCode }, { level: 'DEPARTMENT', departmentCode: seat?.department ?? '' }] },
      orderBy: [{ level: 'desc' }, { sortOrder: 'asc' }], select: { id: true, name: true, level: true, target: true, unit: true },
    });
    return rows.map((k) => ({ value: k.id, label: `${k.level === 'POSITION' ? 'Vị trí' : 'Phòng'} · ${k.name} (${Number(k.target)}${k.unit === '%' ? '%' : ` ${k.unit}`})` }));
  }

  /** The department objectives of the month's fiscal year, those set for this very month first. */
  private async monthObjectives(department: string, month: string) {
    const m = Number(month.slice(5, 7));
    const rows = await this.prisma.objective.findMany({ where: { year: fiscalYearOf(month), departmentCode: department }, orderBy: { sortOrder: 'asc' }, select: { id: true, title: true, months: true } });
    return rows.map((o) => ({ ...o, thisMonth: o.months.includes(m) })).sort((a, b) => Number(b.thisMonth) - Number(a.thisMonth));
  }

  /** L63: a new month starts with the department objectives set for that month, then last month's goals, five at most. */
  private async inheritedGoals(department: string, month: string, before: Goal[]): Promise<Goal[]> {
    const due = (await this.monthObjectives(department, month)).filter((o) => o.thisMonth).map((o) => ({ text: o.title, kpiId: null, objectiveId: o.id }));
    const taken = new Set(due.map((g) => g.objectiveId));
    return [...due, ...before.filter((g) => !g.objectiveId || !taken.has(g.objectiveId))].slice(0, MAX_GOALS);
  }

  private async objectivesFor(plan: WorkPlan) {
    const seat = await this.prisma.position.findUnique({ where: { code: plan.positionCode }, select: { department: true } });
    const rows = await this.monthObjectives(seat?.department ?? '', plan.month);
    return rows.map((o) => ({ value: o.id, label: `${o.thisMonth ? 'Tháng này' : 'Mục tiêu phòng'} · ${o.title}` }));
  }

  private async itemFor(id: string, req: AuthedRequest) {
    const item = await this.prisma.workItem.findUnique({ where: { id }, include: { plan: true } });
    if (!item) throw new NotFoundException('Không có việc này.');
    const role = (await this.role(item.plan, req)) ?? (item.collaboratorIds.includes(req.auth.sub) ? 'helper' : null);
    if (!role) throw new ForbiddenException('Bạn không xem được việc này.');
    return { item, plan: item.plan, role };
  }

  private async role(plan: WorkPlan, req: AuthedRequest): Promise<Role | null> {
    if (plan.userId === req.auth.sub) return 'owner';
    if (await this.isHeadOf(plan.positionCode, req)) return 'head';
    return can(req.auth, VIEW_ALL) ? 'viewer' : null;
  }

  private async own(id: string, req: AuthedRequest) {
    const plan = await this.prisma.workPlan.findUnique({ where: { id } });
    if (!plan) throw new NotFoundException('Không có kế hoạch này.');
    if (plan.userId !== req.auth.sub) throw new ForbiddenException('Chỉ người lập sửa kế hoạch của mình.');
    return plan;
  }

  private async headSeat(code: string) {
    return (await this.prisma.position.findUnique({ where: { code }, select: { reportsTo: true } }))?.reportsTo ?? null;
  }

  private async isHeadOf(code: string, req: AuthedRequest) {
    const head = await this.headSeat(code);
    return !!head && req.auth.positions.includes(head);
  }

  private async teamSeats(req: AuthedRequest) {
    if (!req.auth.positions.length) return [];
    return (await this.prisma.position.findMany({ where: { reportsTo: { in: req.auth.positions }, active: true }, select: { code: true } })).map((p) => p.code);
  }

  /** The seat a person plans in: a Khối-wide holding before a project one. */
  private async seatOf(userId: string) {
    const today = new Date(vnDay(new Date()));
    const h = await this.prisma.positionHolder.findFirst({
      where: { userId, startsOn: { lte: today }, OR: [{ endsOn: null }, { endsOn: { gte: today } }] },
      orderBy: [{ projectCode: { sort: 'asc', nulls: 'first' } }, { startsOn: 'asc' }],
      select: { position: { select: { code: true, title: true, department: true } } },
    });
    return h?.position ?? null;
  }

  private async tellHead(plan: WorkPlan, title: string, link: string) {
    const head = await this.headSeat(plan.positionCode);
    if (head) await this.notifications.notify(await this.notifications.holdersOf(head), { title, body: '', link });
  }

  private async tellCollaborators(item: Pick<WorkItem, 'id' | 'title' | 'planId' | 'collaboratorIds'>, before: string[], by: string) {
    const added = item.collaboratorIds.filter((u) => !before.includes(u) && u !== by);
    if (added.length) await this.notifications.notify(added, { title: `Bạn phối hợp: ${item.title}`, body: '', link: itemLink(item.id) });
  }

  private async nameOf(id: string) {
    return (await this.prisma.user.findUnique({ where: { id }, select: { fullName: true } }))?.fullName ?? '';
  }

  private async names(ids: (string | null)[]) {
    const set = [...new Set(ids.filter((x): x is string => !!x))];
    // Work projects ride along keyed by code, so a work item's source reads by name (L54).
    const [users, projects] = await Promise.all([this.prisma.user.findMany({ where: { id: { in: set } }, select: { id: true, fullName: true } }), this.prisma.workProject.findMany({ select: { code: true, name: true } })]);
    return new Map([...users.map((u) => [u.id, u.fullName] as const), ...projects.map((p) => [p.code, p.name] as const)]);
  }
}

type Role = 'owner' | 'head' | 'viewer' | 'helper';
const vnMonth = (m: string) => `${m.slice(5)}/${m.slice(0, 4)}`;
/** Opens the item over whichever plan screen the reader lands on, so a collaborator needs no right to the whole plan. */
const itemLink = (id: string) => `/ke-hoach-thang?item=${id}`;
const vn = (d: string) => d.split('-').reverse().join('/');
