import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsOptional, IsString, Length } from 'class-validator';
import { ApprovalsService } from '../approvals/approvals.service';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { projectName } from '../catalog/codes';
import type { ScheduleTask } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { inScope, seatScopes, vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { LIFE_STEPS } from '../intake/lifecycle';
import { type Paper, paperOf } from './papers';
import { monthOf, weekOf } from './plan';
import { ProgressService } from './progress.service';
import { day, linksOf, outline, ScheduleService } from './schedule.service';
import { KHOI_CONG } from './template';
import { GATE_HORIZON_DAYS } from '../catalog/khoi.controller';
import { readiness } from './start.controller';

/** Spec 6.11: Quá hạn is set by the system; Vướng mắc and Đang làm by the owner; Hoàn thành by the actual finish. */
export type TaskStatus = 'done' | 'stuck' | 'overdue' | 'doing' | 'todo' | 'later';

export function statusOf(t: Pick<ScheduleTask, 'progress' | 'actualStart' | 'actualFinish' | 'state' | 'early'> & { startsOn: string | null; endsOn: string | null }, today: string): TaskStatus {
  if (t.progress === 100 || t.actualFinish) return 'done';
  if (t.state === 'STUCK') return 'stuck';
  if (t.endsOn && t.endsOn < today) return 'overdue';
  if (t.state === 'DOING' || t.actualStart || t.progress > 0) return 'doing';
  // «Làm trước» lines are meant to be prepared now, ahead of their window (plan: «Làm ngay, trước tháng T1»).
  return (t.startsOn && t.startsOn <= today) || t.early ? 'todo' : 'later';
}

class StateDto {
  @IsOptional() @IsIn(['DOING', 'STUCK']) state!: 'DOING' | 'STUCK' | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
}

class DoneDto {
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
  /** Spec 14.1 field 15: the actual date is recorded with the evidence but may be set back, e.g. a decision issued last month. */
  @IsOptional() @IsDateString({ strict: true }) on?: string;
}

class ExtendDto {
  @IsDateString({ strict: true }) endsOn!: string;
  @Transform(trim) @IsString() @Length(3, 1000) reason!: string;
}

export const EXTEND_RULES = ['TASK_EXTEND', 'TASK_EXTEND_MILESTONE'];

/** «Nhiệm vụ của tôi»: every plan line of the seats a person holds, across projects, closed with evidence. */
@Controller('tasks')
@UseGuards(AccessTokenGuard)
export class TasksController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ProgressService) private readonly progress: ProgressService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(ScheduleService) private readonly plans: ScheduleService,
  ) {
    for (const rule of EXTEND_RULES) {
      approvals.onApproved(rule, async (r) => {
        const { taskId, endsOn } = r.payload as { taskId: string; endsOn: string };
        await this.moveEnd(taskId, endsOn);
        await this.notifications.notify([r.createdById], { title: `Đã duyệt lùi hạn: ${r.title}`, link: '/nhiem-vu' });
      });
    }
  }

  /**
   * The lines of the user's own seats; `seat` opens another seat's list for those allowed to (PMO-01,
   * BOD-01). Someone holding no seat but allowed to see all gets every line. All frames are cut on
   * the screen: a project holds a few hundred lines.
   */
  @Get('mine')
  async mine(@Query('project') project: string | undefined, @Query('seat') seat: string | undefined, @Req() req: AuthedRequest) {
    const all = can(req.auth, 'pm.tasks.all');
    if (seat && !all && !req.auth.positions.includes(seat)) throw new ForbiddenException('Bạn chỉ xem được nhiệm vụ của vị trí mình giữ.');
    const seats = seat ? [seat] : req.auth.positions;
    // Opening another seat's list shows all of it; one's own list keeps to the projects and lots assigned.
    const [scopes, tasks, lotRows, titleRows, pendingRows, stepRows] = await Promise.all([
      seat ? null : seatScopes(this.prisma, req.auth.sub, req.auth.positions),
      this.prisma.scheduleTask.findMany({ where: { ...(project && { projectCode: project }), project: { active: true, stage: { not: 'COMPLETED' } } }, include: { _count: { select: { children: true } } } }),
      this.prisma.lot.findMany({ select: { projectCode: true, code: true, name: true } }),
      this.prisma.position.findMany({ select: { code: true, title: true } }),
      this.prisma.approvalRequest.findMany({ where: { ruleCode: { in: EXTEND_RULES }, status: 'PENDING' }, select: { id: true, payload: true } }),
      this.prisma.lotStep.findMany({ where: { ...(project && { projectCode: project }) }, select: { projectCode: true, lotCode: true, code: true } }),
    ]);
    const today = vnDay(new Date());
    const projects = new Map((await this.prisma.project.findMany({ where: { code: { in: [...new Set(tasks.map((t) => t.projectCode))] } }, select: { code: true, name: true, displayName: true } })).map((p) => [p.code, p]));
    const lots = new Map(lotRows.map((l) => [`${l.projectCode}/${l.code}`, l.name]));
    const titles = new Map(titleRows.map((p) => [p.code, p.title]));
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const wbs = new Map<string, string>();
    for (const code of projects.keys()) for (const o of outline(tasks.filter((t) => t.projectCode === code))) wbs.set(o.id, o.wbs);
    const done = (t: ScheduleTask) => t.progress === 100 || !!t.actualFinish;
    const pending = new Map(pendingRows
      .map((r) => { const p = r.payload as { taskId: string; endsOn: string; reason: string }; return [p.taskId, { requestId: r.id, endsOn: p.endsOn, reason: p.reason }] as const; }));
    const closedSteps = new Set(stepRows.map((s) => `${s.projectCode}/${s.lotCode}/${s.code}`));
    const lines = tasks
      .filter((t) => !t._count.children && !t.milestone && t.ownerPosition && (seats.length ? (scopes ? inScope(scopes, t.ownerPosition, t.projectCode, t.lotCode) : seats.includes(t.ownerPosition)) : all))
      .map((t) => {
        const p = projects.get(t.projectCode)!;
        return {
          id: t.id, project: { code: p.code, name: projectName(p) }, wbs: wbs.get(t.id) ?? '', code: t.code, name: t.name, track: t.track,
          lot: t.lotCode ? { code: t.lotCode, name: lots.get(`${t.projectCode}/${t.lotCode}`) ?? t.lotCode } : null,
          owner: { code: t.ownerPosition!, title: titles.get(t.ownerPosition!) ?? t.ownerPosition! },
          startsOn: day(t.startsOn), endsOn: day(t.endsOn), milestone: t.milestone, condition: t.condition, aiStaff: t.aiStaff, early: t.early, doer: t.doer,
          state: t.state, stateNote: t.stateNote, actualFinish: day(t.actualFinish), progress: t.progress,
          status: statusOf({ ...t, startsOn: day(t.startsOn), endsOn: day(t.endsOn) }, today),
          paper: needOf(t, closedSteps),
          extension: pending.get(t.id) ?? null,
          before: linksOf(t).map((k) => byId.get(k.id)).filter((b): b is (typeof tasks)[number] => !!b).map((b) => ({ name: b.name, code: b.code, done: done(b) })),
        };
      });
    const mySeats = (seat ? [seat] : req.auth.positions).map((c) => ({ code: c, title: titles.get(c) ?? c }));
    return { today, seats: mySeats, canSwitch: all, lines };
  }

  /**
   * NV-05: what lies around my own work in a date range, by layer: the lines before and after mine, other
   * people's lines in my lots, milestones, site meetings, acceptance requests, bond expiries and legal steps.
   */
  @Get('layers')
  async layers(@Query('from') from: string, @Query('to') to: string, @Req() req: AuthedRequest) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from ?? '') || !/^\d{4}-\d{2}-\d{2}$/.test(to ?? '')) throw new BadRequestException('Chọn khoảng ngày.');
    const range = { gte: new Date(from), lte: new Date(to) };
    const tasks = await this.prisma.scheduleTask.findMany({ where: { project: { active: true, stage: { not: 'COMPLETED' } } }, select: { id: true, projectCode: true, lotCode: true, name: true, ownerPosition: true, endsOn: true, milestone: true, track: true, links: true, actualFinish: true, _count: { select: { children: true } } } });
    const mine = tasks.filter((t) => !t._count.children && t.ownerPosition && req.auth.positions.includes(t.ownerPosition));
    const projects = [...new Set(mine.map((t) => t.projectCode))];
    const lots = new Set(mine.filter((t) => t.lotCode).map((t) => `${t.projectCode}/${t.lotCode}`));
    const mineIds = new Set(mine.map((t) => t.id));
    const before = new Set(mine.flatMap((t) => linksOf(t as never).map((k) => k.id)));
    const after = new Set(tasks.filter((t) => linksOf(t as never).some((k) => mineIds.has(k.id))).map((t) => t.id));
    const inRange = (d: Date | null) => !!d && vnDay(d) >= from && vnDay(d) <= to;
    const out: { layer: string; date: string; title: string; link: string }[] = [];
    const plan = (t: (typeof tasks)[number]) => `/ke-hoach?project=${t.projectCode}&task=${t.id}`;
    for (const t of tasks) {
      if (!inRange(t.endsOn) || mineIds.has(t.id) || t.actualFinish) continue;
      if (t.milestone && projects.includes(t.projectCode)) out.push({ layer: 'milestones', date: day(t.endsOn)!, title: t.name, link: `/moc?project=${t.projectCode}` });
      else if (before.has(t.id) || after.has(t.id)) out.push({ layer: 'links', date: day(t.endsOn)!, title: `${before.has(t.id) ? 'Việc trước' : 'Việc sau'}: ${t.name}`, link: plan(t) });
      else if (t.track === 'LEGAL' && projects.includes(t.projectCode) && !t._count.children) out.push({ layer: 'deadlines', date: day(t.endsOn)!, title: `Pháp lý: ${t.name}`, link: plan(t) });
      else if (t.lotCode && lots.has(`${t.projectCode}/${t.lotCode}`) && !t._count.children) out.push({ layer: 'lot', date: day(t.endsOn)!, title: `${t.lotCode}: ${t.name}`, link: plan(t) });
    }
    if (projects.length) {
      const [meetings, inspections, bonds] = await Promise.all([
        this.prisma.meeting.findMany({ where: { projectCode: { in: projects }, heldOn: range }, select: { id: true, projectCode: true, title: true, heldOn: true, startsAt: true } }),
        this.prisma.inspection.findMany({ where: { projectCode: { in: projects }, status: 'REQUESTED', createdAt: { gte: new Date(from), lt: new Date(Date.parse(to) + 86_400_000) } }, select: { id: true, projectCode: true, lotCode: true, number: true, activity: true, location: true, createdAt: true } }),
        this.prisma.contractBond.findMany({ where: { expiresOn: range, contract: { projectCode: { in: projects } } }, select: { kind: true, number: true, expiresOn: true, contract: { select: { id: true, projectCode: true, number: true, contractor: true } } } }),
      ]);
      for (const m of meetings) out.push({ layer: 'meetings', date: day(m.heldOn)!, title: `${m.startsAt ? `${m.startsAt} ` : ''}${m.title}`, link: `/giao-ban?project=${m.projectCode}&meeting=${m.id}` });
      for (const i of inspections.filter((x) => lots.has(`${x.projectCode}/${x.lotCode}`))) out.push({ layer: 'inspections', date: vnDay(i.createdAt), title: `Nghiệm thu số ${i.number}: ${i.activity} · ${i.location}`, link: `/nghiem-thu?project=${i.projectCode}&inspection=${i.id}` });
      for (const b of bonds) out.push({ layer: 'deadlines', date: day(b.expiresOn)!, title: `Hết hạn bảo lãnh ${b.number || ''} · ${b.contract.contractor}`.replace('  ', ' '), link: `/so-hop-dong?project=${b.contract.projectCode}&tab=thi-cong&contract=${b.contract.id}` });
    }
    return out.sort((a, b) => a.date.localeCompare(b.date));
  }

  /** Đang làm or Vướng mắc (spec NV-08); a blocker goes to the head of PMO at once. */
  @Post(':id/state')
  @HttpCode(200)
  async state(@Param('id', ParseUUIDPipe) id: string, @Body(body(StateDto)) dto: StateDto, @Req() req: AuthedRequest) {
    const t = await this.ownTask(id, req);
    if (dto.state === 'STUCK' && !dto.note) throw new BadRequestException('Ghi rõ vướng mắc để cấp trên xử lý.');
    const today = vnDay(new Date());
    await this.prisma.scheduleTask.update({
      where: { id },
      data: { state: dto.state ?? null, stateNote: dto.note || null, stateAt: new Date(), ...(dto.state === 'DOING' && !t.actualStart && { actualStart: new Date(today) }) },
    });
    if (dto.state === 'STUCK') {
      await this.notifications.notify(await this.notifications.holdersOf('HOME-PMO-01'), { title: `Vướng mắc: ${t.code ?? ''} ${t.name}`.trim(), body: dto.note, link: `/nhiem-vu?project=${t.projectCode}` });
    }
    return { ok: true };
  }

  /**
   * Xin lùi hạn (NV-08): goes to the seat that gave the work, or to PMO-01 when a milestone waits on the line;
   * someone who sees every seat's work (PMO-01, BOD-01) moves it at once.
   */
  @Post(':id/extend')
  @HttpCode(200)
  async extend(@Param('id', ParseUUIDPipe) id: string, @Body(body(ExtendDto)) dto: ExtendDto, @Req() req: AuthedRequest) {
    const t = await this.ownTask(id, req);
    if (t.progress === 100 || t.actualFinish) throw new BadRequestException('Việc này đã hoàn thành.');
    const end = day(t.endsOn);
    if (!end) throw new BadRequestException('Việc này chưa có hạn trong kế hoạch.');
    if (dto.endsOn <= end) throw new BadRequestException('Hạn mới phải sau hạn hiện tại.');
    if (await this.prisma.approvalRequest.findFirst({ where: { ruleCode: { in: EXTEND_RULES }, status: 'PENDING', docRef: `task/${id}` }, select: { id: true } })) {
      throw new ConflictException('Việc này đang có đề nghị lùi hạn chờ duyệt.');
    }
    if (can(req.auth, 'pm.tasks.all')) {
      await this.moveEnd(id, dto.endsOn);
      return { applied: true };
    }
    const milestone = await this.prisma.scheduleTask.findFirst({ where: { projectCode: t.projectCode, milestone: true, links: { array_contains: [{ id }] } }, select: { id: true } });
    const preparer = t.ownerPosition && req.auth.positions.includes(t.ownerPosition) ? t.ownerPosition : req.auth.positions[0] ?? null;
    const vn = (d: string) => d.split('-').reverse().join('/');
    const r = await this.approvals.submit({
      ruleCode: milestone ? 'TASK_EXTEND_MILESTONE' : 'TASK_EXTEND', docRef: `task/${id}`,
      title: `${t.code ?? ''} ${t.name}: lùi hạn ${vn(end)} → ${vn(dto.endsOn)}`.trim(), amount: 0, link: `/nhiem-vu?project=${t.projectCode}`,
      projectCode: t.projectCode, createdById: req.auth.sub, preparerPosition: preparer, payload: { taskId: id, endsOn: dto.endsOn, reason: dto.reason, from: end },
    });
    return { applied: false, requestId: r.id };
  }

  /**
   * Hoàn thành (NV-07): needs its evidence, a file attached to the line; a note alone is not enough.
   * It is written as the week's 100% so the plan and reports move.
   */
  @Post(':id/done')
  @HttpCode(200)
  async done(@Param('id', ParseUUIDPipe) id: string, @Body(body(DoneDto)) dto: DoneDto, @Req() req: AuthedRequest) {
    const t = await this.ownTask(id, req);
    if (t.progress === 100 || t.actualFinish) throw new BadRequestException('Việc này đã hoàn thành.');
    const need = paperOf(t);
    if (closesItself(need)) throw new ConflictException(`Việc này tự hoàn thành khi có ${need.label.toLowerCase()} trong hồ sơ.`);
    // Spec 16.1: handing in the paper is what finishes the task; a note alone is not enough.
    const files = await this.prisma.storedFile.count({ where: { ownerType: 'task', ownerId: id, deletedAt: null } });
    if (!files) throw new BadRequestException(`Nộp ${need.label.toLowerCase()} trước khi báo hoàn thành.`);
    const on = dto.on ?? vnDay(new Date());
    await this.progress.record(id, { week: weekOf(on), percent: 100, actualFinish: on, note: dto.note }, req.auth.sub);
    // Closing a step loaded «Cần rà lại» is also its confirmation.
    await this.prisma.scheduleTask.update({ where: { id }, data: { state: null, stateNote: null, stateAt: new Date(), review: false } });
    return { ok: true };
  }

  /**
   * A milestone is reached by its record (spec 4.3), here the signed paper attached to it: minutes of
   * acceptance, handover, the sales permit. A lot's start is the exception, reached only by its start order.
   */
  @Post(':id/reach')
  @HttpCode(200)
  async reach(@Param('id', ParseUUIDPipe) id: string, @Body(body(DoneDto)) dto: DoneDto, @Req() req: AuthedRequest) {
    const t = await this.ownTask(id, req);
    if (!t.milestone) throw new BadRequestException('Chỉ mốc mới ghi nhận đạt ở đây.');
    if (t.actualFinish) throw new BadRequestException('Mốc này đã đạt.');
    if (t.lotCode && t.name.startsWith(KHOI_CONG)) throw new ConflictException('Mốc khởi công của gói đạt khi phát lệnh ở màn «Điều kiện khởi công».');
    const on = dto.on ?? vnDay(new Date());
    if (on > vnDay(new Date())) throw new BadRequestException('Ngày đạt mốc chưa tới.');
    const files = await this.prisma.storedFile.findMany({ where: { ownerType: 'task', ownerId: id, deletedAt: null, latest: true }, select: { name: true } });
    if (!files.length) throw new BadRequestException(`Đính kèm biên bản làm căn cứ${t.condition ? ` (${t.condition})` : ''} trước khi ghi nhận mốc đạt.`);
    const proof = [`Biên bản: ${files.map((f) => f.name).join(', ')}`, dto.note].filter(Boolean).join(' · ');
    await this.progress.record(id, { week: weekOf(on), percent: 100, actualFinish: on, note: proof }, req.auth.sub, proof);
    return { ok: true };
  }

  /**
   * A line not started gets longer by the working days added; a started one is told how many working days are
   * left from today, the way the weekly update does. The scheduler then moves every successor.
   */
  private async moveEnd(id: string, endsOn: string) {
    const t = await this.prisma.scheduleTask.findUniqueOrThrow({ where: { id } });
    const cal = await this.plans.calendar(t.projectCode);
    const today = vnDay(new Date());
    if (t.actualStart || t.progress > 0) {
      const from = cal.next(today);
      await this.prisma.scheduleTask.update({ where: { id }, data: { remaining: Math.max(1, cal.diff(from, cal.prev(endsOn)) + 1), remainingFrom: new Date(from) } });
    } else {
      await this.prisma.scheduleTask.update({ where: { id }, data: { duration: (t.duration ?? 0) + Math.max(1, cal.diff(cal.prev(day(t.endsOn)!), cal.prev(endsOn))) } });
    }
    await this.plans.recalc(t.projectCode);
  }

  private async ownTask(id: string, req: AuthedRequest) {
    const t = await this.prisma.scheduleTask.findUnique({ where: { id }, include: { _count: { select: { children: true } } } });
    if (!t || t._count.children) throw new NotFoundException('Không tìm thấy nhiệm vụ.');
    if (!can(req.auth, 'pm.tasks.all') && !inScope(await seatScopes(this.prisma, req.auth.sub, req.auth.positions), t.ownerPosition, t.projectCode, t.lotCode)) throw new ForbiddenException('Việc này không thuộc vị trí hoặc dự án được giao cho bạn.');
    return t;
  }
}

