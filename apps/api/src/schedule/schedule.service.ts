import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import type { Prisma, ScheduleTask } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { WorkCalendar } from './calendar';
import { LINK_TYPES, PlanLoopError, schedule, type Link, type PlanTask, type SchedLine, type Scheduled } from './plan';
import { DEFAULT_TEMPLATE, defaultLines, standardSteps, TRACKS, type TemplateLine } from './template';

export const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export function linksOf(t: Pick<ScheduleTask, 'links'>): Link[] {
  if (!Array.isArray(t.links)) return [];
  return (t.links as unknown as Link[]).filter((k) => k && typeof k.id === 'string' && LINK_TYPES.includes(k.type) && Number.isInteger(k.lag));
}

export type Outlined = ScheduleTask & { depth: number; wbs: string; rowNo: number };

/** Parents first, each followed by its own lines, at any depth; top level by track, then by the order made. WBS numbers as MS Project does. */
export function outline(tasks: ScheduleTask[]): Outlined[] {
  const kids = childrenOf(tasks);
  const out: Outlined[] = [];
  const walk = (list: ScheduleTask[], depth: number, prefix: string) =>
    list.forEach((t, i) => {
      const wbs = prefix ? `${prefix}.${i + 1}` : String(i + 1);
      out.push({ ...t, depth, wbs, rowNo: out.length + 1 });
      walk((kids.get(t.id) ?? []).sort((a, b) => a.sortOrder - b.sortOrder), depth + 1, wbs);
    });
  walk(tasks.filter((t) => !t.parentId).sort((a, b) => TRACKS.indexOf(a.track) - TRACKS.indexOf(b.track) || a.sortOrder - b.sortOrder), 0, '');
  return out;
}

function childrenOf(tasks: ScheduleTask[]) {
  const kids = new Map<string, ScheduleTask[]>();
  for (const t of tasks) if (t.parentId) kids.set(t.parentId, [...(kids.get(t.parentId) ?? []), t]);
  return kids;
}

/**
 * The lines the scheduler sees: only the bottom ones. A summary line's links and «start no earlier
 * than» pass down to every line under it, and a link to a summary line means its last line, as in
 * MS Project.
 */
export function schedLines(tasks: ScheduleTask[]): SchedLine[] {
  const kids = childrenOf(tasks);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const leavesCache = new Map<string, string[]>();
  const leaves = (id: string): string[] => {
    if (!leavesCache.has(id)) leavesCache.set(id, kids.has(id) ? kids.get(id)!.flatMap((k) => leaves(k.id)) : [id]);
    return leavesCache.get(id)!;
  };
  const expand = (ks: Link[]) => ks.flatMap((k) => (byId.has(k.id) ? leaves(k.id).map((id) => ({ ...k, id })) : []));
  return tasks
    .filter((t) => !kids.has(t.id))
    .map((t) => {
      const chain: ScheduleTask[] = [];
      for (let p = t.parentId ? byId.get(t.parentId) : undefined; p; p = p.parentId ? byId.get(p.parentId) : undefined) chain.push(p);
      return {
        id: t.id,
        duration: t.milestone ? 0 : t.duration,
        milestone: t.milestone,
        constraintOn: day(t.constraintOn) ?? chain.map((p) => day(p.constraintOn)).find(Boolean) ?? null,
        links: expand([...linksOf(t), ...chain.flatMap(linksOf)]),
        actualStart: day(t.actualStart),
        actualFinish: day(t.actualFinish),
        remaining: t.remaining,
        remainingFrom: day(t.remainingFrom),
      };
    });
}

/**
 * Dates for every line from the scheduler's result: bottom lines as computed, summary lines spanning
 * theirs. A summary line carries no weight of its own, or the S-curve would count its work twice.
 */
export function spans(tasks: ScheduleTask[], dates: Map<string, { startsOn: string; endsOn: string }>): Map<string, PlanTask & { progress: number }> {
  const kids = childrenOf(tasks);
  const out = new Map<string, PlanTask & { progress: number }>();
  const visit = (t: ScheduleTask): PlanTask & { progress: number } => {
    const done = out.get(t.id);
    if (done) return done;
    const below = (kids.get(t.id) ?? []).map(visit);
    const own = dates.get(t.id);
    const startsOn = below.length ? below.map((b) => b.startsOn).filter((d): d is string => !!d).sort()[0] ?? null : own?.startsOn ?? null;
    const endsOn = below.length ? below.map((b) => b.endsOn).filter((d): d is string => !!d).sort().at(-1) ?? null : own?.endsOn ?? null;
    const plan = { id: t.id, startsOn, endsOn, milestone: t.milestone, weight: below.length ? 0 : t.weight === null ? null : Number(t.weight), progress: t.progress };
    out.set(t.id, plan);
    return plan;
  };
  tasks.forEach(visit);
  return out;
}

