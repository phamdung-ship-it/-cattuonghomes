import { BadRequestException } from '@nestjs/common';
import { periodRange } from '../contracts/ratings.controller';
import { addMonths, fiscalQuarterOf, fiscalYearOf } from '../finance/rules';
import type { PrismaClient, StaffReportKind } from '../generated/prisma/client';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { verdictOf } from './competency';

/** Phụ lục F: BC-M-04 by the 5th, BC-Q-05 by the 15th of the month after; BC-Y-03 by 31 March. */
export const STAFF_REPORT_DAY = { MONTH: 5, QUARTER: 15 } as const;
/** Phụ lục A: succession is planned for the Khối director and the heads (levels L1, L2). */
export const KEY_LEVELS = ['L1', 'L2'];
export const READINESS_LABEL = { NOW: 'Sẵn sàng ngay', ONE_YEAR: 'Trong 1 năm', TWO_YEARS: 'Trong 2 năm' } as const;
const CERT_NOTICE_DAYS = 90;

/** «2026-11», fiscal «2026-Q3», or «2027» — the competency round of 2027, over the fiscal year that ends 31/03/2027. */
export function staffRange(kind: StaffReportKind, period: string): [string, string] {
  if (kind === 'QUARTER') return periodRange(period);
  if (kind === 'YEAR') {
    if (!/^\d{4}$/.test(period)) throw new BadRequestException('Kỳ báo cáo năm dạng 2027.');
    return [`${Number(period) - 1}-04-01`, `${period}-03-31`];
  }
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new BadRequestException('Kỳ báo cáo tháng dạng 2026-11.');
  return [`${period}-01`, addDays(`${addMonths(period, 1)}-01`, -1)];
}

export function staffDue(kind: StaffReportKind, period: string): string {
  if (kind === 'YEAR') return `${period}-03-31`;
  return `${addMonths(staffRange(kind, period)[1].slice(0, 7), 1)}-${String(STAFF_REPORT_DAY[kind]).padStart(2, '0')}`;
}

/** The period whose report is being written on `today`: last month, last fiscal quarter, or this year's round. */
export function lastStaffPeriod(kind: StaffReportKind, today: string): string {
  const prev = addMonths(today.slice(0, 7), -1);
  if (kind === 'MONTH') return prev;
  if (kind === 'QUARTER') return `${fiscalYearOf(prev)}-Q${fiscalQuarterOf(prev)}`;
  return today.slice(5, 7) >= '03' ? today.slice(0, 4) : String(Number(today.slice(0, 4)) - 1);
}

const n = (v: { toString(): string } | null | undefined) => Number(v ?? 0);