const closesItself = (p: Paper) => !!(p.steps || p.docTypes || p.startOrder || p.acceptance);

/** Where a paper that closes a line by itself is handed in. */
function placeOf(p: Paper, t: Pick<ScheduleTask, 'projectCode' | 'lotCode'>) {
  if (p.steps && t.lotCode) return `/ho-so-goi-thau/${t.lotCode}`;
  if (p.startOrder) return '/khoi-cong';
  if (p.acceptance) return '/nghiem-thu';
  if (p.docTypes?.some((d) => d.startsWith('SALE_'))) return '/gia-ban';
  return '/hop-nap';
}

/** «Tài liệu cần nộp»: for a line closed by a lot's steps, the next paper still missing and how many are in. */
function needOf(t: ScheduleTask, closed: Set<string>) {
  const p = paperOf(t);
  const auto = closesItself(p);
  if (p.steps && t.lotCode) {
    const missing = p.steps.filter((s) => !closed.has(`${t.projectCode}/${t.lotCode}/${s}`));
    const next = LIFE_STEPS.find((s) => s.code === missing[0]);
    return { label: next ? next.closedBy : p.label, auto, recurring: false, done: p.steps.length - missing.length, total: p.steps.length, href: placeOf(p, t) };
  }
  return { label: p.label, auto, recurring: !!p.recurring, done: null, total: null, href: auto ? placeOf(p, t) : null };
}

