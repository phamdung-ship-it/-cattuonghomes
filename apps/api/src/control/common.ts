import type { Risk, RiskLevel } from '../generated/prisma/client';
import type { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import type { PrismaService } from '../prisma.service';
import { addDays, daysBetween } from '../schedule/plan';

export const IC_SEAT = 'HOME-IC-01';
export const BOD_SEAT = 'HOME-BOD-01';
/** QT-KS-02 step 4: a risk of 16 points or more goes to the group within 2 days. */
export const HIGH_SCORE = 16;
export const REPORT_DAYS = 2;
/** QT-KS-01: notice 5 days ahead, unit feedback within 5 days, the official conclusion within 15 days of fieldwork. */
export const NOTICE_DAYS = 5;
export const FEEDBACK_DAYS = 5;
export const CONCLUDE_DAYS = 15;
/** Phụ lục F: an automatic alert without a conclusion after 3 days turns the KPI yellow. */
export const STALE_ALERT_DAYS = 3;
/** Phụ lục F: recommendations closed on time under 90 % is yellow. */
export const ON_TIME_TARGET = 90;
/** A recommendation this many days late goes to BOD-01 (spec 5.4 escalates after three days). */
export const ESCALATE_DAYS = 3;

export const CATEGORIES = ['STRATEGY', 'LEGAL', 'FINANCE', 'PROJECT', 'OPERATIONS', 'TECHNOLOGY', 'PEOPLE', 'FRAUD'] as const;

type Scored = Pick<Risk, 'likelihood' | 'severity' | 'level'>;
export const scoreOf = (r: Pick<Risk, 'likelihood' | 'severity'>) => (r.likelihood && r.severity ? r.likelihood * r.severity : null);
export const levelOfScore = (s: number): RiskLevel => (s >= HIGH_SCORE ? 'HIGH' : s >= 9 ? 'MEDIUM' : 'LOW');
/** A project risk entered before scoring keeps the level it was given. */
export const isHigh = (r: Scored) => {
  const s = scoreOf(r);
  return s === null ? r.level === 'HIGH' : s >= HIGH_SCORE;
};

/** `YYYY-MM-DD` of the day the group report is due, or null when the risk is not high or already reported. */
export const reportDue = (r: Pick<Risk, 'highSince' | 'reportedAt' | 'status'>) => (r.highSince && !r.reportedAt && r.status === 'OPEN' ? addDays(vnDay(r.highSince), REPORT_DAYS) : null);

/**
 * QT-KS-02 step 4: a risk that has just become high (16 points or more, or entered as high) is dated and BOD-01 and
 * IC-01 hear of it at once; it stays flagged until BOD-01's report to the group is recorded.
 */
export async function flagHigh(db: PrismaService, notifications: NotificationsService, before: Scored | null, after: Risk, now = new Date()) {
  const high = isHigh(after) && after.status === 'OPEN';
  if (high && !after.highSince) {
    const saved = await db.risk.update({ where: { id: after.id }, data: { highSince: now } });
    if (!before || !isHigh(before)) {
      const s = scoreOf(after);
      await notifications.notify([...(await notifications.holdersOf(BOD_SEAT, now)), ...(await notifications.holdersOf(IC_SEAT, now))], {
        title: `Rủi ro cao: ${after.title}`,
        body: `${s === null ? 'Mức cao' : `${s} điểm`} · báo cáo Tập đoàn trước ${addDays(vnDay(now), REPORT_DAYS).split('-').reverse().join('/')}`,
        link: `/so-rui-ro?id=${after.id}`,
      });
    }
    return saved;
  }
  if (!high && after.highSince && !after.reportedAt) return db.risk.update({ where: { id: after.id }, data: { highSince: null } });
  return after;
}

/** A recommendation still open past its due day (VN calendar). */
export const actionLate = (a: { status: string; dueOn: Date }, today: string) => a.status === 'OPEN' && daysBetween(a.dueOn.toISOString().slice(0, 10), today) > 0;
export const daysLate = (due: Date, today: string) => daysBetween(due.toISOString().slice(0, 10), today);

/** Seat code → title, for every place the screen names a seat. */
export async function seatTitles(db: PrismaService): Promise<Map<string, string>> {
  return new Map((await db.position.findMany({ select: { code: true, title: true } })).map((p) => [p.code, p.title]));
}

/** The departments of the seats a person holds. */
export async function departmentsOf(db: PrismaService, seats: string[]): Promise<string[]> {
  return [...new Set((await db.position.findMany({ where: { code: { in: seats } }, select: { department: true } })).map((p) => p.department))];
}

/** The head seat of each department these seats sit in: the one reporting outside its department (BOD-01 reports to no one). */
export async function headSeats(db: PrismaService, seats: string[]): Promise<string[]> {
  if (!seats.length) return [];
  const departments = (await db.position.findMany({ where: { code: { in: seats } }, select: { department: true } })).map((p) => p.department);
  const all = await db.position.findMany({ where: { department: { in: departments }, active: true }, select: { code: true, department: true, reportsTo: true } });
  const deptOf = new Map(all.map((p) => [p.code, p.department]));
  return all.filter((p) => !p.reportsTo || deptOf.get(p.reportsTo) !== p.department).map((p) => p.code);
}
