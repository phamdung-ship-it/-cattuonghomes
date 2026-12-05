import { LEGAL_PHASES } from '../legal-plan/rules';
import { vnDay } from '../positions/positions';
import type { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { phaseLight, type MilestonesService, type MilestoneState } from './milestones.service';
import { isoWeek } from './rules';

const hhmm = (v: string | undefined, fallback: string) => (v && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : fallback);

/** SCR-T1-08: the cut-off (Friday 12:00) and publish deadline (17:00 the same day) of the week starting `monday`, as instants. */
export async function weekClock(ms: MilestonesService, monday: string) {
  const p = await ms.params(monday);
  const weekday = Number(p.get('TS-T1-BCTUAN-CHOT-THU')?.value ?? 5);
  const on = addDays(monday, (weekday >= 1 && weekday <= 7 ? weekday : 5) - 1);
  const at = (t: string) => new Date(`${on}T${t}:00+07:00`);
  return {
    cutoffDay: on,
    cutoff: at(hhmm(p.get('TS-T1-BCTUAN-CHOT-GIO')?.value, '12:00')),
    deadline: at(hhmm(p.get('TS-T1-BCTUAN-PHATHANH-GIO')?.value, '17:00')),
    lookAhead: Number(p.get('TS-T1-BCTUAN-NHIN-TRUOC-NGAY')?.value ?? 14) || 14,
  };
}

export const reportCode = (project: { code: string; shortName: string | null }, monday: string) => `BCT-${(project.shortName || project.code).toUpperCase().replace(/[^A-Z0-9]/g, '')}-${isoWeek(monday).replace('-', '')}`;

const row = (m: MilestoneState) => ({
  id: m.id, code: m.code, defCode: m.defCode, name: m.name, plannedOn: m.plannedOn, forecastOn: m.forecastOn, actualOn: m.actualOn, slip: m.slip,
  status: m.statusLabel, color: m.color, text: m.text, owner: m.owner, proof: m.proof?.label ?? null, reason: '' as string,
});

/**
 * The 11 sections of the customer's weekly report (SCR-T1-08), read from the milestone layer at the cut-off day.
 * Taken once when the report is made and again on «Làm mới số liệu»; frozen when sent.
 */
export async function weekSections(prisma: PrismaService, ms: MilestonesService, project: string, monday: string) {
  const clock = await weekClock(ms, monday);
  const today = vnDay(new Date());
  const on = clock.cutoffDay < today ? clock.cutoffDay : today;
  const from = monday, to = addDays(monday, 6);
  const inWeek = { gte: new Date(from), lte: new Date(to) };
  const [states, steps, stateReports, alerts, lines, wbs] = await Promise.all([
    ms.states(project, on),
    prisma.legalPlanStep.findMany({ where: { projectCode: project }, select: { status: true, planEnd: true, actualEnd: true, actualSubmit: true } }),
    prisma.stateReport.findMany({ where: { projectCode: project, status: { not: 'SENT' }, dueOn: { lte: new Date(addDays(to, clock.lookAhead)) } }, orderBy: { dueOn: 'asc' }, select: { id: true, kind: true, period: true, dueOn: true, status: true } }),
    prisma.alert.findMany({ where: { projectCode: project, level: 'RED', status: { in: ['NEW', 'ACKNOWLEDGED', 'WORKING'] }, rule: { module: 'T1' } }, orderBy: { raisedAt: 'desc' }, include: { rule: { select: { name: true } } } }),
    prisma.milestoneUpdateLine.findMany({ where: { update: { projectCode: project, status: 'APPROVED', appliedAt: { gte: new Date(`${from}T00:00:00+07:00`), lt: new Date(`${addDays(to, 1)}T00:00:00+07:00`) } } }, include: { milestone: { select: { code: true } } } }),
    prisma.wbsVersion.findMany({ where: { projectCode: project, status: 'APPROVED' }, orderBy: { version: 'desc' }, take: 3, select: { code: true, version: true, name: true, decidedAt: true, changeReason: true } }),
  ]);
  const L = states.filter((m) => m.applicable);
  const reason = new Map(lines.filter((l) => l.reason || l.issues).map((l) => [l.milestoneId, [l.reason, l.issues].filter(Boolean).join(' · ')]));
  const withReason = (m: MilestoneState) => ({ ...row(m), reason: reason.get(m.id) ?? m.noForecastReason ?? '' });
  const due = L.filter((m) => m.due && m.plannedOn);
  const onTime = due.filter((m) => m.color === 'GREEN' || (m.color === 'DONE' && (m.slip ?? 0) <= 0));
  const critical = L.filter((m) => m.critical).sort((a, b) => (a.criticalOrder ?? 0) - (b.criticalOrder ?? 0));
  const criticalLate = Math.max(0, ...critical.filter((m) => m.status !== 'DONE').map((m) => m.slip ?? 0));
  const current = LEGAL_PHASES.find((p) => states.some((m) => m.phase === p.code && m.applicable && m.status !== 'DONE'));
  const inPhase = L.filter((m) => m.phase === current?.code && m.due);
  const before = (d: Date | null) => !!d && day(d)! <= on;
  const kpis = [
    { code: 'KPI1', label: 'Mốc đúng hạn', value: due.length ? Math.round((onTime.length / due.length) * 100) : null, unit: '%', note: `${onTime.length}/${due.length} mốc đến kỳ`, missing: 'Chưa có mốc đến kỳ đánh giá' },
    { code: 'KPI2', label: 'Ngày trễ đường găng', value: critical.length ? criticalLate : null, unit: ' ngày', note: `${critical.filter((m) => m.status === 'DONE').length}/${critical.length} mốc găng hoàn thành`, missing: 'Chưa có mốc găng' },
    { code: 'KPI3', label: 'Hồ sơ, nghĩa vụ quá hạn', value: L.filter((m) => m.overdueLegal || m.overdueCommit).length + steps.filter((s) => s.status !== 'DONE' && s.status !== 'SKIPPED' && s.planEnd && day(s.planEnd)! < on).length, unit: '', note: 'Mốc quá hạn luật định, cam kết và bước pháp lý quá hạn', missing: '' },
  ];
  return {
    on, tentative: clock.cutoff.getTime() > Date.now(), cutoffAt: clock.cutoff.toISOString(), deadline: clock.deadline.toISOString(), period: isoWeek(monday), from, to,
    concept: wbs[0] ? `${wbs[0].code} · phiên bản ${wbs[0].version}` : null,
    phases: LEGAL_PHASES.map((p) => ({ code: p.code, name: p.name, light: phaseLight(states.filter((m) => m.phase === p.code)) })),
    kpis,
    completeness: { phase: current ? `${current.code} ${current.name}` : null, value: inPhase.length ? Math.round((inPhase.filter((m) => m.complete).length / inPhase.length) * 100) : null },
    critical: critical.map(withReason),
    completed: L.filter((m) => m.actualOn && m.actualOn >= from && m.actualOn <= to).map(row),
    late: L.filter((m) => m.color === 'RED' || m.color === 'YELLOW').sort((a, b) => (b.slip ?? 0) - (a.slip ?? 0)).map(withReason),
    upcoming: L.filter((m) => m.status !== 'DONE' && (m.forecastOn ?? m.plannedOn) && (m.forecastOn ?? m.plannedOn)! > on && (m.forecastOn ?? m.plannedOn)! <= addDays(on, clock.lookAhead)).sort((a, b) => (a.forecastOn ?? a.plannedOn)!.localeCompare((b.forecastOn ?? b.plannedOn)!)).map(withReason),
    lookAhead: clock.lookAhead,
    filings: {
      waiting: steps.filter((s) => s.status === 'FILED').length,
      overdue: steps.filter((s) => s.status !== 'DONE' && s.status !== 'SKIPPED' && s.planEnd && day(s.planEnd)! < on).length,
      resulted: steps.filter((s) => s.actualEnd && day(s.actualEnd)! >= from && day(s.actualEnd)! <= to).length,
      statutory: stateReports.map((r) => ({ id: r.id, kind: r.kind, period: r.period, dueOn: day(r.dueOn), status: r.status, overdue: day(r.dueOn)! < on })),
    },
    changes: [
      ...lines.filter((l) => (l.before as { forecastOn?: string | null } | null)?.forecastOn !== day(l.forecastOn) && l.forecastOn).map((l) => ({ kind: 'FORECAST', code: l.milestone.code, text: `dự báo ${(l.before as { forecastOn?: string | null } | null)?.forecastOn ?? '—'} → ${day(l.forecastOn)}${l.reason ? ` (${l.reason})` : ''}` })),
      ...wbs.filter((w) => w.decidedAt && before(w.decidedAt) && vnDay(w.decidedAt) >= from).map((w) => ({ kind: 'WBS', code: w.code, text: `duyệt phiên bản ${w.version}${w.changeReason ? `: ${w.changeReason}` : ''}` })),
    ],
    redAlerts: alerts.map((a) => ({ id: a.id, code: a.code, rule: a.ruleCode, ruleName: a.rule.name, content: a.content, status: a.status })),
    lineIssues: lines.filter((l) => l.issues).map((l) => ({ code: l.milestone.code, text: l.issues })),
    missing: L.filter((m) => m.due && m.missing).map((m) => `${m.code} ${m.name}: ${m.missing}`),
  };
}

export type WeekSections = Awaited<ReturnType<typeof weekSections>>;
