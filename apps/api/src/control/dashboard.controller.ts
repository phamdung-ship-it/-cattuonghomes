import { BadRequestException, Controller, Get, Inject, Query } from '@nestjs/common';
import { Need } from '../access/need';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { onTime } from './actions.controller';
import { isStale, staleSince } from './anomalies.controller';
import { actionLate, daysLate, isHigh, ON_TIME_TARGET, reportDue, scoreOf, seatTitles } from './common';
import { RULES, type Rule } from './rules';

type Kind = 'MONTH' | 'QUARTER' | 'YEAR';
/** VN midnight of a `YYYY-MM-DD`, for timestamps. */
const at = (d: string) => new Date(`${d}T00:00:00+07:00`);

/** The first and last day of the period holding `period` (`YYYY-MM`, `YYYY-Qn`, `YYYY`), and the one before. */
export function periodOf(kind: Kind, period: string): { from: string; to: string; prev: string } {
  const y = Number(period.slice(0, 4));
  if (kind === 'YEAR') return { from: `${y}-01-01`, to: `${y}-12-31`, prev: String(y - 1) };
  if (kind === 'QUARTER') {
    const q = Number(period.slice(6, 7));
    const m = (q - 1) * 3 + 1;
    const from = `${y}-${String(m).padStart(2, '0')}-01`;
    const to = addDays(m + 3 > 12 ? `${y + 1}-01-01` : `${y}-${String(m + 3).padStart(2, '0')}-01`, -1);
    return { from, to, prev: q === 1 ? `${y - 1}-Q4` : `${y}-Q${q - 1}` };
  }
  const m = Number(period.slice(5, 7));
  const from = `${y}-${String(m).padStart(2, '0')}-01`;
  const to = addDays(m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`, -1);
  return { from, to, prev: m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}` };
}

