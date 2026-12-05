import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { body, fold, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError, paged, pageArgs, type ListQuery } from '../common/list';
import type { LegalFiling, LegalProcedure, Prisma } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { WorkCalendar } from './calendar';
import { addDays, measured, weekOf } from './plan';
import { ProgressService } from './progress.service';
import { day, outline, ScheduleService } from './schedule.service';

class ProcedureFields {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 200) name?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 200) authority?: string;
  @IsOptional() @IsInt() @Min(1) @Max(999) statutoryDays?: number | null;
  @IsOptional() @IsBoolean() calendarDays?: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) basis?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(40) @IsString({ each: true }) @Length(1, 200, { each: true }) documents?: string[];
  @IsOptional() @IsBoolean() active?: boolean;
}

// Not extending ProcedureFields: class-validator would carry its @IsOptional over to the required fields.
class CreateProcedure {
  @Transform(trim) @Matches(/^[A-Z0-9_]{2,20}$/, { message: 'Mã gồm 2–20 chữ in hoa, số hoặc gạch dưới.' }) code!: string;
  @Transform(trim) @IsString() @Length(1, 200) name!: string;
  @Transform(trim) @IsString() @Length(1, 200) authority!: string;
  @IsOptional() @IsInt() @Min(1) @Max(999) statutoryDays?: number | null;
  @IsOptional() @IsBoolean() calendarDays?: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) basis?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(40) @IsString({ each: true }) @Length(1, 200, { each: true }) documents?: string[];
}

class OverrideDto {
  @IsString() @Length(1, 20) projectCode!: string;
  @IsOptional() @IsInt() @Min(1) @Max(999) statutoryDays?: number | null;
  @IsOptional() @IsBoolean() calendarDays?: boolean | null;
  @Transform(trim) @IsString() @Length(5, 1000) reason!: string;
}

class StepFields {
  @IsOptional() @IsString() procedureCode?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(40) @IsString({ each: true }) ready?: string[];
  @IsOptional() @IsBoolean() checked?: boolean;
}

class NewFiling {
  @IsDateString({ strict: true }) filedOn!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) receiptNo?: string;
}

class Answer {
  @IsIn(['RETURNED', 'DONE']) status!: 'RETURNED' | 'DONE';
  @IsDateString({ strict: true }) answeredOn!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) answer?: string;
}

/** QT-DA-02 step 4: papers the authority asks for go back within five working days. */
const RESUBMIT_DAYS = 5;

export type StepStatus = 'notFiled' | 'waiting' | 'overdue' | 'returned' | 'resubmit' | 'done';

/** Where a step stands from its newest filing; `cal` counts the authority's working days. */
export function stepStatus(latest: Pick<LegalFiling, 'status' | 'dueOn' | 'answeredOn'> | undefined, finished: boolean, today: string, cal: WorkCalendar): StepStatus {
  if (!latest) return finished ? 'done' : 'notFiled';
  if (latest.status === 'DONE') return 'done';
  if (latest.status === 'WAITING') return latest.dueOn && today > day(latest.dueOn)! ? 'overdue' : 'waiting';
  return today > cal.add(day(latest.answeredOn)!, RESUBMIT_DAYS) ? 'resubmit' : 'returned';
}

/** The answer the law owes from a filing day, in the authority's working days unless the law counts calendar days. */
export function dueOf(p: Pick<LegalProcedure, 'statutoryDays' | 'calendarDays'> | null, filedOn: string, cal: WorkCalendar): string | null {
  if (!p?.statutoryDays) return null;
  return p.calendarDays ? addDays(filedOn, p.statutoryDays) : cal.add(filedOn, p.statutoryDays);
}

/**
 * PM-02, QT-DA-02: the legal lines of a master plan run as procedures. The library says who decides,
 * in how long and on which papers; each line keeps its checklist and the filings it went through.
 */
