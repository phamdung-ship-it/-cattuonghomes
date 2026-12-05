import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { body, fold, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateNested } from 'class-validator';
import type { Response } from 'express';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { PROJECT_LABEL } from '../catalog/codes';
import { friendlyWriteError, listParam, MAX_PAGE_SIZE, type ListQuery } from '../common/list';
import type { Prisma, ScheduleTask, ScheduleTrack } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { forecast, LINK_TYPES, measured, monthSlice, PlanLoopError, plannedPercent, sCurve, stateOf, topoOrder, type Link, type LinkType, type PlanTask, type TaskState } from './plan';
import { fromMspdi, fromWorkbook, toMspdi, toWorkbook, type ImportLine } from './plan-io';
import { day, linksOf, outline, ScheduleService } from './schedule.service';
import { plantPlan } from './plant';
import { TRACKS } from './template';

const STATES: TaskState[] = ['undated', 'notStarted', 'onTrack', 'late', 'done'];
const MAX_IMPORT_BYTES = 10 * 1024 * 1024;

class LinkDto {
  @IsUUID() id!: string;
  @IsIn(LINK_TYPES) type!: LinkType;
  @IsInt() @Min(-999) @Max(999) lag!: number;
}

class TaskFields {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 300) name?: string;
  @IsOptional() @IsString() @Length(0, 30) ownerPosition?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(9999) duration?: number | null;
  @IsOptional() @IsDateString({ strict: true }) constraintOn?: string | null;
  @IsOptional() @IsBoolean() milestone?: boolean;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) weight?: number | null;
  @IsOptional() @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => LinkDto) links?: LinkDto[];
  /** Dragging a Gantt bar's end: the new finish, turned into working days here because only the API knows the holidays. */
  @IsOptional() @IsDateString({ strict: true }) finishOn?: string;
}

// Not extending TaskFields: class-validator would carry its @IsOptional over to the required name.
class CreateTask {
  @IsIn(TRACKS) track!: ScheduleTrack;
  @Transform(trim) @IsString() @Length(1, 300) name!: string;
  @IsOptional() @IsString() @Length(0, 30) ownerPosition?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(9999) duration?: number | null;
  @IsOptional() @IsDateString({ strict: true }) constraintOn?: string | null;
  @IsOptional() @IsBoolean() milestone?: boolean;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) weight?: number | null;
  @IsOptional() @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => LinkDto) links?: LinkDto[];
  @IsOptional() @IsUUID() parentId?: string | null;
  @IsOptional() @IsString() workCode?: string | null;
  @IsOptional() @IsString() packageCode?: string | null;
  @IsOptional() @IsString() itemCode?: string | null;
}

class AddItems {
  @IsUUID() parentId!: string;
  @IsArray() @ArrayUnique() @ArrayMaxSize(100) @IsString({ each: true }) itemCodes!: string[];
}

class LayOut {
  @IsDateString({ strict: true }) startsOn!: string;
}

class NewBaseline {
  @Transform(trim) @IsString() @Length(1, 500) reason!: string;
}

const MONTH = /^\d{4}-\d{2}$/;
const date = (v: string | null | undefined) => (v === undefined ? undefined : v ? new Date(v.slice(0, 10)) : null);

