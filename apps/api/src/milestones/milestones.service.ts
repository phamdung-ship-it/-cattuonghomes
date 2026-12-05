import { Inject, Injectable } from '@nestjs/common';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { WorkCalendar } from '../schedule/calendar';
import { day } from '../schedule/schedule.service';
import { DEFAULTS, legalDeadline, milestoneState, STATUS_LABEL, type Color, type Thresholds } from './rules';

const num = (v: string | undefined) => (v !== undefined && /^-?\d+$/.test(v) ? Number(v) : null);

/** What every T1 screen and the alert generator read: each milestone of a project with its colour at a day. */
@Injectable()
export class MilestonesService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async calendar() {
    const holidays = await this.prisma.holiday.findMany({ select: { day: true } });
    return new WorkCalendar([1, 2, 3, 4, 5], new Set(holidays.map((h) => day(h.day)!)));
  }

  /** Parameters valid on `on`, by code. */
  async params(on: string) {
    const rows = await this.prisma.parameter.findMany({ where: { OR: [{ validFrom: null }, { validFrom: { lte: new Date(on) } }], AND: [{ OR: [{ validTo: null }, { validTo: { gte: new Date(on) } }] }] } });
    return new Map(rows.map((p) => [p.code, p]));
  }

  async thresholds(on: string): Promise<Thresholds> {
    const p = await this.params(on);
    const v = (c: string, d: number | null) => num(p.get(c)?.value) ?? d;
    return { window: v('TS-T1-CUA-SO-DEN-KY', DEFAULTS.window)!, yellow: v('TS-T1-MOC-VANG-NGAY', DEFAULTS.yellow)!, red: v('TS-T1-MOC-DO-NGAY', DEFAULTS.red)!, soon: v('TS-T1-MOC-SAP-HAN-NGAY', DEFAULTS.soon)!, commitMonths: v('TS-TIENDO-GIAOCDT', null) };
  }

  async states(project: string, on = vnDay(new Date())) {
    const [rows, defs, constraints, t, params, cal, seats] = await Promise.all([
      this.prisma.projectMilestone.findMany({ where: { projectCode: project }, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] }),
      this.prisma.milestoneDef.findMany(),
      this.prisma.milestoneConstraint.findMany({ where: { kind: 'TOI_DA' } }),
      this.thresholds(on), this.params(on), this.calendar(),
      this.prisma.position.findMany({ select: { code: true, title: true } }),
    ]);
    const def = new Map(defs.map((d) => [d.code, d]));
    const seat = new Map(seats.map((s) => [s.code, s.title]));
    const proofs = await this.prisma.projectDocument.findMany({ where: { id: { in: rows.flatMap((r) => (r.proofId ? [r.proofId] : [])) } }, select: { id: true, number: true, code: true, approval: true, issuedOn: true } });
    const proof = new Map(proofs.map((p) => [p.id, p]));
    const byDef = new Map<string, typeof rows>();
    for (const r of rows) byDef.set(r.defCode, [...(byDef.get(r.defCode) ?? []), r]);
    return rows.map((r) => {
      const d = def.get(r.defCode)!;
      let deadline: string | null = null;
      let deadlineRule: string | null = null;
      for (const k of constraints.filter((c) => c.target === r.defCode)) {
        const src = (byDef.get(k.source) ?? []).find((s) => !k.perBatch || s.batch === r.batch);
        if (!src || src.status !== 'DONE') continue;
        const p = params.get(k.params[0] ?? '');
        const due = legalDeadline(day(src.actualOn), num(p?.value), p?.durationUnit ?? null, cal);
        if (due && (!deadline || due < deadline)) [deadline, deadlineRule] = [due, `${k.brRefs} (${k.code})`];
      }
      const prerequisitesOpen = d.prerequisites.some((c) => (byDef.get(c) ?? []).some((x) => x.status !== 'DONE' && x.applicable));
      const s = milestoneState({
        applicable: r.applicable, status: r.status, critical: d.critical, plannedOn: day(r.plannedOn), forecastOn: day(r.forecastOn), actualOn: day(r.actualOn),
        noForecastReason: r.noForecastReason, commitmentOn: day(r.commitmentOn), legalDeadline: deadline, prerequisitesOpen, updated: !!r.lastUpdateAt, proof: !!r.proofId,
      }, on, t);
      const pr = r.proofId ? proof.get(r.proofId) : null;
      return {
        id: r.id, code: r.code, defCode: r.defCode, name: r.displayName, phase: d.phase, critical: d.critical, criticalOrder: d.criticalOrder, batch: r.batch, allowBatches: d.allowBatches,
        gates: d.gates, wbsCode: r.wbsCode, applicable: r.applicable, notApplicableReason: r.notApplicableReason, ownerPosition: r.ownerPosition, owner: r.ownerPosition ? seat.get(r.ownerPosition) ?? r.ownerPosition : null,
        status: r.status, statusLabel: STATUS_LABEL[r.status], plannedOn: day(r.plannedOn), plannedStartOn: day(r.plannedStartOn), forecastOn: day(r.forecastOn), actualStartOn: day(r.actualStartOn), actualOn: day(r.actualOn),
        noForecastReason: r.noForecastReason, commitmentOn: day(r.commitmentOn), commitmentDoc: r.commitmentDoc, deadlineParam: r.deadlineParam, legalDeadline: deadline, legalDeadlineRule: deadlineRule,
        proof: pr ? { id: pr.id, label: pr.number || pr.code, pending: pr.approval !== 'APPROVED', issuedOn: day(pr.issuedOn) } : null,
        reliability: r.reliability, lastUpdateAt: r.lastUpdateAt, staleDays: r.lastUpdateAt ? cal.diff(vnDay(r.lastUpdateAt), on) : null, taskId: r.taskId, sortOrder: r.sortOrder, note: r.note,
        prerequisites: d.prerequisites, prerequisitesOpen, ...s,
      };
    });
  }
}

export type MilestoneState = Awaited<ReturnType<MilestonesService['states']>>[number];

const ORDER: Color[] = ['RED', 'YELLOW', 'NO_DATA', 'GREEN', 'NOT_DUE', 'DONE', 'NOT_APPLICABLE'];
/** A phase light: done when every applicable milestone is, else the worst colour among those due. */
export function phaseLight(ms: Pick<MilestoneState, 'color' | 'applicable'>[]): Color {
  const L = ms.filter((m) => m.applicable);
  if (!L.length) return 'NOT_APPLICABLE';
  if (L.every((m) => m.color === 'DONE')) return 'DONE';
  return L.map((m) => m.color).filter((c) => c !== 'DONE').sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))[0] ?? 'NOT_DUE';
}
