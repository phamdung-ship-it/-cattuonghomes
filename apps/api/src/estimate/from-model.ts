/**
 * The bridge between a BIM read and the mapping-rule engine: the read's elements and a rule set in the engine's shape,
 * then the engine run. Used by «Khối lượng theo công tác» (D4), «Thử trên mô hình» (C8) and «Lập dự toán» from a model (C5).
 */
import { ConflictException, NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../prisma.service';
import { applyRules, sectionArea, type Element, type Rule } from './rule-engine';

const n = (v: unknown) => (v == null ? null : Number(v));

export async function engineRules(prisma: PrismaService, setId: string): Promise<Rule[]> {
  const rules = await prisma.mappingRule.findMany({ where: { setId }, include: { targets: { orderBy: { no: 'asc' } } }, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] });
  return rules.map((r) => ({
    code: r.code, name: r.name, group: r.group || null, kind: r.kind as Rule['kind'], priority: r.priority, exclusionGroup: r.exclusionGroup || null,
    conditions: r.conditions as unknown as Rule['conditions'], measure: r.measure, factor: Number(r.factor), deduct: r.deduct as unknown as Rule['deduct'], fromRules: r.fromRules, inputKey: r.inputKey,
    splitByStorey: r.splitByStorey, targets: r.targets.map((t) => ({ no: t.no, lineKey: t.lineKey, section: t.section || null, workCode: t.workCode || null, workName: t.workName, unit: t.unit, share: Number(t.share) })),
  }));
}

/** A finished read with its element rows; a purged read keeps only its summary and cannot be matched again. */
export async function doneRead(prisma: PrismaService, readId: string) {
  const read = await prisma.bimRead.findUnique({ where: { id: readId }, include: { model: true } });
  if (!read) throw new NotFoundException('Không tìm thấy lần đọc.');
  if (read.status !== 'DONE') throw new ConflictException('Mô hình chưa đọc xong — chưa có bảng khối lượng.');
  if (read.purgedAt || !(await prisma.bimElement.count({ where: { readId }, take: 1 }))) throw new ConflictException('Lần bóc chỉ còn số tổng hợp, chưa lập được dự toán — bấm «Đọc lại» trên trang lần bóc, hoặc «Bóc khối lượng mới» từ tệp IFC trong hồ sơ thiết kế.');
  return read;
}

export async function engineElements(prisma: PrismaService, readId: string): Promise<Element[]> {
  const [rows, types, storeys] = await Promise.all([
    prisma.bimElement.findMany({ where: { readId }, orderBy: { stepId: 'asc' }, omit: { psets: true, qto: true, openings: true } }),
    prisma.bimElementType.findMany({ where: { readId } }),
    prisma.bimStorey.findMany({ where: { readId } }),
  ]);
  const type = new Map(types.map((t) => [t.no, t]));
  const storey = new Map(storeys.map((s) => [s.no, s.name]));
  return rows.map((e) => {
    const t = type.get(e.typeNo);
    const mats = (e.materials as { name: string | null }[]).map((m) => m.name).filter((x): x is string => !!x);
    return {
      stepId: e.stepId, globalId: e.globalId, typeNo: e.typeNo, storeyNo: e.storeyNo, storey: e.storeyNo == null ? null : storey.get(e.storeyNo) ?? null,
      cls: t?.ifcClass ?? '', family: t?.family ?? '', type: t?.typeName ?? '', name: e.name ?? '', materials: mats, thkMm: n(e.mainThicknessMm),
      sectionArea: sectionArea(t?.typeName ?? '', t?.family ?? ''), outsideFrame: e.outsideFrame, zmin: e.zmin, zmax: e.zmax, valid: e.geomValid,
      volume: e.volume, top: e.topArea, bottom: e.bottomArea, side: e.sideArea, dx: e.dx, dy: e.dy, dz: e.dz, xmin: e.xmin, xmax: e.xmax, ymin: e.ymin, ymax: e.ymax,
    };
  });
}

/** Runs a rule set over a read; nothing is written. */
export async function tryOnModel(prisma: PrismaService, readId: string, setId: string, inputs = new Map<string, number>()) {
  await doneRead(prisma, readId);
  const [rules, elements] = await Promise.all([engineRules(prisma, setId), engineElements(prisma, readId)]);
  const out = applyRules({ rules, elements, inputs });
  return { ...out, elements };
}

/** Elements left unmatched, grouped as C6 «Danh sách chờ» shows them: type × storey. */
export function waitingGroups(elements: Element[], state: Map<number, string>) {
  const g = new Map<string, { state: string; cls: string; family: string; type: string; storey: string | null; n: number; volume: number; example: string }>();
  for (const e of elements) {
    const s = state.get(e.stepId) ?? 'WAITING';
    if (s === 'MATCHED') continue;
    const k = `${s}\u0000${e.typeNo}\u0000${e.storey ?? ''}`;
    const x = g.get(k) ?? { state: s, cls: e.cls, family: e.family, type: e.type, storey: e.storey, n: 0, volume: 0, example: e.globalId };
    x.n++;
    x.volume += e.valid ? e.volume ?? 0 : 0;
    g.set(k, x);
  }
  return [...g.values()].sort((a, b) => b.n - a.n);
}