/** The period a report is due for: last month (day 10), last quarter (day 15), last year (15 January). */
export function lastPeriod(kind: Kind, today: string): string {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  if (kind === 'YEAR') return String(y - 1);
  if (kind === 'QUARTER') {
    const q = Math.ceil(m / 3);
    return q === 1 ? `${y - 1}-Q4` : `${y}-Q${q - 1}`;
  }
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

const VALID: Record<Kind, RegExp> = { MONTH: /^\d{4}-(0[1-9]|1[0-2])$/, QUARTER: /^\d{4}-Q[1-4]$/, YEAR: /^\d{4}$/ };

/**
 * «Trang KSNB» (Phụ lục F §4.1) and the reports BC-M-06 (month, day 10), BC-Q-03 (quarter, day 15) and BC-Y-04 (year,
 * 15 January): alerts, checks and findings, recommendations, risks; each report beside the period before.
 */
@Controller('control')
@Need('ic.view')
export class ControlDashboardController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get('dashboard')
  async dashboard() {
    const now = new Date();
    const today = vnDay(now);
    const month = periodOf('MONTH', today.slice(0, 7));
    // Six months back, oldest first, so each KPI shows its direction; the current month runs to today.
    const months = [month];
    while (months.length < 6) months.unshift(periodOf('MONTH', months[0]!.prev));
    const [alerts, actions, risks, titles, due, checks, ...history] = await Promise.all([
      this.prisma.controlAnomaly.findMany({ where: { status: { in: ['NEW', 'CHECKING'] } }, orderBy: { detectedAt: 'asc' }, take: 200 }),
      this.prisma.controlAction.findMany({ where: { status: { in: ['OPEN', 'DONE'] } }, include: { check: { select: { id: true, code: true } } }, orderBy: { dueOn: 'asc' } }),
      this.prisma.risk.findMany({ where: { status: 'OPEN' } }),
      seatTitles(this.prisma),
      this.prisma.controlAction.findMany({ where: { dueOn: { gte: new Date(month.from), lte: new Date(today) } }, select: { dueOn: true, doneAt: true } }),
      this.prisma.controlCheck.count({ where: { status: { in: ['NOTIFIED', 'FIELDWORK', 'DRAFT_REPORT'] } } }),
      ...months.map((m) => this.figures(m.from, m.to < today ? m.to : today)),
    ]);
    const lateActions = actions.filter((a) => actionLate(a, today));
    const high = risks.filter(isHigh);
    const rate = onTime(due);
    return {
      kpi: {
        onTime: rate, onTimeYellow: rate.rate !== null && rate.rate < ON_TIME_TARGET,
        staleAlerts: alerts.filter((a) => isStale(a, now)).length, openAlerts: alerts.length,
        openActions: actions.filter((a) => a.status === 'OPEN').length, toVerify: actions.filter((a) => a.status === 'DONE').length, lateActions: lateActions.length,
        highRisks: high.length, highNoMeasure: high.filter((r) => !r.measure.trim()).length, unreported: risks.filter((r) => reportDue(r)).length,
        runningChecks: checks,
      },
      trend: history.map((f, i) => ({ month: months[i]!.from.slice(0, 7), detected: f.alerts.detected, violations: f.alerts.violations, findings: f.findings.total, actions: f.actions.created, onTimeRate: f.actions.rate })),
      alerts: alerts.slice(0, 10).map((a) => ({ id: a.id, title: a.title, rule: RULES[a.rule as Rule] ?? a.rule, detectedAt: a.detectedAt, stale: a.detectedAt < staleSince(now) })),
      actions: lateActions.slice(0, 10).map((a) => ({ id: a.id, content: a.content, owner: titles.get(a.ownerSeat) ?? a.ownerSeat, check: a.check.code, daysLate: daysLate(a.dueOn, today) })),
      risks: high
        .map((r) => ({ id: r.id, title: r.title, score: scoreOf(r), owner: r.ownerPosition ? titles.get(r.ownerPosition) ?? r.ownerPosition : null, noMeasure: !r.measure.trim(), reportDue: reportDue(r), reportLate: !!reportDue(r) && reportDue(r)! < today }))
        .sort((a, b) => (b.score ?? 16) - (a.score ?? 16))
        .slice(0, 10),
    };
  }

  @Get('reports')
  async report(@Query('kind') kindRaw?: string, @Query('period') periodRaw?: string) {
    const kind = (['MONTH', 'QUARTER', 'YEAR'].includes(kindRaw ?? '') ? kindRaw : 'MONTH') as Kind;
    const period = periodRaw || lastPeriod(kind, vnDay(new Date()));
    if (!VALID[kind].test(period)) throw new BadRequestException('Kỳ báo cáo không hợp lệ.');
    const cur = periodOf(kind, period);
    const before = periodOf(kind, cur.prev);
    const [now, prev, titles] = await Promise.all([this.figures(cur.from, cur.to), this.figures(before.from, before.to), seatTitles(this.prisma)]);
    const risks = (await this.prisma.risk.findMany({ where: { status: 'OPEN' }, orderBy: { createdAt: 'asc' } })).filter(isHigh);
    const year = Number(cur.to.slice(0, 4));
    const [plan, items, nextPlan, nextItems] = await Promise.all([
      this.prisma.controlPlan.findUnique({ where: { year } }),
      this.prisma.controlItem.findMany({ where: { year }, include: { checks: { select: { status: true } } } }),
      this.prisma.controlPlan.findUnique({ where: { year: year + 1 } }),
      this.prisma.controlItem.count({ where: { year: year + 1 } }),
    ]);
    const outstanding = await this.prisma.controlAction.findMany({ where: { status: { in: ['OPEN', 'DONE'] }, createdAt: { lt: at(addDays(cur.to, 1)) } }, include: { check: { select: { code: true } } }, orderBy: { dueOn: 'asc' }, take: 100 });
    return {
      kind, period, prevPeriod: cur.prev, from: cur.from, to: cur.to, now, before: prev,
      highRisks: risks.map((r) => ({ id: r.id, title: r.title, score: scoreOf(r), measure: r.measure, owner: r.ownerPosition ? titles.get(r.ownerPosition) ?? r.ownerPosition : null, reported: !!r.reportedAt })),
      outstanding: outstanding.map((a) => ({ id: a.id, content: a.content, check: a.check.code, owner: titles.get(a.ownerSeat) ?? a.ownerSeat, dueOn: a.dueOn, status: a.status, late: actionLate(a, cur.to) })),
      plan: { year, status: plan?.status ?? null, items: items.length, done: items.filter((i) => i.checks.some((c) => c.status === 'CONCLUDED')).length },
      nextPlan: { year: year + 1, status: nextPlan?.status ?? null, items: nextItems },
    };
  }

  /** What happened between two VN days, inclusive. */
  private async figures(from: string, to: string) {
    const window = { gte: at(from), lt: at(addDays(to, 1)) };
    const [detected, concluded, checks, findings, created, due, newRisks] = await Promise.all([
      this.prisma.controlAnomaly.findMany({ where: { detectedAt: window }, select: { rule: true } }),
      this.prisma.controlAnomaly.findMany({ where: { concludedAt: window }, select: { status: true } }),
      this.prisma.controlCheck.findMany({ where: { concludedAt: window }, select: { id: true, code: true, title: true, material: true } }),
      this.prisma.controlFinding.findMany({ where: { createdAt: window }, select: { severity: true } }),
      this.prisma.controlAction.count({ where: { createdAt: window } }),
      this.prisma.controlAction.findMany({ where: { dueOn: { gte: new Date(from), lte: new Date(to) } }, select: { dueOn: true, doneAt: true } }),
      this.prisma.risk.findMany({ where: { createdAt: window }, select: { likelihood: true, severity: true, level: true } }),
    ]);
    const byRule = Object.entries(RULES).map(([rule, label]) => ({ rule, label, count: detected.filter((d) => d.rule === rule).length })).filter((r) => r.count);
    return {
      alerts: { detected: detected.length, byRule, cleared: concluded.filter((c) => c.status === 'CLEARED').length, violations: concluded.filter((c) => c.status === 'VIOLATION').length },
      checks: { concluded: checks.length, material: checks.filter((c) => c.material).length, list: checks },
      findings: { total: findings.length, high: findings.filter((f) => f.severity === 'HIGH').length, medium: findings.filter((f) => f.severity === 'MEDIUM').length, low: findings.filter((f) => f.severity === 'LOW').length },
      actions: { created, ...onTime(due) },
      risks: { created: newRisks.length, high: newRisks.filter(isHigh).length },
    };
  }
}