/** Milestones by plan date, each with its baseline date, today's forecast and the slip between them. */
function milestoneRows(leaves: ScheduleTask[], planned: Map<string, string | null>) {
  return leaves.filter((t) => t.milestone).sort((a, b) => +a.startsOn! - +b.startsOn!).map((t) => {
    const forecastOn = day(t.endsOn);
    const plannedOn = planned.get(t.id) ?? forecastOn;
    return { id: t.id, code: t.code, name: t.name, lotCode: t.lotCode, condition: t.condition, plannedOn, forecastOn, doneOn: day(t.actualFinish), slip: plannedOn && forecastOn ? Math.round((Date.parse(forecastOn) - Date.parse(plannedOn)) / 86_400_000) : 0 };
  });
}

/** DH-01: one project on one screen — lots over plan months, milestones, workload, data still missing. */
@Controller('schedule')
@UseGuards(AccessTokenGuard)
export class BoardController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** MD-04 / C-07: the 17 milestones with the record that reached each; nobody ticks one by hand. */
  @Get(':project/milestones')
  async milestones(@Param('project') code: string, @Req() req: AuthedRequest) {
    const [tasks, base] = await Promise.all([
      this.prisma.scheduleTask.findMany({ where: { projectCode: code, milestone: true, children: { none: {} } } }),
      this.prisma.planBaseline.findFirst({ where: { projectCode: code }, orderBy: { version: 'desc' }, select: { tasks: true } }),
    ]);
    const planned = new Map(((base?.tasks ?? []) as { id: string; endsOn: string | null }[]).map((t) => [t.id, t.endsOn]));
    // The proof passed with the 100% reading is kept as its note; that is the record shown.
    const proofs = await this.prisma.progressUpdate.findMany({ where: { taskId: { in: tasks.filter((t) => t.actualFinish).map((t) => t.id) }, percent: 100 }, select: { taskId: true, note: true } });
    const proof = new Map(proofs.map((p) => [p.taskId, p.note]));
    const seat = new Map(tasks.map((t) => [t.id, t.ownerPosition]));
    const all = can(req.auth, 'pm.tasks.all');
    return {
      today: vnDay(new Date()),
      milestones: milestoneRows(tasks, planned).map((m) => ({
        ...m,
        record: m.doneOn ? proof.get(m.id) ?? null : null,
        // Where the record is made, for the milestones whose record the app already keeps.
        href: m.lotCode && m.name.startsWith(KHOI_CONG) ? '/khoi-cong' : null,
        canReach: !m.doneOn && !(m.lotCode && m.name.startsWith(KHOI_CONG)) && (all || req.auth.positions.includes(seat.get(m.id) ?? '')),
      })),
    };
  }

  @Get(':project/board')
  async board(@Param('project') code: string) {
    const project = await this.prisma.project.findUnique({ where: { code }, select: { code: true, name: true, displayName: true, t1On: true, months: true, totalInvestment: true } });
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    const today = vnDay(new Date());
    const [lots, tasks, base, titles, signed] = await Promise.all([
      this.prisma.lot.findMany({ where: { projectCode: code }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.scheduleTask.findMany({ where: { projectCode: code }, include: { _count: { select: { children: true } } } }),
      this.prisma.planBaseline.findFirst({ where: { projectCode: code }, orderBy: { version: 'desc' }, select: { tasks: true } }),
      this.prisma.position.findMany({ select: { code: true, title: true } }),
      this.prisma.contract.findMany({ where: { projectCode: code, kind: 'CONSTRUCTION', status: 'ACTIVE' }, select: { lotCode: true, contractor: true } }),
    ]);
    const contracted = new Map(signed.map((c) => [c.lotCode, c.contractor]));
    const planned = new Map(((base?.tasks ?? []) as { id: string; endsOn: string | null }[]).map((t) => [t.id, t.endsOn]));
    const leaves = tasks.filter((t) => !t._count.children);
    const finished = (t: ScheduleTask) => t.progress === 100 || !!t.actualFinish;
    // Same rule as the Khối's project list: a lot starting soon whose start gate is not ready holds its «Khởi công» milestone.
    const gate = await readiness(this.prisma, code);
    const horizon = new Date(Date.parse(today) + GATE_HORIZON_DAYS * 86_400_000).toISOString().slice(0, 10);
    const held = new Set(gate.lots.filter((l) => !l.order && !l.ready && l.startOn && l.startOn <= horizon).map((l) => l.code));
    const milestones = milestoneRows(leaves, planned).map((m) => ({ ...m, blocked: !m.doneOn && !!m.lotCode && held.has(m.lotCode) && m.name.startsWith('Khởi công') }));
    const work = leaves.filter((t) => !t.milestone);
    const open = work.filter((t) => !finished(t) && ((t.startsOn && day(t.startsOn)! <= today) || t.early));
    const seatTitle = new Map(titles.map((p) => [p.code, p.title]));
    const load = new Map<string, number>();
    for (const t of open) if (t.ownerPosition) load.set(t.ownerPosition, (load.get(t.ownerPosition) ?? 0) + 1);
    const missing = [
      ...(lots.some((l) => !contracted.has(l.code)) ? [{ table: 'Hợp đồng gói thầu', owner: 'HOME-PMO-04', href: '/so-hop-dong', gap: `${lots.filter((l) => !contracted.has(l.code)).length}/${lots.length} gói chưa có hợp đồng thi công` }] : []),
      ...(lots.some((l) => l.budget === null) ? [{ table: 'Ngân sách theo gói', owner: 'HOME-PMO-04', href: '/goi-thau', gap: `${lots.filter((l) => l.budget === null).length}/${lots.length} gói chưa chia tổng mức đầu tư` }] : []),
      ...(project.t1On ? [] : [{ table: 'Thông tin dự án', owner: 'HOME-PMO-01', href: `/du-an?edit=${code}`, gap: 'Chưa có ngày T1' }]),
    ].map((m) => ({ ...m, ownerTitle: seatTitle.get(m.owner) ?? m.owner }));
    const t1 = day(project.t1On);
    // Six calendar months back, oldest first: what was due against what was actually finished, read from the same rows.
    const months = Array.from({ length: 6 }, (_, i) => { const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + i - 5); return d.toISOString().slice(0, 7); });
    const inMonth = (d: Date | null, m: string) => !!d && day(d)!.startsWith(m);
    return {
      project: { code: project.code, name: projectName(project), t1On: t1, months: project.months, totalInvestment: project.totalInvestment?.toString() ?? null, monthNow: t1 ? monthOf(t1, today) : null },
      today,
      lots: lots.map((l) => ({ code: l.code, name: l.name, scope: l.scope, startMonth: l.startMonth, endMonth: l.endMonth, marks: l.marks, contractor: contracted.get(l.code) ?? null, budget: l.budget?.toString() ?? null })),
      milestones,
      counts: {
        tasks: work.length, done: work.filter(finished).length, overdue: work.filter((t) => !finished(t) && t.endsOn && day(t.endsOn)! < today).length,
        early: work.filter((t) => t.early).length, earlyOpen: work.filter((t) => t.early && !finished(t)).length,
        milestonesDone: milestones.filter((m) => m.doneOn).length, milestonesLate: milestones.filter((m) => !m.doneOn && m.slip > 30).length,
      },
      trend: months.map((m) => ({ month: m, due: work.filter((t) => inMonth(t.endsOn, m)).length, done: work.filter((t) => inMonth(t.actualFinish, m)).length })),
      soon: milestones.filter((m) => !m.doneOn).slice(0, 6),
      workload: [...load].map(([seat, n]) => ({ seat, title: seatTitle.get(seat) ?? seat, open: n })).sort((a, b) => b.open - a.open),
      missing,
    };
  }
}