/** The figures of BC-M-04, BC-Q-05 or BC-Y-03 as the books stand; frozen into the report when ADM-01 approves it. */
export async function staffFigures(db: PrismaClient, kind: StaffReportKind, period: string) {
  const [from, to] = staffRange(kind, period);
  const range = { gte: new Date(from), lte: new Date(to) };
  const months: string[] = [];
  for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = addMonths(m, 1)) months.push(m);
  const [positions, holders, joined, left, hiring, hired, trainings, payslips] = await Promise.all([
    db.position.findMany({ where: { active: true, unit: { inBlock: true } }, orderBy: { sortOrder: 'asc' }, select: { code: true, title: true, level: true } }),
    db.positionHolder.findMany({ where: { projectCode: null, startsOn: { lte: new Date(to) }, OR: [{ endsOn: null }, { endsOn: { gte: new Date(to) } }] }, select: { positionCode: true, userId: true } }),
    db.employeeRecord.findMany({ where: { joinedOn: range }, select: { userId: true, joinedOn: true } }),
    db.employeeRecord.findMany({ where: { leftOn: range }, select: { userId: true, leftOn: true, leaveReason: true } }),
    db.hiringRequest.findMany({ where: { state: 'APPROVED' }, select: { code: true, positionCode: true, headcount: true, neededBy: true } }),
    db.candidate.count({ where: { stage: 'HIRED', startOn: range } }),
    db.training.findMany({ where: { toDay: range, approved: true }, select: { hours: true, cost: true } }),
    db.payslip.findMany({ where: { month: { in: months } }, select: { month: true, gross: true } }),
  ]);
  const ids = [...new Set([...holders.map((h) => h.userId), ...joined.map((j) => j.userId), ...left.map((l) => l.userId)])];
  const names = new Map((await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
  const title = new Map(positions.map((p) => [p.code, p.title]));
  const filled = new Set(holders.map((h) => h.positionCode));
  const seatOf = new Map(holders.map((h) => [h.userId, title.get(h.positionCode) ?? h.positionCode]));

  const base = {
    kind, period, from, to,
    headcount: { seats: positions.length, filled: positions.filter((p) => filled.has(p.code)).length, people: new Set(holders.map((h) => h.userId)).size, vacant: positions.filter((p) => !filled.has(p.code)).map((p) => p.title) },
    movement: {
      joined: joined.map((j) => ({ name: names.get(j.userId) ?? '', seat: seatOf.get(j.userId) ?? '', on: day(j.joinedOn)! })),
      left: left.map((l) => ({ name: names.get(l.userId) ?? '', reason: l.leaveReason, on: day(l.leftOn)! })),
    },
    hiring: { open: hiring.reduce((s, h) => s + h.headcount, 0), late: hiring.filter((h) => day(h.neededBy)! < to).map((h) => `${h.code} · ${title.get(h.positionCode) ?? h.positionCode}`), hired },
    training: { courses: trainings.length, hours: trainings.reduce((s, t) => s + n(t.hours), 0), cost: trainings.reduce((s, t) => s + n(t.cost), 0) },
    payroll: { gross: payslips.reduce((s, p) => s + n(p.gross), 0), months: new Set(payslips.map((p) => p.month)).size, of: months.length },
  };

  if (kind === 'MONTH') {
    const [sheets, flagged, remote, purchases, assets] = await Promise.all([
      db.timesheet.findMany({ where: { month: period } }),
      db.attendanceRequest.findMany({ where: { fromDay: range, flag: { not: '' }, status: { in: ['PENDING', 'APPROVED'] } }, select: { userId: true, flag: true } }),
      db.attendanceRequest.count({ where: { kind: 'REMOTE', fromDay: range, status: 'APPROVED' } }),
      db.purchase.findMany({ where: { orderedOn: range }, select: { orderAmount: true } }),
      db.asset.groupBy({ by: ['state'], _count: true }),
    ]);
    const sum = (f: (t: (typeof sheets)[number]) => unknown) => sheets.reduce((s, t) => s + n(f(t) as never), 0);
    return {
      ...base,
      attendance: {
        people: sheets.length, worked: sum((t) => t.worked), trip: sum((t) => t.trip), paidLeave: sum((t) => t.paidLeave), unpaidLeave: sum((t) => t.unpaidLeave), missing: sum((t) => t.missing),
        overtime: sum((t) => t.otWeekday) + sum((t) => t.otWeekend) + sum((t) => t.otHoliday), offSite: sum((t) => t.offSite), remote,
      },
      breaches: flagged.map((f) => ({ name: names.get(f.userId) ?? '', what: f.flag })),
      admin: { purchases: purchases.length, purchaseCost: purchases.reduce((s, p) => s + n(p.orderAmount), 0) },
      assets: Object.fromEntries(assets.map((a) => [a.state, a._count])),
    };
  }

  const [goals, certs, successors] = await Promise.all([
    db.idpGoal.findMany({ where: { dueOn: range }, select: { doneOn: true } }),
    db.certificate.findMany({ where: { expiresOn: { lte: new Date(addDays(to, CERT_NOTICE_DAYS)) } }, select: { userId: true, name: true, expiresOn: true, required: true } }),
    db.successionCandidate.findMany({ select: { positionCode: true, userId: true, readiness: true } }),
  ]);
  const extra = [...new Set([...certs.map((c) => c.userId), ...successors.map((s) => s.userId)])].filter((id) => !names.has(id));
  for (const u of await db.user.findMany({ where: { id: { in: extra } }, select: { id: true, fullName: true } })) names.set(u.id, u.fullName);
  const keySeats = positions.filter((p) => KEY_LEVELS.includes(p.level)).map((p) => {
    const mine = successors.filter((s) => s.positionCode === p.code);
    return { seat: p.title, holder: holders.filter((h) => h.positionCode === p.code).map((h) => names.get(h.userId) ?? '').join(', '), candidates: mine.map((s) => ({ name: names.get(s.userId) ?? '', readiness: READINESS_LABEL[s.readiness] })), readyNow: mine.filter((s) => s.readiness === 'NOW').length };
  });
  const quarter = {
    ...base,
    idp: { due: goals.length, done: goals.filter((g) => g.doneOn && day(g.doneOn)! <= to).length },
    certificates: certs.map((c) => ({ name: names.get(c.userId) ?? '', certificate: c.name, expiresOn: day(c.expiresOn)!, expired: day(c.expiresOn)! < to, required: c.required })),
    succession: { seats: keySeats.length, covered: keySeats.filter((s) => s.candidates.length).length, readyNow: keySeats.filter((s) => s.readyNow).length, rows: keySeats },
  };
  if (kind === 'QUARTER') return quarter;

  const year = Number(period);
  const reviews = await db.competencyReview.findMany({ where: { year }, select: { userId: true, positionCode: true, state: true, score: true } });
  for (const u of await db.user.findMany({ where: { id: { in: reviews.map((r) => r.userId).filter((id) => !names.has(id)) } }, select: { id: true, fullName: true } })) names.set(u.id, u.fullName);
  const rated = reviews.map((r) => {
    const score = r.score === null ? null : Number(r.score);
    return { name: names.get(r.userId) ?? '', seat: title.get(r.positionCode) ?? r.positionCode, done: r.state === 'DONE', score, verdict: verdictOf(score)?.label ?? null };
  });
  return {
    ...quarter,
    competency: {
      reviewed: rated.length, done: rated.filter((r) => r.done).length,
      promote: rated.filter((r) => (r.score ?? 0) >= 100).length, develop: rated.filter((r) => r.score !== null && r.score >= 85 && r.score < 100).length, improve: rated.filter((r) => r.score !== null && r.score < 85).length,
      rows: rated.sort((a, b) => (b.score ?? -1) - (a.score ?? -1)),
    },
  };
}

export type StaffFigures = Awaited<ReturnType<typeof staffFigures>>;