/** PM-05, «Kế hoạch tổng thể dự án»: one working plan per project, scheduled the MS Project way, its baselines, and what is computed from them. */
@Controller('schedule')
export class ScheduleController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ScheduleService) private readonly plans: ScheduleService,
  ) {}

  /** Projects still to be built, for the picker at the top of every plan screen. */
  @Get('projects')
  @UseGuards(AccessTokenGuard)
  projects(@Query('all') all?: string) {
    return this.prisma.project.findMany({
      // «all»: every project, for letters and records about any of them; 06 and 07 are under way yet flagged inactive on prod.
      where: all ? {} : { active: true, stage: { not: 'COMPLETED' } },
      select: { ...PROJECT_LABEL, workWeek: true, t1On: true, months: true, _count: { select: { tasks: true } } },
      orderBy: [{ stage: 'asc' }, { code: 'asc' }],
    }).then((rows) => rows.map(({ _count, ...p }) => ({ ...p, tasks: _count.tasks })));
  }

  /**
   * The meeting of 10/11: «các bộ phận biết các tháng phải làm gì». Every running project's lines in
   * one month, for one or more departments; with none asked, the departments of the seats the user
   * holds. shortcut: computes each project's plan in turn, fine for the dozen projects a Khối runs.
   */
  @Get('month')
  @UseGuards(AccessTokenGuard)
  async monthAll(@Query('month') month: string | undefined, @Query('department') department: string | undefined, @Req() req: AuthedRequest) {
    const m = month && MONTH.test(month) ? month : vnDay(new Date()).slice(0, 7);
    const [projects, seats, units] = await Promise.all([
      this.prisma.project.findMany({ where: { active: true, stage: { not: 'COMPLETED' }, tasks: { some: {} } }, select: PROJECT_LABEL, orderBy: [{ stage: 'asc' }, { code: 'asc' }] }),
      this.prisma.position.findMany({ select: { code: true, title: true, department: true } }),
      this.prisma.department.findMany({ select: { code: true, name: true }, orderBy: { sortOrder: 'asc' } }),
    ]);
    const seat = new Map(seats.map((s) => [s.code, s]));
    const mine = [...new Set((req.auth.positions ?? []).map((c) => seat.get(c)?.department).filter((d): d is string => !!d))];
    const lines = [];
    for (const p of projects) {
      const [rows, base] = await Promise.all([this.rows(p.code), this.plans.baseline(p.code)]);
      for (const { task, target, startsBefore } of monthSlice(rows.filter((r) => !r.summary), m, (r) => measured(base, r))) {
        const s = task.ownerPosition ? seat.get(task.ownerPosition) : undefined;
        lines.push({
          id: task.id, project: p, wbs: task.wbs, name: task.name, track: task.track, workName: task.workName, startsOn: task.startsOn, endsOn: task.endsOn,
          ownerTitle: s?.title ?? null, department: s?.department ?? null, target, progress: task.progress, startsBefore, milestone: task.milestone, state: task.state,
          critical: !!task.timing?.critical,
        });
      }
    }
    const wanted = department?.split(',').filter(Boolean);
    const counts = new Map<string | null, number>();
    for (const l of lines) counts.set(l.department, (counts.get(l.department) ?? 0) + 1);
    return {
      month: m,
      mine,
      departments: [...units.map((u) => ({ code: u.code, name: u.name, count: counts.get(u.code) ?? 0 })), ...(counts.get(null) ? [{ code: '', name: 'Chưa giao vị trí', count: counts.get(null)! }] : [])],
      lines: wanted ? lines.filter((l) => wanted.includes(l.department ?? '')) : lines,
    };
  }

  /**
   * The plan as a paged list. The schedule needs every line at once, so the page is cut after
   * computing; shortcut: whole plan in memory, fine for a few thousand lines, page in SQL beyond that.
   */
  @Get(':project/tasks')
  @UseGuards(AccessTokenGuard)
  async list(@Param('project') project: string, @Query() q: ListQuery) {
    const rows = await this.rows(project);
    const tracks = listParam(q.track, TRACKS);
    const states = listParam(q.state, STATES);
    const text = q.q?.trim() ? fold(q.q) : '';
    const today = vnDay(new Date());
    // `due` mirrors the overview's counts so a figure clicked there lists the same lines.
    const open = (r: (typeof rows)[number]) => !r.summary && !r.milestone && r.progress !== 100 && !r.actualFinish;
    const due = (r: (typeof rows)[number]) => q.due === 'overdue' ? open(r) && !!r.endsOn && r.endsOn < today
      : q.due === 'open' ? open(r) && ((!!r.startsOn && r.startsOn <= today) || r.early) : true;
    const hit = rows.filter((r) => (!tracks || tracks.includes(r.track)) && (!states || states.includes(r.state)) && (!text || fold(`${r.wbs} ${r.name} ${r.workCode ?? ''} ${r.itemCode ?? ''}`).includes(text))
      && (!q.lot || r.lotCode === q.lot) && (!q.owner || r.ownerPosition === q.owner) && due(r));
    const page = Math.max(0, Math.floor(Number(q.page)) || 0);
    const size = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(Number(q.size)) || 50));
    return { total: hit.length, items: hit.slice(page * size, (page + 1) * size) };
  }

  /** Every line with its computed dates, for the Gantt, plus the project-level figures. */
  @Get(':project/overview')
  @UseGuards(AccessTokenGuard)
  async overview(@Param('project') project: string) {
    const [rows, latest, base] = await Promise.all([
      this.rows(project),
      this.prisma.planBaseline.findFirst({ where: { projectCode: project }, orderBy: { version: 'desc' }, select: { version: true, createdAt: true, reason: true } }),
      this.plans.baseline(project),
    ]);
    const today = vnDay(new Date());
    const counts = Object.fromEntries(STATES.map((s) => [s, rows.filter((r) => r.state === s && !r.summary).length]));
    const leaves = rows.filter((r) => !r.summary);
    // Planned % and planned finish from the baseline; the forecast never earlier than what the working plan already says.
    const f = forecast(leaves.map((r) => measured(base, r)), new Map(leaves.map((r) => [r.id, r.progress])), today);
    const working = leaves.map((r) => r.endsOn).filter((d): d is string => !!d).sort().at(-1);
    if (f && working && f.forecastFinish && working > f.forecastFinish) f.forecastFinish = working;
    return {
      // The dates as planned (newest baseline, else the working plan) next to the working dates the actuals moved.
      tasks: rows.map((r) => ({ ...r, planStart: base.get(r.id)?.startsOn ?? r.startsOn, planEnd: base.get(r.id)?.endsOn ?? r.endsOn })),
      forecast: f,
      counts,
      baseline: latest,
      today,
    };
  }

  /** Plan line from the newest baseline (the working plan until one exists), actual line from weekly figures. */
  @Get(':project/curve')
  @UseGuards(AccessTokenGuard)
  async curve(@Param('project') project: string) {
    const [{ plans }, latest] = await Promise.all([
      this.plans.compute(project),
      this.prisma.planBaseline.findFirst({ where: { projectCode: project }, orderBy: { version: 'desc' } }),
    ]);
    const working = [...plans.values()];
    const plan = latest ? (latest.tasks as unknown as PlanTask[]) : working;
    const readings = await this.prisma.progressUpdate.findMany({ where: { task: { projectCode: project } }, select: { taskId: true, weekOf: true, percent: true } });
    return {
      basedOn: latest ? { version: latest.version, reason: latest.reason } : null,
      points: sCurve(plan, working, readings.map((r) => ({ ...r, weekOf: day(r.weekOf)! })), vnDay(new Date())),
    };
  }

  @Get(':project/baselines')
  @UseGuards(AccessTokenGuard)
  async baselines(@Param('project') project: string) {
    const rows = await this.prisma.planBaseline.findMany({ where: { projectCode: project }, orderBy: { version: 'desc' }, select: { id: true, version: true, reason: true, createdAt: true, createdById: true, tasks: true } });
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.createdById) } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const reached = await this.prisma.scheduleTask.findMany({ where: { projectCode: project, milestone: true, actualFinish: { not: null } }, select: { id: true, actualFinish: true } });
    return rows.map(({ tasks, createdById, ...b }) => {
      const list = tasks as unknown as PlanTask[];
      const ends = list.map((t) => t.endsOn).filter((d): d is string => !!d).sort();
      const marks = list.filter((t) => t.milestone);
      // Concept dự án counts as theirs: milestones with a date, without one, and reached before the version was frozen.
      const doneBefore = marks.filter((m) => reached.some((r) => r.id === m.id && r.actualFinish! <= b.createdAt)).length;
      return { ...b, createdBy: people.get(createdById) ?? null, lines: list.length, finish: ends.at(-1) ?? null, milestones: { dated: marks.filter((m) => m.endsOn).length, empty: marks.filter((m) => !m.endsOn).length, doneBefore } };
    });
  }

  /** «So sánh» of Concept dự án: the milestones of two frozen versions side by side. */
  @Get(':project/baselines/compare')
  @UseGuards(AccessTokenGuard)
  async compareBaselines(@Param('project') project: string, @Query('a') a: string, @Query('b') b: string) {
    const rows = await this.prisma.planBaseline.findMany({ where: { projectCode: project, id: { in: [a, b] } }, select: { id: true, version: true, tasks: true } });
    const left = rows.find((r) => r.id === a), right = rows.find((r) => r.id === b);
    if (!left || !right) throw new NotFoundException('Không tìm thấy phiên bản để so sánh.');
    const marks = (r: typeof left) => (r.tasks as unknown as (PlanTask & { name: string })[]).filter((t) => t.milestone);
    const theirs = new Map(marks(right).map((t) => [t.id, t]));
    const ids = [...new Set([...marks(left).map((t) => t.id), ...theirs.keys()])];
    const mine = new Map(marks(left).map((t) => [t.id, t]));
    return {
      a: left.version, b: right.version,
      rows: ids.map((id) => ({ id, name: (mine.get(id) ?? theirs.get(id))!.name, a: mine.get(id)?.endsOn ?? null, b: theirs.get(id)?.endsOn ?? null })),
    };
  }

  /** Freezes the working plan; the newest baseline is what progress is measured against. */
  @Post(':project/baselines')
  @Need('pm.plan.baseline')
  async baseline(@Param('project') project: string, @Body(body(NewBaseline)) dto: NewBaseline, @Req() req: AuthedRequest) {
    const saved = await this.plans.freeze(project, dto.reason, req.auth.sub).catch((e) => friendlyWriteError(e, { unique: 'Vừa có người chốt baseline khác, hãy tải lại.' }));
    if (!saved) throw new BadRequestException('Kế hoạch chưa có dòng nào có ngày nên chưa chốt được baseline.');
    return saved;
  }

  /** Lays out a new plan from the template and the project's own works and lots, with the usual durations and links. Only on an empty plan. */
  @Post(':project/skeleton')
  @HttpCode(200)
  @Need('pm.plan.edit')
  async skeleton(@Param('project') project: string) {
    if (!(await this.prisma.project.findUnique({ where: { code: project } }))) throw new NotFoundException('Không tìm thấy dự án.');
    if (await this.prisma.scheduleTask.count({ where: { projectCode: project } })) throw new ConflictException('Dự án đã có kế hoạch. Hãy sửa các dòng có sẵn.');
    return plantPlan(this.prisma, this.plans, project, await this.plans.templateLines(project));
  }

  /**
   * «Xếp lịch dự kiến»: the template's usual durations and links for lines that have none, and the
   * day PMO picks as the start of every line that waits on nothing. What PMO already set stays.
   */
  @Post(':project/lay-out')
  @HttpCode(200)
  @Need('pm.plan.edit')
  async layOut(@Param('project') project: string, @Body(body(LayOut)) dto: LayOut) {
    if (!(await this.prisma.scheduleTask.count({ where: { projectCode: project } }))) throw new NotFoundException('Dự án chưa có kế hoạch.');
    await this.plans.fillStandard(project, dto.startsOn.slice(0, 10));
    const { plans } = await this.plans.compute(project);
    const all = [...plans.values()];
    return { dated: all.filter((t) => t.startsOn).length, undated: all.filter((t) => !t.startsOn).length };
  }

  @Post(':project/tasks')
  @Need('pm.plan.edit')
  async create(@Param('project') project: string, @Body(body(CreateTask)) dto: CreateTask) {
    if (!(await this.prisma.project.findUnique({ where: { code: project } }))) throw new NotFoundException('Không tìm thấy dự án.');
    const all = await this.prisma.scheduleTask.findMany({ where: { projectCode: project } });
    await this.check(project, all, { ...dto, id: 'new' });
    const last = all.reduce((m, t) => Math.max(m, t.sortOrder), -1);
    const made = await this.prisma.scheduleTask
      .create({ data: { ...this.fields(dto), track: dto.track, name: dto.name, parentId: dto.parentId ?? null, workCode: dto.workCode ?? null, packageCode: dto.packageCode ?? null, itemCode: dto.itemCode ?? null, projectCode: project, sortOrder: last + 1 } })
      .catch((e) => friendlyWriteError(e));
    await this.plans.recalc(project);
    return { id: made.id };
  }

  /** Picks hạng mục from the standard library under a construction line: ticks, no typing. */
  @Post(':project/items')
  @Need('pm.plan.edit')
  async addItems(@Param('project') project: string, @Body(body(AddItems)) dto: AddItems) {
    const parent = await this.prisma.scheduleTask.findUnique({ where: { id: dto.parentId } });
    if (!parent || parent.projectCode !== project) throw new NotFoundException('Không tìm thấy dòng kế hoạch.');
    const [items, have] = await Promise.all([
      this.prisma.standardItem.findMany({ where: { code: { in: dto.itemCodes }, active: true } }),
      this.prisma.scheduleTask.findMany({ where: { parentId: parent.id }, select: { itemCode: true, sortOrder: true } }),
    ]);
    const taken = new Set(have.map((h) => h.itemCode));
    const fresh = dto.itemCodes.map((c) => items.find((i) => i.code === c)).filter((i): i is (typeof items)[number] => !!i && !taken.has(i.code));
    let order = have.reduce((m, h) => Math.max(m, h.sortOrder), -1);
    // The công trình becomes a summary line: its own length goes to each hạng mục as a first guess.
    await this.prisma.$transaction([
      this.prisma.scheduleTask.createMany({
        data: fresh.map((i) => ({ projectCode: project, track: parent.track, parentId: parent.id, workCode: parent.workCode, packageCode: parent.packageCode, itemCode: i.code, name: i.name, ownerPosition: parent.ownerPosition, duration: parent.duration, sortOrder: ++order })),
      }),
      this.prisma.scheduleTask.update({ where: { id: parent.id }, data: { duration: null } }),
    ]);
    await this.plans.recalc(project);
    return { created: fresh.length };
  }

  @Patch('tasks/:id')
  @Need('pm.plan.edit')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(TaskFields)) dto: TaskFields) {
    const cur = await this.prisma.scheduleTask.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy dòng kế hoạch.');
    const all = await this.prisma.scheduleTask.findMany({ where: { projectCode: cur.projectCode } });
    if (all.some((t) => t.parentId === id) && (dto.duration !== undefined && dto.duration !== null || dto.weight)) throw new BadRequestException('Thời lượng và trọng số của dòng tổng hợp lấy theo các dòng bên dưới.');
    if (dto.finishOn) {
      if (cur.milestone || all.some((t) => t.parentId === id)) throw new BadRequestException('Mốc và dòng tổng hợp không kéo dài được.');
      const start = dto.constraintOn ?? day(cur.actualStart) ?? day(cur.startsOn);
      if (!start) throw new BadRequestException('Dòng này chưa có ngày bắt đầu.');
      const cal = await this.plans.calendar(cur.projectCode);
      dto.duration = Math.max(1, cal.diff(cal.next(start), cal.prev(dto.finishOn)) + 1);
    }
    await this.check(cur.projectCode, all, { ...dto, id, parentId: cur.parentId });
    await this.prisma.scheduleTask.update({ where: { id }, data: this.fields(dto) }).catch((e) => friendlyWriteError(e));
    await this.plans.recalc(cur.projectCode);
    const now = await this.prisma.scheduleTask.findUniqueOrThrow({ where: { id }, select: { startsOn: true, endsOn: true } });
    const startsOn = day(now.startsOn);
    // «held»: a predecessor keeps the line later than the date it was dragged to.
    const held = !!dto.constraintOn && !!startsOn && startsOn > (await this.plans.calendar(cur.projectCode)).next(dto.constraintOn);
    return { id, startsOn, endsOn: day(now.endsOn), held };
  }

  /** Lines that wait on it stop waiting; its lines below go with it. Weekly figures go too, so only before any. */
  @Delete('tasks/:id')
  @Need('pm.plan.edit')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const cur = await this.prisma.scheduleTask.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy dòng kế hoạch.');
    const all = await this.prisma.scheduleTask.findMany({ where: { projectCode: cur.projectCode }, include: { _count: { select: { updates: true } } } });
    const gone = new Set([id]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const t of all) if (t.parentId && gone.has(t.parentId) && !gone.has(t.id)) { gone.add(t.id); grew = true; }
    }
    if (all.some((t) => gone.has(t.id) && t._count.updates)) throw new ConflictException('Dòng này đã có số liệu cập nhật tiến độ nên không xoá được.');
    const touched = all.filter((t) => !gone.has(t.id) && linksOf(t).some((k) => gone.has(k.id)));
    await this.prisma.$transaction([
      ...touched.map((t) => this.prisma.scheduleTask.update({ where: { id: t.id }, data: { links: linksOf(t).filter((k) => !gone.has(k.id)) as unknown as Prisma.InputJsonValue } })),
      this.prisma.scheduleTask.delete({ where: { id } }),
    ]);
    await this.plans.recalc(cur.projectCode);
    return { ok: true };
  }

  /** The plan as an MS Project XML file (opens in MS Project and ProjectLibre) or as an Excel sheet. */
  @Get(':project/export')
  @UseGuards(AccessTokenGuard)
  async export(@Param('project') project: string, @Query('format') format: string | undefined, @Res() res: Response) {
    const p = await this.prisma.project.findUnique({ where: { code: project }, select: { code: true, name: true, displayName: true, workWeek: true } });
    if (!p) throw new NotFoundException('Không tìm thấy dự án.');
    const rows = await this.rows(project);
    const holidays = (await this.prisma.holiday.findMany({ orderBy: { day: 'asc' } })).map((h) => ({ day: day(h.day)!, name: h.name }));
    const file = `ke-hoach-${p.code}-${vnDay(new Date())}`;
    if (format === 'xlsx') {
      const buffer = await toWorkbook(p, rows);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${file}.xlsx"`);
      res.end(buffer);
      return;
    }
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${file}.xml"`);
    res.end(toMspdi(p, rows, holidays));
  }

  /**
   * Replaces the plan with one from MS Project (.xml, «Save As › XML») or from the Excel sheet this
   * screen exports. Only while no weekly figure exists: those hang on the lines being replaced.
   */
  @Post(':project/import')
  @HttpCode(200)
  @Need('pm.plan.edit')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_IMPORT_BYTES } }))
  async import(@Param('project') project: string, @UploadedFile() upload: Express.Multer.File | undefined, @Query('preview') preview?: string) {
    if (!upload) throw new BadRequestException('Hãy chọn tệp kế hoạch.');
    if (!(await this.prisma.project.findUnique({ where: { code: project } }))) throw new NotFoundException('Không tìm thấy dự án.');
    if (await this.prisma.progressUpdate.count({ where: { task: { projectCode: project } } })) throw new ConflictException('Kế hoạch đã có số liệu cập nhật tiến độ nên không thay cả kế hoạch được. Hãy sửa từng dòng.');
    const name = upload.originalname.toLowerCase();
    let lines: ImportLine[];
    try {
      lines = name.endsWith('.xml') ? fromMspdi(upload.buffer.toString('utf8')) : name.endsWith('.xlsx') ? await fromWorkbook(upload.buffer) : [];
    } catch {
      throw new BadRequestException('Không đọc được tệp. Hãy dùng tệp XML lưu từ MS Project hoặc tệp Excel tải về từ màn này.');
    }
    if (!name.endsWith('.xml') && !name.endsWith('.xlsx')) throw new BadRequestException('Chỉ nhận tệp .xml (MS Project) hoặc .xlsx.');
    if (!lines.length) throw new BadRequestException('Tệp không có công việc nào.');
    const seats = await this.prisma.position.findMany({ select: { code: true, title: true } });
    const seatOf = (v: string | null) => (v ? seats.find((s) => s.code === v.trim() || fold(s.title) === fold(v))?.code ?? null : null);
    const ids = new Map(lines.map((l) => [l.key, crypto.randomUUID()]));
    const parentOf = new Map<string, string | null>();
    const stack: ImportLine[] = [];
    for (const l of lines) {
      while (stack.length && stack.at(-1)!.level >= l.level) stack.pop();
      parentOf.set(l.key, stack.at(-1)?.key ?? null);
      stack.push(l);
    }
    const data = lines.map((l, i) => ({
      id: ids.get(l.key)!, projectCode: project, track: l.track, parentId: parentOf.get(l.key) ? ids.get(parentOf.get(l.key)!)! : null,
      name: l.name.slice(0, 300), ownerPosition: seatOf(l.owner), duration: l.milestone ? 0 : l.duration, milestone: l.milestone,
      constraintOn: date(l.constraintOn) ?? null, sortOrder: i,
      links: l.links.filter((k) => ids.has(k.key)).map((k) => ({ id: ids.get(k.key)!, type: k.type, lag: k.lag })) as unknown as Prisma.InputJsonValue,
    }));
    try {
      topoOrder(data.map((d) => ({ id: d.id, predecessors: (d.links as unknown as Link[]).map((k) => k.id) })));
    } catch (e) {
      if (e instanceof PlanLoopError) throw new BadRequestException('Các việc trước trong tệp tạo thành vòng lặp.');
      throw e;
    }
    // The whole plan is replaced, so the planner first sees what the file would add and drop.
    if (preview === 'true') {
      const before = new Set((await this.prisma.scheduleTask.findMany({ where: { projectCode: project }, select: { name: true } })).map((t) => fold(t.name)));
      const after = new Set(data.map((d) => fold(d.name)));
      return {
        lines: data.length, milestones: data.filter((d) => d.milestone).length, current: before.size,
        added: [...after].filter((n) => !before.has(n)).length, dropped: [...before].filter((n) => !after.has(n)).length,
        unowned: lines.filter((l) => l.owner && !seatOf(l.owner)).length, first: data.slice(0, 5).map((d) => d.name),
      };
    }
    await this.prisma.$transaction([
      this.prisma.scheduleTask.deleteMany({ where: { projectCode: project } }),
      this.prisma.scheduleTask.createMany({ data }),
    ]);
    await this.plans.recalc(project);
    return { created: data.length };
  }

  private fields(dto: TaskFields) {
    return {
      ...(dto.name !== undefined && { name: dto.name }),
      ...(dto.ownerPosition !== undefined && { ownerPosition: dto.ownerPosition || null }),
      ...(dto.milestone !== undefined && { milestone: dto.milestone }),
      ...(dto.duration !== undefined && { duration: dto.milestone ? 0 : dto.duration }),
      ...(dto.milestone && dto.duration === undefined && { duration: 0 }),
      ...(dto.constraintOn !== undefined && { constraintOn: date(dto.constraintOn) }),
      ...(dto.weight !== undefined && { weight: dto.weight }),
      ...(dto.links !== undefined && { links: dto.links.map(({ id, type, lag }) => ({ id, type, lag })) as unknown as Prisma.InputJsonValue }),
    };
  }

  /** Writes the template's durations and links where a line has none, then the start date where nothing else sets one. */
  private async check(project: string, all: ScheduleTask[], next: { id: string; parentId?: string | null; links?: { id: string }[]; ownerPosition?: string | null; workCode?: string | null }) {
    const byId = new Map(all.map((t) => [t.id, t]));
    const above = new Set<string>();
    for (let p = next.parentId ? byId.get(next.parentId) : undefined; p; p = p.parentId ? byId.get(p.parentId) : undefined) above.add(p.id);
    const below = new Set<string>([next.id]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const t of all) if (t.parentId && below.has(t.parentId) && !below.has(t.id)) { below.add(t.id); grew = true; }
    }
    const links = next.links ?? [];
    if (new Set(links.map((k) => k.id)).size !== links.length) throw new BadRequestException('Một việc trước chỉ chọn một lần.');
    if (links.some((k) => !byId.has(k.id))) throw new BadRequestException('Có việc trước không thuộc kế hoạch này.');
    if (links.some((k) => below.has(k.id) || above.has(k.id))) throw new BadRequestException('Việc trước không được là chính nó, dòng cha hay dòng con của nó.');
    if (next.parentId && !byId.has(next.parentId)) throw new BadRequestException('Dòng cha phải thuộc cùng kế hoạch.');
    if (next.ownerPosition && !(await this.prisma.position.findUnique({ where: { code: next.ownerPosition } }))) throw new BadRequestException('Không tìm thấy vị trí phụ trách.');
    if (next.workCode && !(await this.prisma.work.findFirst({ where: { code: next.workCode, projectCode: project } }))) throw new BadRequestException('Công trình không thuộc dự án này.');
    if (next.links) {
      const graph = [...all.filter((t) => t.id !== next.id).map((t) => ({ id: t.id, predecessors: linksOf(t).map((k) => k.id) })), { id: next.id, predecessors: links.map((k) => k.id) }];
      try {
        topoOrder(graph);
      } catch (e) {
        if (e instanceof PlanLoopError) throw new BadRequestException('Các việc trước tạo thành vòng lặp: việc này lại phải chờ chính nó.');
        throw e;
      }
    }
  }

  /** The plan in outline order, each line with its computed dates, float and state today. */
  private async rows(project: string) {
    const [{ tasks, cal, timing, plans }, base, seatRows, workRows] = await Promise.all([
      this.plans.compute(project), this.plans.baseline(project),
      this.prisma.position.findMany({ select: { code: true, title: true } }),
      this.prisma.work.findMany({ where: { projectCode: project }, select: { code: true, name: true } }),
    ]);
    const today = vnDay(new Date());
    const seats = new Map(seatRows.map((s) => [s.code, s.title]));
    const works = new Map(workRows.map((w) => [w.code, w.name]));
    const lines = outline(tasks);
    const wbsOf = new Map(lines.map((l) => [l.id, l.wbs]));
    const parents = new Set(tasks.map((t) => t.parentId).filter(Boolean));
    return lines.map((t) => {
      const plan = plans.get(t.id)!;
      const time = timing.get(t.id);
      const summary = parents.has(t.id);
      return {
        ...plan,
        wbs: t.wbs, rowNo: t.rowNo, summary,
        name: t.name, track: t.track, parentId: t.parentId, depth: t.depth, sortOrder: t.sortOrder,
        lotCode: t.lotCode, early: t.early, workCode: t.workCode, workName: t.workCode ? works.get(t.workCode) ?? null : null, packageCode: t.packageCode, itemCode: t.itemCode,
        ownerPosition: t.ownerPosition, ownerTitle: t.ownerPosition ? seats.get(t.ownerPosition) ?? null : null,
        duration: summary ? (plan.startsOn && plan.endsOn ? cal.diff(plan.startsOn, plan.endsOn) + (cal.isWork(plan.startsOn) ? 1 : 0) : null) : t.milestone ? 0 : t.duration,
        constraintOn: day(t.constraintOn),
        links: linksOf(t).map((k) => ({ ...k, wbs: wbsOf.get(k.id) ?? '?' })),
        actualStart: day(t.actualStart), actualFinish: day(t.actualFinish),
        plannedNow: plannedPercent(measured(base, plan), today), state: stateOf(measured(base, plan), t.progress, today),
        timing: time ? { float: time.float, critical: time.critical } : null,
      };
    });
  }
}
