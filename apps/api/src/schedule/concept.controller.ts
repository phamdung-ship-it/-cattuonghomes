import { BadRequestException, Controller, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { can } from '@home/auth';
import { FileInterceptor } from '@nestjs/platform-express';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import type { ScheduleTask } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { LOT_LIFE } from '../intake/lifecycle';
import { GATE_BLOCKS, loadConcept, PHASE_A, PHASE_A_CODE, readConcept } from './concept';
import { ScheduleService, day, linksOf } from './schedule.service';

export type StepStatus = 'done' | 'review' | 'waiting' | 'overdue' | 'todo';
export type BlockStatus = 'done' | 'late' | 'doing' | 'todo' | 'empty';

/** Spec 14.1: the system infers a step's state; «Cần rà lại» wins until PMO-02 has confirmed the line. */
export function stepStatus(t: Pick<ScheduleTask, 'actualFinish' | 'progress' | 'review'> & { endsOn: string | null }, waitingOn: string | null, today: string): StepStatus {
  if (t.actualFinish || t.progress === 100) return 'done';
  if (t.review) return 'review';
  if (waitingOn) return 'waiting';
  return t.endsOn && t.endsOn < today ? 'overdue' : 'todo';
}

/** The map colour of a block, from its steps (spec 14.1). */
export function blockStatus(steps: { done: boolean; late: boolean; started: boolean }[]): BlockStatus {
  if (!steps.length) return 'empty';
  if (steps.every((s) => s.done)) return 'done';
  if (steps.some((s) => s.late)) return 'late';
  return steps.some((s) => s.done || s.started) ? 'doing' : 'todo';
}

const MAX_BYTES = 20 * 1024 * 1024;

/** BD-03 / BD-04 / BD-09: phase A of the project as a map of blocks, each a process of steps loaded from the Concept file. */
@Controller('concept/:project')
@UseGuards(AccessTokenGuard)
export class ConceptController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ScheduleService) private readonly plans: ScheduleService,
  ) {}

  @Get('map')
  async map(@Param('project') project: string) {
    const { phase, blocks, steps } = await this.phase(project);
    const today = vnDay(new Date());
    return {
      loaded: !!phase,
      blocks: PHASE_A.map((b) => {
        const id = blocks.find((x) => x.code === b.code)?.id;
        const mine = steps.filter((s) => s.parentId === id);
        const done = (s: ScheduleTask) => !!s.actualFinish || s.progress === 100;
        return {
          code: b.code, group: b.group, name: b.name,
          total: mine.length, done: mine.filter(done).length, review: mine.filter((s) => !done(s) && s.review).length,
          status: blockStatus(mine.map((s) => ({ done: done(s), late: !done(s) && (s.state === 'STUCK' || (!!s.endsOn && day(s.endsOn)! < today)), started: !!s.actualStart || s.progress > 0 }))),
        };
      }),
    };
  }

  /**
   * BD-01 phases B and C. B: each lot down its life stages, a stage counting the steps its papers closed. C: the
   * close-out blocks, each made of the plan lines (or lot steps) that end it. Also what gate C-01 still waits on in A.
   */
  @Get('phases')
  async phases(@Param('project') project: string) {
    const today = vnDay(new Date());
    const [lots, steps, contracts, tasks, gate] = await Promise.all([
      this.prisma.lot.findMany({ where: { projectCode: project }, orderBy: { sortOrder: 'asc' }, select: { code: true, name: true, startMonth: true, endMonth: true, startOrderedOn: true } }),
      this.prisma.lotStep.findMany({ where: { projectCode: project }, select: { lotCode: true, code: true } }),
      this.prisma.contract.findMany({ where: { projectCode: project, kind: 'CONSTRUCTION', status: { in: ['ACTIVE', 'SUSPENDED', 'CLOSED'] } }, select: { lotCode: true } }),
      this.prisma.scheduleTask.findMany({ where: { projectCode: project, children: { none: {} } }, select: { code: true, name: true, milestone: true, endsOn: true, actualStart: true, actualFinish: true, progress: true } }),
      this.prisma.scheduleTask.findMany({ where: { projectCode: project, code: { in: GATE_BLOCKS }, parent: { code: PHASE_A_CODE, parentId: null } }, select: { code: true, children: { select: { actualFinish: true, progress: true } } } }),
    ]);
    const closed = new Set(steps.map((x) => `${x.lotCode}/${x.code}`));
    const contracted = new Set(contracts.map((c) => c.lotCode));
    const done = (t: { actualFinish: Date | null; progress: number }) => !!t.actualFinish || t.progress === 100;
    const block = (items: { done: boolean; late: boolean; started: boolean }[], anchor: string | null) => ({ total: items.length, done: items.filter((x) => x.done).length, anchor, status: blockStatus(items) });
    const lines = (pick: (t: (typeof tasks)[number]) => boolean) => {
      const mine = tasks.filter(pick);
      return block(mine.map((t) => ({ done: done(t), late: !done(t) && !!t.endsOn && day(t.endsOn)! < today, started: !!t.actualStart || t.progress > 0 })), mine.map((t) => day(t.endsOn)).filter((d): d is string => !!d).sort().at(-1) ?? null);
    };
    const warranty = LOT_LIFE.find((st) => st.no === 6)!.steps;
    const c = [
      { code: 'C1', name: 'Kiểm tra và bàn giao nhà ở, công trình', owner: 'Giám sát trưởng, theo mốc bàn giao từng gói', ...lines((t) => t.milestone && /bàn giao/i.test(t.name)) },
      { code: 'C2', name: 'Bàn giao hạ tầng cho địa phương', owner: 'Pháp lý', ...lines((t) => t.code === 'DA-24' || (t.milestone && /hạ tầng toàn khu/i.test(t.name))) },
      {
        code: 'C3', name: 'Bảo hành, trả tiền giữ lại', owner: 'Thiết kế, chất lượng; Hợp đồng, chi phí',
        ...block(lots.filter((l) => contracted.has(l.code)).flatMap((l) => warranty.map((w) => ({ done: closed.has(`${l.code}/${w.code}`), late: false, started: false }))), null),
      },
      { code: 'C4', name: 'Chuyển giao vận hành, khai thác', owner: 'Pháp lý', ...lines((t) => /vận hành|khai thác/i.test(t.name)) },
      { code: 'C5', name: 'Quyết toán vốn đầu tư, đóng dự án', owner: 'Hợp đồng, chi phí; Trưởng phòng QLDA', ...lines((t) => t.code === 'DA-25' || t.code === 'DA-26' || (t.milestone && /quyết toán/i.test(t.name))) },
    ];
    const open = GATE_BLOCKS.map((code) => {
      const kids = gate.find((g) => g.code === code)?.children ?? [];
      return { code, name: PHASE_A.find((b) => b.code === code)!.name, total: kids.length, open: kids.filter((k) => !done(k)).length };
    }).filter((b) => !b.total || b.open);
    return {
      stages: LOT_LIFE.map((st) => ({ no: st.no, name: st.name, total: st.steps.length })),
      lots: lots.map((l) => {
        const stages = LOT_LIFE.map((st) => ({ no: st.no, done: st.steps.filter((x) => closed.has(`${l.code}/${x.code}`)).length }));
        return { code: l.code, name: l.name, startMonth: l.startMonth, endMonth: l.endMonth, contracted: contracted.has(l.code), current: LOT_LIFE.find((st, i) => stages[i]!.done < st.steps.length)?.no ?? null, stages };
      }),
      c,
      gate: { blocks: open, lots: open.length ? lots.filter((l) => !l.startOrderedOn).map((l) => l.code) : [] },
    };
  }

  @Get('steps')
  async steps(@Param('project') project: string, @Query('block') block: string, @Req() req: AuthedRequest) {
    const b = PHASE_A.find((x) => x.code === block);
    if (!b) throw new NotFoundException('Không có khối này.');
    const { blocks, steps } = await this.phase(project);
    const id = blocks.find((x) => x.code === block)?.id;
    const mine = steps.filter((s) => s.parentId === id);
    const byId = new Map(steps.map((s) => [s.id, s]));
    const today = vnDay(new Date());
    const [notes, files, contacts] = await Promise.all([
      this.prisma.progressUpdate.findMany({ where: { taskId: { in: mine.map((s) => s.id) }, percent: 100 }, select: { taskId: true, note: true } }),
      this.prisma.storedFile.groupBy({ by: ['ownerId'], where: { ownerType: 'task', ownerId: { in: mine.map((s) => s.id) }, deletedAt: null }, _count: true }),
      this.prisma.contact.findMany({ where: { projectCode: project, blocks: { has: block } }, orderBy: { grp: 'asc' } }),
    ]);
    const note = new Map(notes.map((n) => [n.taskId, n.note]));
    const fileCount = new Map(files.map((f) => [f.ownerId, f._count]));
    const seeContacts = can(req.auth, 'pm.contacts', 'pm.contacts.view') || mine.some((s) => s.ownerPosition && req.auth.positions.includes(s.ownerPosition));
    return {
      block: { code: b.code, name: b.name, group: b.group },
      canEdit: can(req.auth, 'pm.legal'),
      contacts: contacts.map((c) => ({ id: c.id, grp: c.grp, organization: c.organization, name: c.name, title: c.title, phone: seeContacts ? c.phone : null, email: seeContacts ? c.email : null })),
      steps: mine.map((s) => {
        const before = linksOf(s).map((k) => byId.get(k.id)).filter((p): p is ScheduleTask => !!p);
        const open = before.find((p) => !p.actualFinish && p.progress !== 100);
        return {
          id: s.id, code: s.code, sourceCode: s.sourceCode, name: s.name, doer: s.doer, papers: s.papers, template: s.template, days: s.duration,
          after: before.map((p) => p.code), startsOn: day(s.startsOn), endsOn: day(s.endsOn), doneOn: day(s.actualFinish),
          doneNote: note.get(s.id) ?? null, files: fileCount.get(s.id) ?? 0, note: s.stateNote, review: s.review,
          status: stepStatus({ ...s, endsOn: day(s.endsOn) }, open?.code ?? null, today), waitingOn: open?.code ?? null,
        };
      }),
    };
  }

  /** Without `apply` it only reports what it read, so PMO-02 sees the faults before anything is written. */
  @Post('import')
  @HttpCode(200)
  @Need('pm.legal')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_BYTES } }))
  async import(@Param('project') project: string, @UploadedFile() file: Express.Multer.File | undefined, @Query('apply') apply: string | undefined, @Query('replace') replace: string | undefined, @Req() req: AuthedRequest) {
    if (!file) throw new BadRequestException('Chọn tệp Concept của dự án.');
    if (!(await this.prisma.project.findUnique({ where: { code: project }, select: { code: true } }))) throw new NotFoundException('Không tìm thấy dự án.');
    const read = await readConcept(file.buffer);
    const report = { sheets: read.sheets, ignored: read.ignored, steps: read.steps.length };
    if (apply !== '1') return { ...report, applied: false };
    return { ...report, applied: true, ...(await loadConcept(this.prisma, this.plans, project, read.steps, replace === '1', req.auth.sub)) };
  }

  /** PMO-02 confirms a line loaded from the stale file still holds (spec 14.2). */
  @Post('steps/:id/reviewed')
  @HttpCode(200)
  @Need('pm.legal')
  async reviewed(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string) {
    const t = await this.prisma.scheduleTask.findFirst({ where: { id, projectCode: project, track: 'LEGAL' }, select: { id: true } });
    if (!t) throw new NotFoundException('Không tìm thấy bước.');
    await this.prisma.scheduleTask.update({ where: { id }, data: { review: false } });
    return { ok: true };
  }

  private async phase(project: string) {
    const phase = await this.prisma.scheduleTask.findFirst({ where: { projectCode: project, code: PHASE_A_CODE, parentId: null }, select: { id: true } });
    if (!phase) return { phase: null, blocks: [], steps: [] };
    const blocks = await this.prisma.scheduleTask.findMany({ where: { parentId: phase.id }, select: { id: true, code: true } });
    const steps = await this.prisma.scheduleTask.findMany({ where: { parentId: { in: blocks.map((b) => b.id) } }, orderBy: { sortOrder: 'asc' } });
    return { phase, blocks, steps };
  }
}
