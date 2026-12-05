import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { body, trim, lines } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError, listParam, paged, pageArgs, type ListQuery, textWhere } from '../common/list';
import { Prisma, type ScheduleTrack, type WeeklyReport } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { inScope, seatScopes, vnDay } from '../positions/positions';
import { PROJECT_LABEL } from '../catalog/codes';
import { MilestonesService } from '../milestones/milestones.service';
import { isoWeek } from '../milestones/rules';
import { reportCode, weekClock, weekSections, type WeekSections } from '../milestones/weekly';
import { reportWorkbook } from './weekly-xlsx';
import { PrismaService } from '../prisma.service';
import { paperOf } from './papers';
import { addDays, LATE_POINTS, measured, plannedPercent, weekOf, weightOf, type PlanTask } from './plan';
import { ProgressService, type Reading } from './progress.service';
import { outline, ScheduleService } from './schedule.service';
import { TRACKS } from './template';

const REPORT_STATUSES = ['DRAFT', 'SUBMITTED', 'APPROVED', 'RETURNED'] as const;
// Phụ lục F, BC-W-02: PMO-05/06 send it, PMO-01 approves, BOD-01 receives it.
const APPROVER = 'HOME-PMO-01';
const RECEIVER = 'HOME-BOD-01';

class ReadingDto implements Reading {
  @IsDateString({ strict: true }) week!: string;
  @IsInt() @Min(0) @Max(100) percent!: number;
  /** Working days still needed, as judged on site; moves the finish (MS Project «remaining duration»). */
  @IsOptional() @IsInt() @Min(1) @Max(9999) remaining?: number | null;
  /** The same judgement as a date (P6 «expected finish»); site staff think in dates, not day counts. Wins over remaining. */
  @IsOptional() @IsDateString({ strict: true }) expectedFinish?: string | null;
  @IsOptional() @IsDateString({ strict: true }) actualStart?: string | null;
  @IsOptional() @IsDateString({ strict: true }) actualFinish?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
}

class Issues {
  @Transform(lines) @IsString() @Length(0, 4000) issues!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) proposals?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) decisions?: string;
}

class Decision {
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
}

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
type Snapshot = Awaited<ReturnType<typeof weekFigures>> & { qlda?: WeekSections };
const monday = (v?: string) => weekOf(v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : vnDay(new Date()));