/** PM-05's scheduling: the calendar, the computed dates, and writing them back after every change. */
@Injectable()
export class ScheduleService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async calendar(project: string): Promise<WorkCalendar> {
    const [p, holidays] = await Promise.all([
      this.prisma.project.findUnique({ where: { code: project }, select: { workWeek: true } }),
      this.prisma.holiday.findMany({ select: { day: true } }),
    ]);
    return new WorkCalendar(p?.workWeek ?? [1, 2, 3, 4, 5, 6], new Set(holidays.map((h) => day(h.day)!)));
  }

  /** The newest baseline's lines by id; empty before the first baseline. */
  async baseline(project: string): Promise<Map<string, PlanTask>> {
    const b = await this.prisma.planBaseline.findFirst({ where: { projectCode: project }, orderBy: { version: 'desc' }, select: { tasks: true } });
    return new Map(((b?.tasks ?? []) as unknown as PlanTask[]).map((t) => [t.id, t]));
  }

  /** Freezes the working plan as the next baseline version; null when no line has dates yet. */
  async freeze(project: string, reason: string, userId: string) {
    const { tasks, plans } = await this.compute(project);
    if (![...plans.values()].some((t) => t.startsOn && t.endsOn)) return null;
    const last = await this.prisma.planBaseline.aggregate({ where: { projectCode: project }, _max: { version: true } });
    const snapshot = tasks.map((t) => ({ ...plans.get(t.id)!, name: t.name, track: t.track }));
    return this.prisma.planBaseline.create({ data: { projectCode: project, version: (last._max.version ?? 0) + 1, reason, tasks: snapshot as unknown as Prisma.InputJsonValue, createdById: userId }, select: { id: true, version: true } });
  }

  /** The schedule as of now, without writing anything. */
  async compute(project: string, tasks?: ScheduleTask[]) {
    const all = tasks ?? (await this.prisma.scheduleTask.findMany({ where: { projectCode: project } }));
    const cal = await this.calendar(project);
    let timing: Map<string, Scheduled>;
    try {
      timing = schedule(schedLines(all), cal);
    } catch (e) {
      if (e instanceof PlanLoopError) throw new BadRequestException('Các việc trước tạo thành vòng lặp: có việc lại phải chờ chính nó.');
      throw e;
    }
    return { tasks: all, cal, timing, plans: spans(all, timing) };
  }

  /** Recomputes the plan and stores the dates that moved, so every screen and report reads the same dates. */
  async recalc(project: string) {
    const { tasks, plans } = await this.compute(project);
    const moved = tasks.filter((t) => {
      const p = plans.get(t.id)!;
      return day(t.startsOn) !== p.startsOn || day(t.endsOn) !== p.endsOn;
    });
    await this.prisma.$transaction(
      moved.map((t) => {
        const p = plans.get(t.id)!;
        return this.prisma.scheduleTask.update({ where: { id: t.id }, data: { startsOn: p.startsOn ? new Date(p.startsOn) : null, endsOn: p.endsOn ? new Date(p.endsOn) : null } });
      }),
    );
    return moved.length;
  }

  /** The template's usual durations and links for lines that have none; `startsOn` dates every line that waits on nothing. */
  /** The lines of the template the project was made from, or the delivered one. */
  async templateLines(project: string): Promise<TemplateLine[]> {
    const p = await this.prisma.project.findUnique({ where: { code: project }, select: { templateCode: true } });
    const t = await this.prisma.projectTemplate.findUnique({ where: { code: p?.templateCode ?? DEFAULT_TEMPLATE.code } });
    return t ? (t.lines as unknown as TemplateLine[]) : defaultLines();
  }

  async fillStandard(project: string, startsOn: string | null) {
    const tasks = await this.prisma.scheduleTask.findMany({ where: { projectCode: project } });
    const steps = standardSteps(tasks, await this.templateLines(project));
    const parents = new Set(tasks.map((t) => t.parentId).filter(Boolean));
    const changes: Prisma.PrismaPromise<unknown>[] = [];
    for (const t of tasks) {
      const step = steps.get(t.id);
      const links = linksOf(t);
      const next = {
        ...(!parents.has(t.id) && t.duration === null && step && { duration: t.milestone ? 0 : step.days }),
        ...(!links.length && step?.after.length && { links: step.after.map((id) => ({ id, type: 'FS', lag: 0 })) as unknown as Prisma.InputJsonValue }),
      };
      const waitsOnNothing = !links.length && !step?.after.length && !t.parentId;
      const start = startsOn && waitsOnNothing && !t.constraintOn ? { constraintOn: new Date(startsOn) } : {};
      if (Object.keys(next).length || Object.keys(start).length) changes.push(this.prisma.scheduleTask.update({ where: { id: t.id }, data: { ...next, ...start } }));
    }
    await this.prisma.$transaction(changes);
    await this.recalc(project);
  }
}
