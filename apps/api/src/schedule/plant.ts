import type { Prisma, PrismaClient } from '../generated/prisma/client';
import type { PrismaService } from '../prisma.service';
import { day, linksOf, type ScheduleService } from './schedule.service';
import { monthEnd, monthStart } from './plan';
import { CONSTRUCTION_OWNER, lotLines, TENDER_OWNER, type TemplateLine, type TemplateLot } from './template';

type Db = PrismaService | PrismaClient;

/** A plan line's month in the plan (1 = T1) for a date. */
export function monthOf(t1: string, date: string): number {
  const [y1, m1] = t1.split('-').map(Number) as [number, number];
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const t1Day = Number(t1.slice(8, 10));
  return (y - y1) * 12 + (m - m1) + (d >= t1Day ? 1 : 0);
}

/**
 * Lays a template down on a project whose plan is empty. A template made from a project carries its lots'
 * own lines, months and links; the delivered one only names the common lines, so each lot of the project
 * brings its tender and start and each building its line, and the usual durations and links follow by name.
 */
export async function plantPlan(db: Db, plans: ScheduleService, project: string, lines: TemplateLine[]) {
  const p = await db.project.findUniqueOrThrow({ where: { code: project }, include: { works: { where: { active: true }, orderBy: { code: 'asc' } }, lots: { orderBy: { sortOrder: 'asc' } } } });
  const t1 = day(p.t1On);
  const seats = new Set((await db.position.findMany({ where: { active: true }, select: { code: true } })).map((s) => s.code));
  const lots = new Set(p.lots.map((l) => l.code));
  const own = lines.some((l) => l.lot);
  const lastDesign = lines.map((l) => l.track).lastIndexOf('DESIGN');
  const lastBuild = lines.map((l) => l.track).lastIndexOf('CONSTRUCTION');
  const cal = await plans.calendar(project);
  const ids = new Map<string, string>();
  let order = 0;

  await db.$transaction(async (tx) => {
    const add = async (data: Omit<Prisma.ScheduleTaskUncheckedCreateInput, 'projectCode' | 'sortOrder'>) => (await tx.scheduleTask.create({ data: { ...data, projectCode: project, sortOrder: order++ }, select: { id: true } })).id;
    for (const [i, l] of lines.entries()) {
      const start = t1 && l.startMonth ? monthStart(t1, l.startMonth) : null;
      const end = t1 && l.endMonth ? monthEnd(t1, l.endMonth) : null;
      const span = start && end && !l.milestone ? Math.max(1, cal.diff(cal.next(start), cal.prev(end)) + 1) : null;
      ids.set(l.key, await add({
        track: l.track, name: l.name, milestone: l.milestone, condition: l.condition,
        ownerPosition: l.owner && seats.has(l.owner) ? l.owner : null,
        lotCode: l.lot && lots.has(l.lot) ? l.lot : null,
        parentId: l.parent ? ids.get(l.parent) ?? null : null,
        code: own && /^[A-Za-z0-9][\w.-]{0,19}$/.test(l.key) ? l.key : null,
        duration: l.milestone ? 0 : l.days ?? span,
        constraintOn: (l.milestone ? end ?? start : start) ? new Date((l.milestone ? end ?? start : start)!) : undefined,
      }));
      if (own) continue;
      if (i === lastDesign) for (const lot of p.lots) await add({ ...lotLines(lot)[0]!, ownerPosition: seats.has(TENDER_OWNER) ? TENDER_OWNER : null });
      if (i === lastBuild) {
        for (const lot of p.lots) await add({ ...lotLines(lot)[1]!, ownerPosition: seats.has(CONSTRUCTION_OWNER) ? CONSTRUCTION_OWNER : null });
        for (const w of p.works) await add({ track: 'CONSTRUCTION', name: w.name, workCode: w.code, ownerPosition: seats.has(CONSTRUCTION_OWNER) ? CONSTRUCTION_OWNER : null });
      }
    }
    // A template from a project keeps its own links; the delivered one gets them by name below.
    if (own) for (const l of lines.filter((x) => x.after.length && ids.has(x.key))) {
      const links = l.after.filter((k) => ids.has(k)).map((k) => ({ id: ids.get(k)!, type: 'FS', lag: 0 }));
      if (links.length) await tx.scheduleTask.update({ where: { id: ids.get(l.key)! }, data: { links } });
    }
  }, { timeout: 120_000 });
  await plans.fillStandard(project, t1);
  return { created: order };
}

/** The lots a template brings, skipping codes the project already has. */
export async function plantLots(db: Db, project: string, lots: TemplateLot[]) {
  const have = new Set((await db.lot.findMany({ where: { projectCode: project }, select: { code: true } })).map((l) => l.code));
  const fresh = lots.filter((l) => !have.has(l.code));
  if (fresh.length) await db.lot.createMany({ data: fresh.map((l, i) => ({ projectCode: project, code: l.code, name: l.name, scope: l.scope ?? '', startMonth: l.startMonth, endMonth: l.endMonth, marks: (l.marks ?? []) as Prisma.InputJsonValue, sortOrder: have.size + i })) });
  return fresh.length;
}

/** A project's plan turned back into a template: what PMO built once is the starting point of the next project. */
export async function snapshot(db: Db, project: string): Promise<{ lines: TemplateLine[]; lots: TemplateLot[]; months: number | null }> {
  const p = await db.project.findUniqueOrThrow({ where: { code: project }, include: { lots: { orderBy: { sortOrder: 'asc' } } } });
  const t1 = day(p.t1On);
  const tasks = await db.scheduleTask.findMany({ where: { projectCode: project }, orderBy: { sortOrder: 'asc' } });
  const used = new Set<string>();
  const keyOf = new Map<string, string>();
  for (const [i, t] of tasks.entries()) {
    let key = t.code && !used.has(t.code) ? t.code : `L${i + 1}`;
    while (used.has(key)) key = `${key}'`;
    used.add(key);
    keyOf.set(t.id, key);
  }
  const lines: TemplateLine[] = tasks.map((t) => {
    const start = day(t.constraintOn ?? t.startsOn), end = day(t.endsOn);
    const atEnd = !!end && t.milestone && t1 !== null && end === monthEnd(t1, monthOf(t1, end));
    return {
      key: keyOf.get(t.id)!, name: t.name, track: t.track, owner: t.ownerPosition, condition: t.condition,
      days: t.milestone ? 0 : t.duration, milestone: t.milestone, lot: t.lotCode, parent: t.parentId ? keyOf.get(t.parentId) ?? null : null,
      startMonth: t1 && start && !atEnd ? monthOf(t1, start) : null,
      endMonth: t1 && end && (!t.milestone || atEnd) ? monthOf(t1, end) : null,
      after: linksOf(t).map((k) => keyOf.get(k.id)).filter((k): k is string => !!k),
    };
  });
  return { lines, lots: p.lots.map((l) => ({ code: l.code, name: l.name, scope: l.scope, startMonth: l.startMonth, endMonth: l.endMonth, marks: l.marks as TemplateLot['marks'] })), months: p.months };
}