@Controller()
export class LegalController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ScheduleService) private readonly plans: ScheduleService,
    @Inject(ProgressService) private readonly progress: ProgressService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
  ) {
    approvals.onApproved('LIBRARY_OVERRIDE', async (r) => {
      await this.prisma.libraryOverride.updateMany({ where: { approvalRequestId: r.id, status: 'PENDING' }, data: { status: 'APPROVED' } });
    });
  }

  @Get('legal-procedures')
  @UseGuards(AccessTokenGuard)
  procedures(@Query() q: ListQuery) {
    const where = {
      ...(q.q?.trim() && { search: { contains: fold(q.q.trim()) } }),
      ...(q.active === 'true' && { active: true }),
      ...(q.active === 'false' && { active: false }),
    };
    return paged(
      this.prisma.legalProcedure.findMany({ where, include: { _count: { select: { steps: true, planSteps: true } } }, ...pageArgs(q, ['sortOrder', 'code', 'name', 'statutoryDays'], 'sortOrder:asc', 'code') }),
      this.prisma.legalProcedure.count({ where }),
    );
  }

  @Post('legal-procedures')
  @Need('pm.legal')
  async createProcedure(@Body(body(CreateProcedure)) dto: CreateProcedure) {
    const last = await this.prisma.legalProcedure.aggregate({ _max: { sortOrder: true } });
    return this.prisma.legalProcedure
      .create({ data: { ...dto, documents: dto.documents ?? [], sortOrder: (last._max.sortOrder ?? -1) + 1, search: searchText(dto.code, dto.name, dto.authority) } })
      .catch((e) => friendlyWriteError(e, { unique: 'Mã thủ tục này đã có.' }));
  }

  @Patch('legal-procedures/:code')
  @Need('pm.legal')
  async updateProcedure(@Param('code') code: string, @Body(body(ProcedureFields)) dto: ProcedureFields, @Req() req: AuthedRequest) {
    const cur = await this.prisma.legalProcedure.findUnique({ where: { code } });
    if (!cur) throw new NotFoundException('Không tìm thấy thủ tục.');
    const next = await this.prisma.legalProcedure.update({ where: { code }, data: { ...dto, search: searchText(code, dto.name ?? cur.name, dto.authority ?? cur.authority) } });
    const keep = (p: LegalProcedure) => ({ name: p.name, authority: p.authority, statutoryDays: p.statutoryDays, calendarDays: p.calendarDays, basis: p.basis, documents: p.documents, active: p.active });
    if (JSON.stringify(keep(cur)) !== JSON.stringify(keep(next))) {
      await this.prisma.libraryVersion.create({ data: { kind: 'procedure', code, before: keep(cur) as Prisma.InputJsonValue, after: keep(next) as Prisma.InputJsonValue, byId: req.auth.sub } });
    }
    return next;
  }

  /**
   * DA-04 «xem trước tác động»: a new time limit applies to filings made from now on, so per project it touches the
   * steps not filed yet; steps already filed keep the due date they got, and a project with its own figure is not touched.
   */
  @Get('legal-procedures/:code/impact')
  @UseGuards(AccessTokenGuard)
  async impact(@Param('code') code: string) {
    const steps = await this.prisma.legalStep.findMany({ where: { procedureCode: code }, select: { taskId: true, task: { select: { projectCode: true, progress: true } }, _count: { select: { filings: true } } } });
    const own = new Set((await this.prisma.libraryOverride.findMany({ where: { procedureCode: code, status: 'APPROVED' }, select: { projectCode: true } })).map((o) => o.projectCode));
    const projects = new Map<string, { project: string; notFiled: number; filed: number; own: boolean }>();
    for (const s of steps) {
      const p = projects.get(s.task.projectCode) ?? { project: s.task.projectCode, notFiled: 0, filed: 0, own: own.has(s.task.projectCode) };
      if (s.task.progress < 100) { if (s._count.filings) p.filed++; else p.notFiled++; }
      projects.set(s.task.projectCode, p);
    }
    return [...projects.values()].sort((a, b) => a.project.localeCompare(b.project));
  }

  @Get('legal-procedures/:code/versions')
  @UseGuards(AccessTokenGuard)
  async versions(@Param('code') code: string) {
    const rows = await this.prisma.libraryVersion.findMany({ where: { kind: 'procedure', code }, orderBy: { at: 'desc' }, take: 50 });
    const names = await this.names(rows.map((r) => r.byId));
    return rows.map((r) => ({ id: r.id, at: r.at, by: names.get(r.byId) ?? '—', before: r.before, after: r.after }));
  }

  @Get('legal-procedures/:code/overrides')
  @UseGuards(AccessTokenGuard)
  async overrides(@Param('code') code: string) {
    const rows = await this.prisma.libraryOverride.findMany({ where: { procedureCode: code, status: { in: ['PENDING', 'APPROVED'] } }, orderBy: { createdAt: 'desc' } });
    // A rejection in the approval engine is read here, the way other documents notice theirs.
    const asked = await this.prisma.approvalRequest.findMany({ where: { id: { in: rows.flatMap((r) => r.approvalRequestId ?? []) } }, select: { id: true, status: true } });
    const rejected = new Set(asked.filter((a) => a.status === 'REJECTED' || a.status === 'CANCELLED').map((a) => a.id));
    const gone = rows.filter((r) => r.status === 'PENDING' && r.approvalRequestId && rejected.has(r.approvalRequestId));
    if (gone.length) await this.prisma.libraryOverride.updateMany({ where: { id: { in: gone.map((r) => r.id) } }, data: { status: 'REJECTED' } });
    const names = await this.names(rows.map((r) => r.createdById));
    return rows.filter((r) => !gone.includes(r)).map((r) => ({ id: r.id, projectCode: r.projectCode, statutoryDays: r.statutoryDays, calendarDays: r.calendarDays, reason: r.reason, status: r.status, requestId: r.approvalRequestId, by: names.get(r.createdById) ?? '—', at: r.createdAt }));
  }

  /** DA-04: a project asks for its own time limit; it counts for that project's filings once PMO-01 approves it. */
  @Post('legal-procedures/:code/overrides')
  @Need('pm.legal')
  async override(@Param('code') code: string, @Body(body(OverrideDto)) dto: OverrideDto, @Req() req: AuthedRequest) {
    const p = await this.prisma.legalProcedure.findUnique({ where: { code } });
    if (!p) throw new NotFoundException('Không tìm thấy thủ tục.');
    if (!(await this.prisma.project.findUnique({ where: { code: dto.projectCode }, select: { code: true } }))) throw new NotFoundException('Không tìm thấy dự án.');
    if (dto.statutoryDays == null && dto.calendarDays == null) throw new BadRequestException('Ghi thời hạn riêng của dự án.');
    if (await this.prisma.libraryOverride.findFirst({ where: { procedureCode: code, projectCode: dto.projectCode, status: 'PENDING' }, select: { id: true } })) throw new ConflictException('Dự án này đang có đề nghị ghi đè chờ duyệt.');
    const o = await this.prisma.libraryOverride.create({ data: { projectCode: dto.projectCode, procedureCode: code, statutoryDays: dto.statutoryDays ?? null, calendarDays: dto.calendarDays ?? null, reason: dto.reason, createdById: req.auth.sub } });
    const r = await this.approvals.submit({
      ruleCode: 'LIBRARY_OVERRIDE', docRef: `override/${o.id}`, title: `Dự án ${dto.projectCode}: ${p.name} tính ${dto.statutoryDays ?? p.statutoryDays} ngày thay cho ${p.statutoryDays ?? 'không quy định'}`,
      amount: 0, link: '/thu-tuc-phap-ly', projectCode: dto.projectCode, createdById: req.auth.sub, payload: { overrideId: o.id },
    }).catch(async (e) => { await this.prisma.libraryOverride.delete({ where: { id: o.id } }); throw e; });
    await this.prisma.libraryOverride.update({ where: { id: o.id }, data: { approvalRequestId: r.id } });
    return { id: o.id, requestId: r.id };
  }

  /** Ends a project's own figure (or withdraws the request); filings already made keep their due dates. */
  @Delete('legal-overrides/:id')
  @Need('pm.legal')
  async dropOverride(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const o = await this.prisma.libraryOverride.findUnique({ where: { id } });
    if (!o || !['PENDING', 'APPROVED'].includes(o.status)) throw new NotFoundException('Không tìm thấy ghi đè.');
    if (o.status === 'PENDING' && o.approvalRequestId) await this.approvals.cancel(o.approvalRequestId, req.auth.sub).catch(() => undefined);
    await this.prisma.libraryOverride.update({ where: { id }, data: { status: 'CANCELLED' } });
    return { ok: true };
  }

  @Delete('legal-procedures/:code')
  @Need('pm.legal')
  async removeProcedure(@Param('code') code: string) {
    if (await this.prisma.legalStep.count({ where: { procedureCode: code } })) throw new ConflictException('Thủ tục đang dùng trong lộ trình của dự án, hãy ngừng dùng thay vì xoá.');
    await this.prisma.legalProcedure.delete({ where: { code } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  /** The project's legal lines with their procedure, papers, filings and where each stands, plus QT-DA-02's two measures. */
  @Get('legal/:project')
  @UseGuards(AccessTokenGuard)
  async roadmap(@Param('project') project: string) {
    const [{ tasks, plans }, base, library, cal, seats] = await Promise.all([
      this.plans.compute(project),
      this.plans.baseline(project),
      this.prisma.legalProcedure.findMany({ orderBy: { sortOrder: 'asc' } }),
      this.authorityCalendar(),
      this.prisma.position.findMany({ select: { code: true, title: true } }),
    ]);
    const today = vnDay(new Date());
    const parents = new Set(tasks.map((t) => t.parentId).filter(Boolean));
    const legal = outline(tasks).filter((o) => o.track === 'LEGAL' && !parents.has(o.id));
    const steps = await this.prisma.legalStep.findMany({ where: { taskId: { in: legal.map((l) => l.id) } }, include: { filings: { orderBy: { round: 'asc' } } } });
    const stepOf = new Map(steps.map((s) => [s.taskId, s]));
    const people = await this.names([...steps.flatMap((s) => [s.checkedById, ...s.filings.map((f) => f.createdById)])]);
    const seat = new Map(seats.map((s) => [s.code, s.title]));
    const own = new Map((await this.prisma.libraryOverride.findMany({ where: { projectCode: project, status: 'APPROVED' }, orderBy: { createdAt: 'asc' } })).map((o) => [o.procedureCode, o]));
    const byCode = new Map(library.map((p) => [p.code, p]));

    const lines = legal.map((o) => {
      const t = tasks.find((x) => x.id === o.id)!;
      const s = stepOf.get(o.id);
      // Until someone picks one, the procedure whose name the line carries.
      const procedure = s?.procedureCode ? byCode.get(s.procedureCode) ?? null : s ? null : library.find((p) => p.active && fold(p.name) === fold(t.name)) ?? null;
      const filings = (s?.filings ?? []).map((f) => ({
        id: f.id, round: f.round, filedOn: day(f.filedOn)!, receiptNo: f.receiptNo, dueOn: day(f.dueOn), status: f.status, answeredOn: day(f.answeredOn), answer: f.answer, createdBy: people.get(f.createdById) ?? null,
      }));
      const plan = plans.get(o.id)!;
      const promised = measured(base, plan).endsOn;
      return {
        taskId: o.id, wbs: o.wbs, name: t.name, milestone: t.milestone, ownerTitle: t.ownerPosition ? seat.get(t.ownerPosition) ?? null : null,
        startsOn: plan.startsOn, endsOn: plan.endsOn, promised, progress: t.progress, actualFinish: day(t.actualFinish),
        procedure: procedure && {
          code: procedure.code, name: procedure.name, authority: procedure.authority, basis: procedure.basis, documents: procedure.documents,
          statutoryDays: own.get(procedure.code)?.statutoryDays ?? procedure.statutoryDays, calendarDays: own.get(procedure.code)?.calendarDays ?? procedure.calendarDays, own: own.has(procedure.code),
        },
        ready: s?.ready ?? [],
        checked: s?.checkedById ? { by: people.get(s.checkedById) ?? null, at: s.checkedAt } : null,
        filings,
        status: stepStatus(s?.filings.at(-1), t.progress === 100, today, cal),
        onTime: t.actualFinish && promised ? day(t.actualFinish)! <= promised : null,
      };
    });
    const finished = lines.filter((l) => l.onTime !== null);
    return {
      today,
      lines,
      summary: {
        steps: lines.length,
        done: lines.filter((l) => l.progress === 100).length,
        onTimeRate: finished.length ? Math.round((finished.filter((l) => l.onTime).length / finished.length) * 100) : null,
        waiting: lines.filter((l) => l.status === 'waiting' || l.status === 'overdue').length,
        overdue: lines.filter((l) => l.status === 'overdue' || l.status === 'resubmit').length,
        returned: lines.reduce((n, l) => n + l.filings.filter((f) => f.status === 'RETURNED').length, 0),
      },
    };
  }

  @Patch('legal/steps/:taskId')
  @Need('pm.legal')
  async updateStep(@Param('taskId', ParseUUIDPipe) taskId: string, @Body(body(StepFields)) dto: StepFields, @Req() req: AuthedRequest) {
    const task = await this.legalLine(taskId);
    if (dto.procedureCode && !(await this.prisma.legalProcedure.findUnique({ where: { code: dto.procedureCode } }))) throw new BadRequestException('Không tìm thấy thủ tục.');
    const checked = dto.checked === undefined ? {} : dto.checked ? { checkedById: req.auth.sub, checkedAt: new Date() } : { checkedById: null, checkedAt: null };
    const data = { ...(dto.procedureCode !== undefined && { procedureCode: dto.procedureCode || null }), ...(dto.ready && { ready: [...new Set(dto.ready)] }), ...checked };
    // A first write keeps the procedure the roadmap was showing by the line's name.
    const guessed = dto.procedureCode === undefined ? { procedureCode: (await this.guess(task.name))?.code ?? null } : {};
    await this.prisma.legalStep.upsert({ where: { taskId }, create: { taskId, ...guessed, ...data }, update: data });
    return { ok: true };
  }

  /** QT-DA-02 step 3: the papers go in; the law's time to answer starts. One filing waits at a time. */
  @Post('legal/steps/:taskId/filings')
  @Need('pm.legal')
  async file(@Param('taskId', ParseUUIDPipe) taskId: string, @Body(body(NewFiling)) dto: NewFiling, @Req() req: AuthedRequest) {
    const task = await this.legalLine(taskId);
    const filedOn = dto.filedOn.slice(0, 10);
    if (filedOn > vnDay(new Date())) throw new BadRequestException('Ngày nộp chưa tới.');
    const step = await this.prisma.legalStep.findUnique({ where: { taskId }, include: { procedure: true, filings: { orderBy: { round: 'desc' }, take: 1 } } });
    const last = step?.filings[0];
    if (last?.status === 'WAITING') throw new ConflictException('Hồ sơ lần trước còn đang chờ cơ quan trả lời.');
    if (last?.status === 'DONE' || task.progress === 100) throw new ConflictException('Thủ tục này đã có kết quả.');
    if (last?.answeredOn && filedOn < day(last.answeredOn)!) throw new BadRequestException('Ngày nộp lại phải sau ngày cơ quan yêu cầu bổ sung.');
    const library = step ? step.procedure : await this.guess(task.name);
    if (!step) await this.prisma.legalStep.create({ data: { taskId, procedureCode: library?.code ?? null } });
    const own = library && (await this.prisma.libraryOverride.findFirst({ where: { projectCode: task.projectCode, procedureCode: library.code, status: 'APPROVED' }, orderBy: { createdAt: 'desc' } }));
    const procedure = library && own ? { ...library, statutoryDays: own.statutoryDays ?? library.statutoryDays, calendarDays: own.calendarDays ?? library.calendarDays } : library;
    return this.prisma.legalFiling
      .create({ data: { taskId, round: (last?.round ?? 0) + 1, filedOn: new Date(filedOn), receiptNo: dto.receiptNo || null, dueOn: dueAt(dueOf(procedure, filedOn, await this.authorityCalendar())), createdById: req.auth.sub } })
      .catch((e) => friendlyWriteError(e, { unique: 'Vừa có người ghi lần nộp này, hãy tải lại.' }));
  }

  /** QT-DA-02 steps 4–5: the authority asks for more papers, or issues its decision, which finishes the line. */
  @Patch('legal/filings/:id')
  @Need('pm.legal')
  async answer(@Param('id', ParseUUIDPipe) id: string, @Body(body(Answer)) dto: Answer, @Req() req: AuthedRequest) {
    const f = await this.prisma.legalFiling.findUnique({ where: { id }, include: { step: { include: { task: true, filings: { orderBy: { round: 'asc' }, take: 1 } } } } });
    if (!f) throw new NotFoundException('Không tìm thấy lần nộp.');
    if (f.status !== 'WAITING') throw new ConflictException('Lần nộp này đã có trả lời.');
    const on = dto.answeredOn.slice(0, 10);
    const today = vnDay(new Date());
    if (on < day(f.filedOn)! || on > today) throw new BadRequestException('Ngày trả lời phải từ ngày nộp tới hôm nay.');
    if (dto.status === 'RETURNED' && !dto.answer) throw new BadRequestException('Hãy ghi cơ quan yêu cầu bổ sung những gì.');
    if (dto.status === 'DONE') {
      // Through PM-06's own write, so the line's actual dates, its successors and the reports move with it.
      const t = f.step.task;
      await this.progress.record(t.id, { week: weekOf(today), percent: 100, actualStart: day(t.actualStart) ?? day(f.step.filings[0]!.filedOn), actualFinish: on, note: dto.answer ? `Có kết quả: ${dto.answer}` : 'Có kết quả' }, req.auth.sub, `Kết quả nộp lần ${f.round}`);
    }
    return this.prisma.legalFiling.update({ where: { id }, data: { status: dto.status, answeredOn: new Date(on), answer: dto.answer || null } });
  }

  /** Undoes a filing typed by mistake: only the newest, and only while the authority has not answered. */
  @Delete('legal/filings/:id')
  @Need('pm.legal')
  async unfile(@Param('id', ParseUUIDPipe) id: string) {
    const f = await this.prisma.legalFiling.findUnique({ where: { id } });
    if (!f) throw new NotFoundException('Không tìm thấy lần nộp.');
    const newer = await this.prisma.legalFiling.count({ where: { taskId: f.taskId, round: { gt: f.round } } });
    if (f.status !== 'WAITING' || newer) throw new ConflictException('Chỉ bỏ được lần nộp mới nhất khi cơ quan chưa trả lời.');
    await this.prisma.legalFiling.delete({ where: { id } });
    return { ok: true };
  }

  private async legalLine(taskId: string) {
    const t = await this.prisma.scheduleTask.findUnique({ where: { id: taskId }, include: { _count: { select: { children: true } } } });
    if (!t || t.track !== 'LEGAL' || t._count.children) throw new NotFoundException('Không tìm thấy bước pháp lý.');
    return t;
  }

  private async guess(name: string) {
    return (await this.prisma.legalProcedure.findMany({ where: { active: true } })).find((p) => fold(p.name) === fold(name)) ?? null;
  }

  /** Offices work Monday to Friday, minus the holidays the Khối keeps. */
  private async authorityCalendar() {
    const holidays = await this.prisma.holiday.findMany({ select: { day: true } });
    return new WorkCalendar([1, 2, 3, 4, 5], new Set(holidays.map((h) => day(h.day)!)));
  }

  private async names(ids: (string | null | undefined)[]) {
    const list = [...new Set(ids.filter((i): i is string => !!i))];
    return new Map((await this.prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
  }
}

const dueAt = (d: string | null) => (d ? new Date(d) : null);
