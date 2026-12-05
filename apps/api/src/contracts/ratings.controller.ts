import { BadRequestException, Body, ConflictException, Controller, Get, Inject, Post, Query, Req } from '@nestjs/common';
import { body, fold, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, Length, Matches } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { fiscalQuarterOf, fiscalYearOf } from '../finance/rules';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';

const PERIOD = /^(\d{4})-Q([1-4])$/;

class ConfirmDto {
  @IsString() @Length(1, 20) projectCode!: string;
  @Matches(PERIOD) period!: string;
  @Transform(trim) @IsString() @Length(1, 300) contractor!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}

export interface RatingFigures { slipDays: number; ncrs: number; severe: number; lateFixes: number; safety: number }

/**
 * HD-07, out of 100: schedule 40 (one point per three days behind the baseline), quality 30 (five per
 * nonconformity, ten for a severe one), fixing 15 (three per nonconformity closed late or still open past due),
 * safety 15 (five per incident). The weights are ours until the Khối sets its own.
 */
export function ratingScore(f: RatingFigures) {
  const points = {
    schedule: Math.max(0, 40 - Math.floor(f.slipDays / 3)),
    quality: Math.max(0, 30 - 5 * (f.ncrs - f.severe) - 10 * f.severe),
    fixing: Math.max(0, 15 - 3 * f.lateFixes),
    safety: Math.max(0, 15 - 5 * f.safety),
  };
  const score = points.schedule + points.quality + points.fixing + points.safety;
  return { points, score, grade: score >= 85 ? 'Tốt' : score >= 70 ? 'Khá' : score >= 50 ? 'Trung bình' : 'Kém' };
}

/** A fiscal quarter's first and last day: quarter 1 is April to June. */
export function periodRange(period: string): [string, string] {
  const m = PERIOD.exec(period);
  if (!m) throw new BadRequestException('Kỳ đánh giá dạng 2026-Q3.');
  const y = Number(m[1]), q = Number(m[2]);
  return [new Date(Date.UTC(y, 3 * q, 1)).toISOString().slice(0, 10), new Date(Date.UTC(y, 3 * q + 3, 0)).toISOString().slice(0, 10)];
}

const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/** HD-07: each construction contractor's quarter scored from the record; HOME-PMO-04 confirms it. */
@Controller('contractor-ratings')
export class RatingsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Need('pm.contracts.view')
  async list(@Query('project') project: string, @Query('period') period?: string) {
    const today = vnDay(new Date());
    const p = period || `${fiscalYearOf(today)}-Q${fiscalQuarterOf(today)}`;
    const [from, to] = periodRange(p);
    const until = to < today ? to : today;
    const [contracts, confirmed, baseline, tasks, ncrs] = await Promise.all([
      this.prisma.contract.findMany({ where: { projectCode: project ?? '', kind: 'CONSTRUCTION', lotCode: { not: null }, status: { not: 'DRAFT' } }, select: { contractor: true, lotCode: true } }),
      this.prisma.contractorRating.findMany({ where: { projectCode: project ?? '', period: p } }),
      this.prisma.planBaseline.findFirst({ where: { projectCode: project ?? '' }, orderBy: { version: 'desc' }, select: { tasks: true } }),
      this.prisma.scheduleTask.findMany({ where: { projectCode: project ?? '', lotCode: { not: null }, milestone: false, children: { none: {} } }, select: { id: true, lotCode: true, endsOn: true, actualFinish: true } }),
      this.prisma.inspection.findMany({ where: { projectCode: project ?? '', ncrNumber: { not: null }, checkedAt: { gte: new Date(from), lt: new Date(Date.parse(to) + 86_400_000) } }, select: { lotCode: true, ncrSevere: true, ncrDue: true, ncrClosedAt: true } }),
    ]);
    const planned = new Map(((baseline?.tasks ?? []) as { id: string; endsOn: string | null }[]).map((t) => [t.id, t.endsOn]));
    const safety = await this.safetyByLot(project ?? '', from, to);
    const byContractor = new Map<string, { contractor: string; lots: Set<string> }>();
    for (const c of contracts) {
      const k = fold(c.contractor);
      if (!byContractor.has(k)) byContractor.set(k, { contractor: c.contractor, lots: new Set() });
      byContractor.get(k)!.lots.add(c.lotCode!);
    }
    const rows = [...byContractor.values()].map(({ contractor, lots }) => {
      // The worst late finish among the lot's lines due this quarter, against the newest baseline.
      const slipDays = Math.max(0, ...tasks.filter((t) => lots.has(t.lotCode!)).map((t) => {
        const end = planned.get(t.id) ?? day(t.endsOn);
        if (!end || end < from || end > to) return 0;
        const done = day(t.actualFinish) ?? (until > end ? until : null);
        return done ? days(end, done) : 0;
      }));
      const mine = ncrs.filter((n) => lots.has(n.lotCode));
      const lateFixes = mine.filter((n) => n.ncrDue && (n.ncrClosedAt ? vnDay(n.ncrClosedAt) > day(n.ncrDue)! : until > day(n.ncrDue)!)).length;
      const figures: RatingFigures = { slipDays, ncrs: mine.length, severe: mine.filter((n) => n.ncrSevere).length, lateFixes, safety: [...lots].reduce((s, l) => s + (safety.get(l) ?? 0), 0) };
      const saved = confirmed.find((r) => fold(r.contractor) === fold(contractor));
      return { contractor, lots: [...lots].sort(), figures, ...ratingScore(figures), confirmed: saved ? { score: saved.score, grade: saved.grade, at: saved.confirmedAt, note: saved.note, figures: saved.figures } : null };
    });
    return { period: p, from, to, rows: rows.sort((a, b) => a.score - b.score) };
  }

  /** Frozen as scored now, so a later fix to the record does not rewrite a confirmed quarter. */
  @Post('confirm')
  @Need('pm.contracts')
  async confirm(@Body(body(ConfirmDto)) dto: ConfirmDto, @Req() req: AuthedRequest) {
    const row = (await this.list(dto.projectCode, dto.period)).rows.find((r) => fold(r.contractor) === fold(dto.contractor));
    if (!row) throw new BadRequestException('Nhà thầu không có hợp đồng thi công trong dự án.');
    if (row.confirmed) throw new ConflictException('Quý này đã xác nhận cho nhà thầu này.');
    return this.prisma.contractorRating.create({
      data: { projectCode: dto.projectCode, contractor: row.contractor, period: dto.period, figures: { ...row.figures, points: row.points }, score: row.score, grade: row.grade, note: dto.note ?? '', confirmedById: req.auth.sub },
    });
  }

  /** Safety incidents (CL-07) per lot in the quarter. */
  private async safetyByLot(project: string, from: string, to: string): Promise<Map<string, number>> {
    const rows = await this.prisma.safetyIncident.groupBy({ by: ['lotCode'], where: { projectCode: project, occurredOn: { gte: new Date(from), lte: new Date(to) } }, _count: true });
    return new Map(rows.map((r) => [r.lotCode, r._count]));
  }
}
