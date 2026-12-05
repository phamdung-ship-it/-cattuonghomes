import { NotFoundException } from '@nestjs/common';
import { doneRead, engineElements, engineRules } from '../estimate/from-model';
import { applyRules } from '../estimate/rule-engine';
import type { PrismaService } from '../prisma.service';
import { buildExplanation, DEFAULT_THRESHOLD_PCT, type ElementLayout, type GridAxis, type Opening } from './explain-core';

/**
 * D4 «Diễn giải» of a read under a rule set, computed on demand (nothing stored). Without `lineKey`: the summary and every
 * work without its rows; with it: that one work (the engine line `key`) with its rows.
 */
export async function explain(prisma: PrismaService, readId: string, ruleSetId: string, lineKey: string | undefined) {
  const read = await doneRead(prisma, readId);
  const [rules, elements, extra, storeys] = await Promise.all([
    engineRules(prisma, ruleSetId),
    engineElements(prisma, readId),
    prisma.bimElement.findMany({ where: { readId }, select: { stepId: true, revitId: true, openingsArea: true, axis: true, openings: true } }),
    prisma.bimStorey.findMany({ where: { readId }, select: { name: true, elevation: true } }),
  ]);
  const byStep = new Map(extra.map((x) => [x.stepId, x]));
  const layout = new Map<number, ElementLayout>();
  for (const x of extra) if (x.axis.length || x.openings) layout.set(x.stepId, { axis: x.axis.length ? x.axis : null, ops: (x.openings as Opening[] | null) ?? null });
  const els = elements.map((e) => ({ ...e, revitId: byStep.get(e.stepId)?.revitId ?? null, openingsArea: byStep.get(e.stepId)?.openingsArea ?? null }));
  const inputs = new Map<string, number>();
  const applied = applyRules({ rules, elements: els, inputs });
  const out = buildExplanation({
    applied, rules, elements: els, inputs, layout, grids: read.grids as unknown as GridAxis[], storeys,
    thresholdPct: Number(process.env.BIM_EXPLAIN_THRESHOLD_PCT) || DEFAULT_THRESHOLD_PCT,
  });
  if (!lineKey) return { summary: out.summary, works: out.works.map(({ rows, ...w }) => ({ ...w, nRows: rows.length })) };
  const work = out.works.find((w) => w.key === lineKey);
  if (!work) throw new NotFoundException('Không tìm thấy công tác trong kết quả ghép.');
  return { summary: out.summary, work };
}
