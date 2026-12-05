import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { lotAcceptance } from '../site/acceptance';
import { closing, paperOf } from './papers';
import { weekOf } from './plan';
import { day, ScheduleService } from './schedule.service';

/**
 * Moves plan lines from the records (spec 5.1: «mọi thứ khác là đầu ra của động cơ»): a line waiting on papers
 * closes when they are filed, site lines follow signed acceptance. Run after anything that files such a record.
 */
@Injectable()
export class PapersService implements OnApplicationBootstrap {
  private readonly log = new Logger(PapersService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ScheduleService) private readonly plans: ScheduleService,
  ) {}

  /** Catches up the lines of records filed before this rule existed, or loaded straight into the database. */
  async onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test') return;
    for (const p of await this.prisma.project.findMany({ where: { active: true }, select: { code: true } })) {
      await this.sync(p.code).catch((e: Error) => this.log.warn(`Sync ${p.code}: ${e.message}`));
    }
  }

  /** `by`: who filed the record; the week's reading is written in their name so the S-curve moves too. */
  async sync(project: string, by?: string | null): Promise<number> {
    const [tasks, steps, filed, lots, accepted] = await Promise.all([
      this.prisma.scheduleTask.findMany({ where: { projectCode: project, children: { none: {} } } }),
      this.prisma.lotStep.findMany({ where: { projectCode: project }, select: { lotCode: true, code: true, closedOn: true } }),
      this.prisma.intakeItem.findMany({ where: { projectCode: project, status: 'FILED', docType: { not: null } }, select: { docType: true, result: true, confirmedAt: true, updatedAt: true } }),
      this.prisma.lot.findMany({ where: { projectCode: project }, select: { code: true, startOrderedOn: true } }),
      lotAcceptance(this.prisma, project),
    ]);
    const stepOn = new Map(steps.map((s) => [`${s.lotCode}/${s.code}`, day(s.closedOn)!]));
    const docOn = new Map<string, string>();
    for (const f of filed) {
      const on = (f.result as { filed?: { issuedOn?: string | null } }).filed?.issuedOn ?? day(f.confirmedAt ?? f.updatedAt)!;
      if (!docOn.has(f.docType!) || on < docOn.get(f.docType!)!) docOn.set(f.docType!, on);
    }
    const ordered = new Map(lots.map((l) => [l.code, day(l.startOrderedOn)]));
    const today = vnDay(new Date());

    let changed = 0;
    for (const t of tasks) {
      const p = paperOf(t);
      let next: { progress: number; startedOn: string | null; finishedOn: string | null } | null = null;
      if (p.steps && t.lotCode) next = closing(p.steps.map((s) => stepOn.get(`${t.lotCode}/${s}`) ?? null));
      else if (p.docTypes) next = closing(p.docTypes.map((d) => docOn.get(d) ?? null));
      else if (p.startOrder && t.lotCode) next = closing([ordered.get(t.lotCode) ?? null]);
      else if (p.acceptance && t.lotCode) {
        const a = accepted.get(t.lotCode);
        if (a) next = { progress: Math.floor(a.percent), startedOn: a.firstOn, finishedOn: a.percent >= 100 ? today : null };
      }
      if (!next || (next.progress === t.progress && next.startedOn === day(t.actualStart) && next.finishedOn === day(t.actualFinish))) continue;
      // Papers only add up: a line closed by hand earlier is not reopened because its paper is not filed yet.
      if (!next.progress && (t.progress || t.actualStart)) continue;
      await this.prisma.scheduleTask.update({
        where: { id: t.id },
        data: { progress: next.progress, actualStart: next.startedOn ? new Date(next.startedOn) : null, actualFinish: next.finishedOn ? new Date(next.finishedOn) : null, remaining: null, remainingFrom: null, ...(next.finishedOn && { state: null, stateNote: null }) },
      });
      if (by) {
        const week = new Date(weekOf(today));
        await this.prisma.progressUpdate.upsert({
          where: { taskId_weekOf: { taskId: t.id, weekOf: week } },
          create: { taskId: t.id, weekOf: week, percent: next.progress, note: `Theo tài liệu: ${p.label}`, updatedById: by },
          // The record that moved the line may have written its own note (the start order's number): keep it.
          update: { percent: next.progress },
        });
      }
      changed++;
    }
    if (changed) await this.plans.recalc(project);
    return changed;
  }
}
