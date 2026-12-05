import { Inject, Injectable } from '@nestjs/common';
import type { Kpi, KpiCycle, KpiReading } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { METRICS, isMetric } from './metrics';
import { scoreOf, seatScore, weightedScore } from './scoring';

/** BOD-01's scorecard is the Khối BSC, graded yearly by the Group (Phụ lục B 5.1), so it has no quarter grade. */
export const UNRATED = new Set(['HOME-BOD-01']);

export interface Seat {
  code: string;
  title: string;
  department: string;
  level: string;
  reportsTo: string | null;
}

export interface SeatScore {
  code: string;
  own: number | null;
  department: number | null;
  score: number | null;
}

@Injectable()
export class KpiService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  seats(): Promise<Seat[]> {
    return this.prisma.position.findMany({ where: { active: true, unit: { inBlock: true } }, orderBy: { sortOrder: 'asc' }, select: { code: true, title: true, department: true, level: true, reportsTo: true } });
  }

  /** Who sits in each seat today; a seat held by several people (project-scoped holdings) names the first. */
  async holders(now = new Date()): Promise<Map<string, { id: string; fullName: string }>> {
    const day = new Date(vnDay(now));
    const rows = await this.prisma.positionHolder.findMany({
      where: { startsOn: { lte: day }, OR: [{ endsOn: null }, { endsOn: { gte: day } }], user: { status: 'ACTIVE' } },
      orderBy: { startsOn: 'asc' },
      select: { positionCode: true, user: { select: { id: true, fullName: true } } },
    });
    const out = new Map<string, { id: string; fullName: string }>();
    for (const r of rows) if (!out.has(r.positionCode)) out.set(r.positionCode, r.user);
    return out;
  }

  /** The seats a reading of this KPI covers: its own seat, every seat of its department, or the whole Khối. */
  scopeOf(kpi: Pick<Kpi, 'level' | 'positionCode' | 'departmentCode'>, seats: Seat[]): string[] | null {
    if (kpi.level === 'POSITION') return kpi.positionCode ? [kpi.positionCode] : [];
    if (kpi.level === 'DEPARTMENT') return seats.filter((s) => s.department === kpi.departmentCode).map((s) => s.code);
    return null;
  }

  /** Takes every automatic reading of the quarter again from the data as it is now. */
  async refresh(cycle: KpiCycle): Promise<number> {
    const seats = await this.seats();
    const kpis = await this.prisma.kpi.findMany({ where: { year: cycle.year, metric: { not: null } } });
    const range = { from: vnDay(cycle.startsOn), to: vnDay(cycle.endsOn) };
    let n = 0;
    for (const kpi of kpis) {
      if (!isMetric(kpi.metric)) continue;
      const actual = await METRICS[kpi.metric]!.read(this.prisma, { seats: this.scopeOf(kpi, seats), ...range });
      const score = scoreOf(kpi.direction, Number(kpi.target), actual);
      await this.prisma.kpiReading.upsert({
        where: { kpiId_cycleCode: { kpiId: kpi.id, cycleCode: cycle.code } },
        create: { kpiId: kpi.id, cycleCode: cycle.code, actual, score, auto: true, scoredAt: new Date() },
        update: { actual, score, auto: true, scoredAt: new Date() },
      });
      n++;
    }
    return n;
  }

  /** Every KPI of the year gets its row in an open quarter, so evidence can be attached before a figure is typed. */
  async ensureReadings(cycle: KpiCycle): Promise<void> {
    if (cycle.status !== 'OPEN' && cycle.status !== 'SCORING') return;
    const kpis = await this.prisma.kpi.findMany({ where: { year: cycle.year, readings: { none: { cycleCode: cycle.code } } }, select: { id: true } });
    if (kpis.length) await this.prisma.kpiReading.createMany({ data: kpis.map((k) => ({ kpiId: k.id, cycleCode: cycle.code })), skipDuplicates: true });
  }

  /** Block, department and seat scores of a quarter from its readings (Phụ lục B 5.1). */
  scores(kpis: Kpi[], readings: KpiReading[], seats: Seat[]) {
    const byKpi = new Map(readings.map((r) => [r.kpiId, r.score === null ? null : Number(r.score)]));
    const mean = (list: Kpi[]) => weightedScore(list.map((k) => ({ weight: Number(k.weight), score: byKpi.get(k.id) ?? null })));
    const block = mean(kpis.filter((k) => k.level === 'BLOCK'));
    const departments = new Map<string, number | null>();
    for (const d of new Set(seats.map((s) => s.department))) departments.set(d, mean(kpis.filter((k) => k.level === 'DEPARTMENT' && k.departmentCode === d)));
    const bySeat: SeatScore[] = seats.map((s) => {
      const own = mean(kpis.filter((k) => k.level === 'POSITION' && k.positionCode === s.code));
      const department = departments.get(s.department) ?? null;
      return { code: s.code, own, department, score: seatScore(s.level === 'L2', own, department) };
    });
    return { block, departments: Object.fromEntries(departments), seats: bySeat };
  }
}
