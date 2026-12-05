import type { PrismaClient } from '../generated/prisma/client';
import { rulesOf } from './lease';

/** QT-03, QT-05 and QT-16 numbers; each Ban project may change them on the «Quy tắc bán hàng» tab. */
export const CRM_RULES = {
  /** QT-03 step 1: next month's marketing plan is due before this day. */
  planDueDay: 25,
  /** Step 5: marketing screens a new lead within these working hours. */
  qualifyHours: 2,
  /** Step 6 and QT-05 step 5: a customer active within these days stays with whoever cares for it, an agent's registration is reserved as long. */
  careDays: 30,
  /** Step 7: a channel whose cost per qualified lead is `cplFactor` times the average for `cplWeeks` weeks in a row is proposed for stopping. */
  cplWeeks: 2,
  cplFactor: 2,
  /** Leads one project's web form may send in an hour. */
  intakePerHour: 30,
  /** QT-05 step 8: an agent with no deal for this many quarters is proposed for termination. */
  agentIdleQuarters: 2,
  /** QT-16: first answer, resolution, urgent resolution, failed calls before closing. */
  ticketRespondHours: 24,
  ticketResolveDays: 5,
  ticketUrgentHours: 24,
  ticketAttempts: 3,
};

/** QT-11 and QT-12 (Chương IV) numbers; rates in percent, decimals allowed. */
export const MONEY_RULES = {
  /** QT-11 step 2: the payment notice goes out this many days before the due date, and again `notice2Days` before. */
  noticeDays: 7,
  notice2Days: 1,
  /** Steps 5, 6: the written reminder on this day late, the proposal to the CEO on this one. */
  letterDay: 11,
  proposalDay: 31,
  /** Step 7: the month's reconciliation is due by this day of the next month. */
  reconcileDay: 5,
  forecastWeeks: 13,
  /** (a): money nobody can place after these days is handed to finance to hold. */
  unknownDays: 2,
  /** Điều 17.1: the fund of 1.5 % of the contract value before VAT and maintenance fee, in four parts. */
  consultant: 0.8,
  support: 0.3,
  head: 0.2,
  emulation: 0.2,
  /** Điều 17.2, 17.3: the consultant running an agent's deal; the bonus on a hard-to-sell (group D) unit. */
  agentStaff: 0.2,
  hard: 0.3,
  /** Điều 17.2 and QT-05 step 2: the agent fee band the Giám đốc Ban decides within. */
  agentFeeMin: 2,
  agentFeeMax: 3,
  /** Điều 20.1: `firstShare` % once signed and `firstAt` % collected, the rest at `secondAt` % or handover. */
  firstAt: 30,
  secondAt: 95,
  firstShare: 50,
  /** Điều 18: share of one month's rent. */
  leaseLongMonths: 12,
  leaseLong: 50,
  leaseShortMonths: 6,
  leaseShort: 25,
  leaseRenew: 15,
  /** A tenant buying its own unit: the consultant's share of the direct commission, the rest to the lease manager. */
  tenantBuyShare: 70,
  /** Điều 19: per book handed over, and its split. */
  titleBonus: 150_000,
  titleOfficer: 60,
  titleCare: 20,
  titleAccountant: 10,
  titleHead: 10,
  /** QT-12 step 3: days to complain about one's line. */
  complainDays: 2,
  /** Điều 20.6: selling cost at most this % of the year's signed revenue; warn at `costWarn` % of it. */
  costCap: 5,
  costWarn: 90,
  /** Điều 17.4: a sale at list price earns `listPriceBonus` % of the discount the group's band allowed, at most the direct commission. */
  listPriceBonus: 10,
  /** Điều 17.5: a customer referred by an old one gives customer care this % of the price, taken from the direct commission. */
  referralShare: 0.1,
  /** Điều 18: the quarter's occupancy bonus (one month's base salary) once occupancy reaches `occupancyTarget` % and rent on time `rentOnTime` %. */
  occupancyBonus: 15_000_000,
  occupancyTarget: 85,
  rentOnTime: 95,
  /** Điều 19.3: the book fund grows `titleBoost` % once the year's target is met by day `titleByDay` of month `titleByMonth`. */
  titleBoost: 20,
  titleByMonth: 12,
  titleByDay: 15,
};

