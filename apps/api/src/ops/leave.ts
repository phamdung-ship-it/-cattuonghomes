import type { AttendanceRequestKind, PrismaClient } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { day } from '../schedule/schedule.service';
import { dayWeight, leaveEntitlement } from './payroll-engine';

/** NQ-01 Điều 4: at most five unused days move to the next year, and only until 31 March of it. */
export const CARRY_MAX = 5;
export const carryEnd = (year: number) => `${year}-03-31`;
/** NQ-01 Điều 3: grades allowed one day a week from home. */
export const REMOTE_GRADES = ['N3', 'N4', 'N5'];

const LEAVE: AttendanceRequestKind[] = ['ANNUAL_LEAVE', 'PAID_LEAVE', 'UNPAID_LEAVE'];

function* daysFrom(from: string, to: string) {
  for (let d = new Date(`${from}T00:00:00Z`); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) yield d.toISOString().slice(0, 10);
}

/** Working days strictly between the day of filing and the first day asked for. */
export function workingDaysBetween(filed: string, from: string, holidays: ReadonlySet<string>): number {
  let n = 0;
  for (const d of daysFrom(filed, from)) if (d !== filed && d !== from && dayWeight(d, holidays) > 0) n += 1;
  return n;
}

/**
 * What a filing breaks in NQ-01, for the approver to weigh. Never a refusal: attendance stays lenient
 * (meeting 10/11), and a head may still accept a late request for a good reason.
 */
export function noticeFlag(kind: AttendanceRequestKind, from: string, to: string, filed: string, holidays: ReadonlySet<string>): string {
  if (LEAVE.includes(kind)) {
    let length = 0;
    for (const d of daysFrom(from, to)) length += dayWeight(d, holidays) > 0 ? 1 : 0;
    const need = length < 3 ? 3 : 7;
    const gave = workingDaysBetween(filed, from, holidays);
    return gave < need ? `Đăng ký muộn: báo trước ${gave} ngày làm việc, quy định ${need} ngày.` : '';
  }
  if (from >= filed) return '';
  if (kind === 'OVERTIME') return 'Làm thêm giờ đăng ký sau ngày làm, chưa được duyệt trước.';
  if (kind === 'CORRECTION') return 'Quên chấm công báo sau ngày, quy định xác nhận trong ngày.';
  if (kind === 'TRIP') return 'Công tác đăng ký sau khi đi.';
  return '';
}

/** Carried days still counted in `year`: all of them until 31 March, after that only what was taken by then. */
export function carriedFor(carried: number, carriedYear: number | null, year: number, takenByCarryEnd: number, today: string): number {
  if (carriedYear !== year) return 0;
  return today > carryEnd(year) ? Math.min(carried, takenByCarryEnd) : carried;
}

/** Annual leave of one person in a calendar year, split by day so a leave across New Year counts in each year. */
export async function leaveBalance(db: PrismaClient, userId: string, year: number, today = vnDay(new Date())) {
  const [profile, record, rows, holidayRows, fix] = await Promise.all([
    db.payProfile.findUnique({ where: { userId }, select: { grade: true, leaveCarried: true, leaveCarriedYear: true } }),
    db.employeeRecord.findUnique({ where: { userId }, select: { joinedOn: true } }),
    db.attendanceRequest.findMany({ where: { userId, kind: 'ANNUAL_LEAVE', status: { in: ['PENDING', 'APPROVED'] }, fromDay: { lte: new Date(`${year}-12-31`) }, toDay: { gte: new Date(`${year}-01-01`) } } }),
    db.holiday.findMany({ where: { day: { gte: new Date(`${year}-01-01`), lte: new Date(`${year}-12-31`) } }, select: { day: true } }),
    db.leaveAdjustment.findUnique({ where: { userId_year: { userId, year } } }),
  ]);
  const holidays = new Set(holidayRows.map((h) => day(h.day)!));
  let used = 0, early = 0;
  for (const r of rows) {
    for (const d of daysFrom(day(r.fromDay)!, day(r.toDay)!)) {
      if (!d.startsWith(String(year))) continue;
      const n = Math.min(r.half ? 0.5 : 1, dayWeight(d, holidays));
      used += n;
      if (d <= carryEnd(year)) early += n;
    }
  }
  const entitled = leaveEntitlement(profile?.grade ?? 'N3', day(record?.joinedOn ?? null), year);
  const carried = carriedFor(Number(profile?.leaveCarried ?? 0), profile?.leaveCarriedYear ?? null, year, early, today);
  const usedBefore = Number(fix?.usedBefore ?? 0), adjust = Number(fix?.adjust ?? 0);
  return { grade: profile?.grade ?? null, entitled, carried, carryEnd: profile?.leaveCarriedYear === year ? carryEnd(year) : null, used, usedBefore, adjust, adjustReason: fix?.reason ?? '', left: entitled + carried + adjust - used - usedBefore };
}

/** On 1 January: each person's unused leave of last year, up to five days, becomes this year's carry. */
export async function carryLeave(db: PrismaClient, now: Date): Promise<number> {
  const today = vnDay(now);
  const year = Number(today.slice(0, 4));
  const profiles = await db.payProfile.findMany({ where: { OR: [{ leaveCarriedYear: null }, { leaveCarriedYear: { lt: year } }] }, select: { userId: true } });
  for (const p of profiles) {
    const [last, record] = await Promise.all([leaveBalance(db, p.userId, year - 1, `${year - 1}-12-31`), db.employeeRecord.findUnique({ where: { userId: p.userId }, select: { joinedOn: true } })]);
    const joined = day(record?.joinedOn ?? null);
    if (joined && joined > `${year - 1}-12-31`) continue;
    // Labour Code art. 113: a first year earns leave pro rata to the months worked.
    const earned = joined?.startsWith(String(year - 1)) ? (last.entitled * (13 - Number(joined.slice(5, 7)))) / 12 : last.entitled;
    const carry = Math.max(0, Math.min(CARRY_MAX, Math.floor((earned + last.carried + last.adjust - last.used - last.usedBefore) * 2) / 2));
    await db.payProfile.update({ where: { userId: p.userId }, data: { leaveCarried: carry, leaveCarriedYear: year } });
  }
  return profiles.length;
}