/** PM-06: site engineers enter % done per line each week; BC-W-02 is written from those figures. */
@Controller()
export class ProgressController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(ScheduleService) private readonly plans: ScheduleService,
    @Inject(ProgressService) private readonly progress: ProgressService,
    @Inject(MilestonesService) private readonly ms: MilestonesService,
  ) {}

  /**
   * The lines to update in a week, Procore/Asta style: bottom lines running this week, started and
   * not finished, or starting within the next two weeks (look-ahead). A line already at 100% before
   * the week has nothing left to report. `mine` marks the lines of the seats the user holds.
   */
  @Get('progress/:project')
  @UseGuards(AccessTokenGuard)
  async week(@Param('project') project: string, @Query('week') w: string | undefined, @Query('track') track: string | undefined, @Req() req: AuthedRequest) {
    const week = monday(w);
    const end = addDays(week, 6);
    const ahead = addDays(end, 14);
    const tracks = listParam(track, TRACKS);
    const all = await this.prisma.scheduleTask.findMany({
      where: { projectCode: project },
      include: { updates: { where: { weekOf: { lte: new Date(week) } }, orderBy: { weekOf: 'desc' }, take: 2 } },
    });
    const parents = new Set(all.map((t) => t.parentId).filter(Boolean));
    const byId = new Map(all.map((t) => [t.id, t]));
    const order = outline(all);
    const seats = new Map((await this.prisma.position.findMany({ select: { code: true, title: true } })).map((s) => [s.code, s.title]));
    const report = await this.prisma.weeklyReport.findUnique({ where: { projectCode_weekOf: { projectCode: project, weekOf: new Date(week) } }, select: { status: true } });
    const base = await this.plans.baseline(project);
    const scopes = await seatScopes(this.prisma, req.auth.sub, req.auth.positions ?? []);
    const lines = order
      // Milestones are reached by their record (C-07) and listed on «Mốc dự án», not typed here.
      .filter((t) => !parents.has(t.id) && !t.milestone && t.startsOn && t.endsOn && day(t.startsOn)! <= ahead && (!tracks || tracks.includes(t.track)))
      .map((o) => {
        const t = byId.get(o.id)!;
        const plan = { id: t.id, startsOn: day(t.startsOn), endsOn: day(t.endsOn), weight: null, milestone: t.milestone };
        const mine = t.updates.find((u) => day(u.weekOf) === week) ?? null;
        const before = t.updates.find((u) => day(u.weekOf)! < week) ?? null;
        return {
          id: t.id, wbs: o.wbs, name: t.name, track: t.track, parentName: t.parentId ? byId.get(t.parentId)?.name ?? null : null,
          ownerPosition: t.ownerPosition, ownerTitle: t.ownerPosition ? seats.get(t.ownerPosition) ?? null : null, mine: inScope(scopes, t.ownerPosition, t.projectCode, t.lotCode),
          startsOn: plan.startsOn!, endsOn: plan.endsOn!, duration: t.duration, milestone: t.milestone,
          actualStart: day(t.actualStart), actualFinish: day(t.actualFinish),
          upcoming: plan.startsOn! > end && !t.actualStart,
          target: plannedPercent(measured(base, plan), end), previous: before?.percent ?? 0,
          update: mine && { id: mine.id, percent: mine.percent, remaining: mine.remaining, note: mine.note },
        };
      })
      .filter((l) => l.previous < 100 || l.update);
    const shots = await this.prisma.storedFile.findMany({
      where: { ownerType: 'progress', latest: true, deletedAt: null, ownerId: { in: lines.flatMap((l) => (l.update ? [l.update.id] : [])) } },
      select: { id: true, name: true, ownerId: true }, orderBy: { createdAt: 'asc' },
    });
    for (const l of lines) Object.assign(l, { photos: shots.filter((f) => f.ownerId === l.update?.id).map(({ id, name }) => ({ id, name })) });
    return { week, end, locked: !!report && report.status !== 'DRAFT' && report.status !== 'RETURNED', lines };
  }

  /**
   * One line's figure for one week. As in MS Project, the first figure above 0 sets the actual start,
   * 100% sets the actual finish, and the days left move the finish; the plan is then rescheduled so
   * the lines that wait on it move too. A past week never overrides a later one's actuals.
   */
  @Put('progress/tasks/:id')
  @Need('pm.progress.update')
  record(@Param('id', ParseUUIDPipe) id: string, @Body(body(ReadingDto)) dto: ReadingDto, @Req() req: AuthedRequest) {
    return this.progress.record(id, dto, req.auth.sub);
  }

  @Get('weekly-reports')
  @UseGuards(AccessTokenGuard)
  async reports(@Query() q: ListQuery) {
    const statuses = listParam(q.status, REPORT_STATUSES);
    const scope = { ...(q.project && { projectCode: { in: q.project.split(',') } }) };
    const where = { ...scope, ...(statuses && { status: { in: statuses } }), ...(q.timing === 'late' ? { onTime: false } : q.timing === 'on-time' ? { onTime: true } : {}), ...textWhere(q.q, ['code', 'projectCode', 'project.name', 'project.displayName', 'issues', 'decisionNote']) };
    const thisWeek = monday();
    const [page, all, clock] = await Promise.all([
      paged(this.prisma.weeklyReport.findMany({ where, omit: { snapshot: true, versions: true }, include: { project: { select: PROJECT_LABEL } }, ...pageArgs(q, ['weekOf', 'cutoffAt?', 'decidedAt?'], 'weekOf:desc') }), this.prisma.weeklyReport.count({ where })),
      this.prisma.weeklyReport.findMany({ where: scope, select: { projectCode: true, weekOf: true, status: true, onTime: true } }),
      weekClock(this.ms, thisWeek),
    ]);
    // «Kỳ chưa có báo cáo»: past weeks since a project's first report that have none, counted only when one project is chosen.
    const one = q.project && !q.project.includes(',') ? q.project : null;
    const weeks = new Set(all.map((r) => day(r.weekOf)));
    let gaps: number | null = null;
    if (one && weeks.size) { gaps = 0; for (let w = [...weeks].sort()[0]!; w < thisWeek; w = addDays(w, 7)) if (!weeks.has(w)) gaps++; }
    const current = one ? all.find((r) => day(r.weekOf) === thisWeek) : null;
    return {
      ...page,
      kpi: { period: isoWeek(thisWeek), cutoffAt: clock.cutoff, deadline: clock.deadline, current: one ? current?.status ?? 'NONE' : null, onTime: all.filter((r) => r.onTime === true).length, late: all.filter((r) => r.onTime === false).length, gaps },
    };
  }

  /** The report for one project and week: frozen once approved, otherwise read from today's figures. */
  @Get('weekly-reports/:project/:week')
  @UseGuards(AccessTokenGuard)
  async report(@Param('project') project: string, @Param('week') w: string) {
    const week = monday(w);
    const info = await this.prisma.project.findUnique({ where: { code: project }, select: { ...PROJECT_LABEL, shortName: true } });
    if (!info) throw new NotFoundException('Không tìm thấy dự án.');
    const saved = await this.prisma.weeklyReport.findUnique({ where: { projectCode_weekOf: { projectCode: project, weekOf: new Date(week) } } });
    const people = await this.names([saved?.submittedById, saved?.decidedById]);
    const clock = await weekClock(this.ms, week);
    const head = saved && {
      id: saved.id, status: saved.status, issues: saved.issues, proposals: saved.proposals, decisions: saved.decisions, decisionNote: saved.decisionNote, submittedAt: saved.submittedAt, decidedAt: saved.decidedAt,
      submittedBy: saved.submittedById ? people.get(saved.submittedById) ?? null : null, decidedBy: saved.decidedById ? people.get(saved.decidedById) ?? null : null, submittedById: saved.submittedById,
      code: saved.code, version: saved.version, cutoffAt: saved.cutoffAt, onTime: saved.onTime,
      versions: (saved.versions as { version: number; publishedAt: string; decidedById: string | null }[]).map(({ version, publishedAt }) => ({ version, publishedAt })),
    };
    const snap = saved?.snapshot ? (saved.snapshot as unknown as Snapshot) : null;
    const body = snap ?? { ...(await weekFigures(this.prisma, this.plans, project, week)), qlda: await weekSections(this.prisma, this.ms, project, week) };
    return {
      week, end: addDays(week, 6), project: info, deadline: clock.deadline, frozen: !!snap,
      report: head ?? { status: 'DRAFT', issues: '', proposals: '', decisions: '', code: reportCode({ code: project, shortName: info.shortName ?? null }, week), version: 1, cutoffAt: null, onTime: null, versions: [] },
      ...body, qlda: body.qlda ?? (await weekSections(this.prisma, this.ms, project, week)),
    };
  }

  /** «Làm mới số liệu»: retake the figures at the cut-off while the report can still be edited. */
  @Post('weekly-reports/:project/:week/refresh')
  @HttpCode(200)
  @Need('pm.progress.update')
  async refresh(@Param('project') project: string, @Param('week') w: string) {
    const week = monday(w);
    await this.progress.assertOpen(project, week);
    const data = { snapshot: (await this.snapshot(project, week)) as unknown as Prisma.InputJsonValue, cutoffAt: new Date() };
    await this.prisma.weeklyReport.upsert({ where: { projectCode_weekOf: { projectCode: project, weekOf: new Date(week) } }, create: { ...(await this.fresh(project, week)), ...data }, update: data });
    return { ok: true };
  }

  /** «Điều chỉnh»: a published report opens again as the next version; the published one stays in the history. */
  @Post('weekly-reports/:project/:week/revise')
  @HttpCode(200)
  @Need('pm.progress.update')
  async revise(@Param('project') project: string, @Param('week') w: string) {
    const week = monday(w);
    const r = await this.prisma.weeklyReport.findUnique({ where: { projectCode_weekOf: { projectCode: project, weekOf: new Date(week) } } });
    if (r?.status !== 'APPROVED') throw new ConflictException('Chỉ điều chỉnh được báo cáo đã phát hành.');
    const versions = [...(r.versions as Prisma.JsonArray), { version: r.version, publishedAt: r.decidedAt?.toISOString() ?? null, decidedById: r.decidedById, onTime: r.onTime, snapshot: r.snapshot }];
    await this.prisma.weeklyReport.update({ where: { id: r.id }, data: { status: 'DRAFT', version: r.version + 1, versions: versions as Prisma.InputJsonValue, submittedAt: null, decidedAt: null, decidedById: null, decisionNote: null, onTime: null } });
    return { status: 'DRAFT', version: r.version + 1 };
  }

  /** The report as a workbook: the 11 sections on their own sheets, for «Tải XLSX». */
  @Get('weekly-reports/:project/:week/xlsx')
  @UseGuards(AccessTokenGuard)
  async xlsx(@Param('project') project: string, @Param('week') w: string, @Res() res: Response) {
    const r = await this.report(project, w);
    const buffer = await reportWorkbook(r);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(r.report.code ?? 'Bao-cao-tuan')}.xlsx`);
    res.send(buffer);
  }

  private async snapshot(project: string, week: string): Promise<Snapshot> {
    return { ...(await weekFigures(this.prisma, this.plans, project, week)), qlda: await weekSections(this.prisma, this.ms, project, week) };
  }

  private async fresh(project: string, week: string) {
    const p = await this.prisma.project.findUnique({ where: { code: project }, select: { code: true, shortName: true } });
    if (!p) throw new NotFoundException('Không tìm thấy dự án.');
    return { projectCode: project, weekOf: new Date(week), code: reportCode(p, week) };
  }

  @Put('weekly-reports/:project/:week')
  @Need('pm.progress.update')
  async saveIssues(@Param('project') project: string, @Param('week') w: string, @Body(body(Issues)) dto: Issues) {
    const week = monday(w);
    await this.progress.assertOpen(project, week);
    const text = { issues: dto.issues, ...(dto.proposals !== undefined && { proposals: dto.proposals }), ...(dto.decisions !== undefined && { decisions: dto.decisions }) };
    return this.prisma.weeklyReport.upsert({
      where: { projectCode_weekOf: { projectCode: project, weekOf: new Date(week) } },
      create: { ...(await this.fresh(project, week)), ...text },
      update: text,
      select: { id: true, status: true, issues: true, proposals: true, decisions: true },
    }).catch((e) => friendlyWriteError(e, { inUse: 'Không tìm thấy dự án.' }));
  }

  @Post('weekly-reports/:project/:week/submit')
  @HttpCode(200)
  @Need('pm.progress.update')
  async submit(@Param('project') project: string, @Param('week') w: string, @Req() req: AuthedRequest) {
    const week = monday(w);
    await this.progress.assertOpen(project, week);
    // The figures freeze when the report is sent (BR-135): the approver reads what the sender saw.
    const frozen = { snapshot: (await this.snapshot(project, week)) as unknown as Prisma.InputJsonValue, cutoffAt: new Date() };
    const r = await this.prisma.weeklyReport.upsert({
      where: { projectCode_weekOf: { projectCode: project, weekOf: new Date(week) } },
      create: { ...(await this.fresh(project, week)), status: 'SUBMITTED', submittedById: req.auth.sub, submittedAt: new Date(), ...frozen },
      update: { status: 'SUBMITTED', submittedById: req.auth.sub, submittedAt: new Date(), decisionNote: null, ...frozen },
    });
    await this.notifications.notify(await this.notifications.holdersOf(APPROVER), { title: `Báo cáo tiến độ tuần ${vnDate(week)} chờ duyệt`, body: `Dự án ${project}, do ${req.auth.name} gửi.`, link: reportLink(project, week) });
    return { status: r.status };
  }

  /** Sent too early: the sender takes it back to edit while nobody has decided on it. */
  @Post('weekly-reports/:project/:week/recall')
  @HttpCode(200)
  @Need('pm.progress.update')
  async recall(@Param('project') project: string, @Param('week') w: string, @Req() req: AuthedRequest) {
    const week = monday(w);
    const r = await this.prisma.weeklyReport.findUnique({ where: { projectCode_weekOf: { projectCode: project, weekOf: new Date(week) } } });
    if (!r || r.status !== 'SUBMITTED') throw new ConflictException('Báo cáo không ở trạng thái chờ duyệt.');
    if (r.submittedById !== req.auth.sub) throw new ForbiddenException('Chỉ người gửi rút lại được báo cáo.');
    await this.prisma.weeklyReport.update({ where: { id: r.id }, data: { status: 'DRAFT', submittedAt: null, snapshot: Prisma.DbNull } });
    await this.notifications.notify(await this.notifications.holdersOf(APPROVER), { title: `Đã rút lại báo cáo tuần ${vnDate(week)}, không cần duyệt nữa`, body: `Dự án ${project}`, link: reportLink(project, week) });
    return { status: 'DRAFT' };
  }

  @Post('weekly-reports/:project/:week/approve')
  @HttpCode(200)
  @Need('pm.report.approve')
  async approve(@Param('project') project: string, @Param('week') w: string, @Body(body(Decision)) dto: Decision, @Req() req: AuthedRequest) {
    const week = monday(w);
    const r = await this.submitted(project, week, req);
    const snapshot = (r.snapshot as unknown as Snapshot | null) ?? (await this.snapshot(project, week));
    const now = new Date();
    await this.prisma.weeklyReport.update({
      where: { id: r.id },
      data: { status: 'APPROVED', decidedById: req.auth.sub, decidedAt: now, decisionNote: dto.note || null, snapshot: snapshot as unknown as Prisma.InputJsonValue, onTime: now <= (await weekClock(this.ms, week)).deadline },
    });
    const to = [...(await this.notifications.holdersOf(RECEIVER)), ...(r.submittedById ? [r.submittedById] : [])];
    await this.notifications.notify(to, { title: `Báo cáo tiến độ tuần ${vnDate(week)} đã duyệt`, body: `Dự án ${project}: kế hoạch ${snapshot.planned}%, thực tế ${snapshot.actual}%.`, link: reportLink(project, week) });
    return { status: 'APPROVED' };
  }

  @Post('weekly-reports/:project/:week/return')
  @HttpCode(200)
  @Need('pm.report.approve')
  async giveBack(@Param('project') project: string, @Param('week') w: string, @Body(body(Decision)) dto: Decision, @Req() req: AuthedRequest) {
    if (!dto.note) throw new BadRequestException('Hãy ghi lý do trả lại.');
    const week = monday(w);
    const r = await this.submitted(project, week, req);
    await this.prisma.weeklyReport.update({ where: { id: r.id }, data: { status: 'RETURNED', decidedById: req.auth.sub, decidedAt: new Date(), decisionNote: dto.note } });
    if (r.submittedById) await this.notifications.notify([r.submittedById], { title: `Báo cáo tuần ${vnDate(week)} bị trả lại`, body: dto.note, link: reportLink(project, week) });
    return { status: 'RETURNED' };
  }

  private async submitted(project: string, week: string, req: AuthedRequest): Promise<WeeklyReport> {
    const r = await this.prisma.weeklyReport.findUnique({ where: { projectCode_weekOf: { projectCode: project, weekOf: new Date(week) } } });
    if (!r || r.status !== 'SUBMITTED') throw new ConflictException('Báo cáo chưa được gửi duyệt.');
    if (r.submittedById === req.auth.sub) throw new ForbiddenException('Người gửi báo cáo không tự duyệt báo cáo của mình.');
    return r;
  }

  private async names(ids: (string | null | undefined)[]) {
    const list = ids.filter((i): i is string => !!i);
    return new Map((await this.prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
  }
}

/**
 * BC-W-02's content: plan against actual per line for the week. The actual is what the papers and signed
 * acceptance made of the line (nobody types it); a past week keeps the reading recorded for it. `draft` is the
 * issues section written from the late lines and the papers due, for the engineer to edit before sending.
 */
export async function weekFigures(prisma: PrismaService, plans: ScheduleService, project: string, week: string) {
  const end = addDays(week, 6);
  const today = vnDay(new Date());
  const tasks = await prisma.scheduleTask.findMany({
    where: { projectCode: project, startsOn: { lte: new Date(end) }, endsOn: { not: null }, children: { none: {} } },
    include: { updates: { where: { weekOf: { lte: new Date(week) } }, orderBy: { weekOf: 'desc' }, take: 1 } },
    orderBy: { sortOrder: 'asc' },
  });
  const works = new Map((await prisma.work.findMany({ where: { projectCode: project }, select: { code: true, name: true } })).map((w) => [w.code, w.name]));
  const base = await plans.baseline(project);
  const current = end >= today;
  const rows = tasks.map((t) => {
    const plan: PlanTask = { id: t.id, startsOn: day(t.startsOn), endsOn: day(t.endsOn), weight: t.weight === null ? null : Number(t.weight), milestone: t.milestone };
    const u = t.updates[0];
    const finished = day(t.actualFinish);
    const actual = finished && finished <= end ? 100 : current ? t.progress : u?.percent ?? 0;
    const target = plannedPercent(measured(base, plan), end);
    const paper = paperOf(t);
    return {
      id: t.id, name: t.name, code: t.code, lotCode: t.lotCode, track: t.track, workCode: t.workCode, workName: t.workCode ? works.get(t.workCode) ?? null : null, target, actual, gap: actual - target,
      note: (u && day(u.weekOf) === week ? u.note : null) ?? (actual < 100 && target > 0 ? `Chờ: ${paper.label}` : null),
      due: target >= 100 && actual < 100, endsOn: day(t.endsOn)!, paper: paper.label, done: !!finished && finished < week, weight: weightOf(plan),
    };
  }).filter((r) => !r.done && (r.target > 0 || r.actual > 0));
  const total = rows.reduce((s, r) => s + r.weight, 0);
  const avg = (pick: (r: (typeof rows)[number]) => number) => (total ? Math.round((rows.reduce((s, r) => s + r.weight * pick(r), 0) / total) * 10) / 10 : 0);
  const photos = await prisma.storedFile.count({ where: { ownerType: 'progress', deletedAt: null, ownerId: { in: (await prisma.progressUpdate.findMany({ where: { weekOf: new Date(week), task: { projectCode: project } }, select: { id: true } })).map((u) => u.id) } } });
  const late = rows.filter((r) => r.gap < -LATE_POINTS);
  const due = rows.filter((r) => r.due);
  const label = (r: (typeof rows)[number]) => `${r.lotCode ? `${r.lotCode} – ` : ''}${r.name}`;
  const draft = [
    ...(late.length ? ['Việc chậm so với kế hoạch:', ...late.sort((x, y) => x.gap - y.gap).slice(0, 10).map((r) => `- ${label(r)}: đạt ${r.actual}%, kế hoạch ${r.target}%. Chờ ${r.paper.toLowerCase()}.`)] : []),
    ...(due.length ? [...(late.length ? [''] : []), 'Tài liệu đến hạn chưa nộp:', ...due.sort((x, y) => x.endsOn.localeCompare(y.endsOn)).slice(0, 10).map((r) => `- ${r.paper} (${label(r)}, hạn ${vnDate(r.endsOn)}).`)] : []),
  ].join('\n');
  return {
    planned: avg((r) => r.target),
    actual: avg((r) => r.actual),
    lines: rows.map(({ weight: _w, done: _d, due: _due, endsOn: _e, paper: _p, code: _c, lotCode: _l, ...r }) => r),
    late: late.length,
    missing: due.length,
    photos,
    draft,
  };
}

const vnDate = (d: string) => d.split('-').reverse().join('/');
const reportLink = (project: string, week: string) => `/bao-cao-tuan/${project}/${week}`;