/** QT-13, QT-18…20 and the QT-01/02 leftovers: the Ban as a whole, read from the first Ban project's rules. */
export const OPS_RULES = {
  /** QT-13 (a): papers of a spend approved by phone are due this many days later. */
  urgentPaperDays: 2,
  /** QT-18 step 3, 5, 6: next month's KPI assigned by this day, the month closed by day `kpiCloseDay` and sent to HR by `kpiHrDay`. */
  kpiAssignDay: 28,
  kpiCloseDay: 3,
  kpiHrDay: 5,
  kpiMaxItems: 5,
  /** Điều 16.3: performance pay nothing below `kpiFloor` %, pro rata up to 100 %, at most `kpiCap` %. */
  kpiFloor: 70,
  kpiCap: 120,
  /** QT-18 (c): this many months in a row below the floor puts a person under review. */
  kpiLowMonths: 3,
  /** QT-19: figures locked at this hour on Friday, the report due at `reportSendHour` on Monday. */
  reportLockHour: 16,
  reportSendHour: 9,
  /** QT-20 step 3, 5: data errors fixed within these days; papers lent are due back by default after `loanDays`. */
  dataFixDays: 2,
  loanDays: 3,
  /** QT-20 (a): how long an approved unlock of a closed month lasts. */
  unlockHours: 24,
  /** QT-20: an approved customer export can be downloaded once within these days. */
  exportDays: 2,
  /** QT-01 step 2: finance answers the reconciliation within these days. */
  stockCheckDays: 2,
  /** QT-02 step 1 and (a): comparisons wanted per product group; units one customer buys before the retail band no longer applies. */
  marketComps: 3,
  bulkUnits: 3,
  bulkValidDays: 15,
};

/** Lead sources as read in bells and printouts (the screen has its own copy). */
export const SOURCE_LABEL: Record<string, string> = { ADS: 'Quảng cáo', FACEBOOK: 'Facebook', ZALO: 'Zalo', WEBSITE: 'Website', AGENT: 'Sàn, đại lý', REFERRAL: 'Giới thiệu', EVENT: 'Sự kiện', WALK_IN: 'Khách đến trực tiếp', OTHER: 'Khác' };

export type CrmRules = typeof CRM_RULES;
export type MoneyRules = typeof MONEY_RULES;
export type OpsRules = typeof OPS_RULES;

export async function banRules(db: PrismaClient, projectCode: string) {
  const s = await db.saleSetting.findUnique({ where: { projectCode }, select: { crmRules: true, moneyRules: true } });
  return { crm: rulesOf(s?.crmRules, CRM_RULES), money: rulesOf(s?.moneyRules, MONEY_RULES) };
}

/** Every Ban project with its rules. */
export async function banProjects(db: PrismaClient) {
  const rows = await db.saleSetting.findMany({ where: { owner: 'BAN' }, select: { projectCode: true, crmRules: true, moneyRules: true, opsRules: true, account: true }, orderBy: { projectCode: 'asc' } });
  return rows.map((s) => ({ projectCode: s.projectCode, account: s.account, crm: rulesOf(s.crmRules, CRM_RULES), money: rulesOf(s.moneyRules, MONEY_RULES), ops: rulesOf(s.opsRules, OPS_RULES) }));
}

/** Rules that apply to the Ban as a whole (the sheet, the cost cap): the first Ban project's. */
export async function banWide(db: PrismaClient) {
  return (await banProjects(db))[0] ?? { projectCode: '', account: '', crm: CRM_RULES, money: MONEY_RULES, ops: OPS_RULES };
}

/** Monday of the week of a `yyyy-mm-dd` day. */
export function mondayOf(d: string): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
  return t.toISOString().slice(0, 10);
}

export interface WeekCost { week: string; source: string; spend: bigint; qualified: number }

/**
 * QT-03 step 7: channels whose cost per qualified lead was more than `factor` times the average of all channels in each of
 * the last `weeks` weeks given (a channel with spend and no qualified lead counts as over).
 */
export function costlyChannels(rows: WeekCost[], weekList: string[], weeks: number, factor: number): string[] {
  const last = weekList.slice(-weeks);
  if (last.length < weeks) return [];
  const sources = [...new Set(rows.map((r) => r.source))];
  return sources.filter((src) => last.every((w) => {
    const all = rows.filter((r) => r.week === w);
    const spend = all.reduce((s, r) => s + r.spend, 0n);
    const qualified = all.reduce((s, r) => s + r.qualified, 0);
    const mine = all.find((r) => r.source === src);
    if (!mine || mine.spend <= 0n || !qualified) return false;
    if (!mine.qualified) return true;
    // Compare spend/qualified against factor × total spend / total qualified without fractions.
    return mine.spend * BigInt(qualified) > BigInt(factor) * spend * BigInt(mine.qualified);
  }));
}
