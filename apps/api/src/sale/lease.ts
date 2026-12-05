import { BadRequestException } from '@nestjs/common';
import { addDays } from '../schedule/plan';

/** QT-08…10 numbers; each project may change them on the «Quy tắc bán hàng» tab. */
export const LEASE_RULES = {
  /** QT-09 step 1: the rent notice goes out this many days before the due date. */
  noticeDays: 5,
  remind1Days: 3,
  remind2Days: 10,
  /** Step 3: past this the period goes to debt handling (QT-11). */
  debtDays: 30,
  /** Step 5: the option (renew, end, sell) is due this many days before expiry. */
  alertDays: 60,
  /** Step 6: the extension appendix is signed this many days before expiry. */
  extendDays: 15,
  /** QT-08 step 1: longest term per group, in months (0 = no limit). */
  termA: 12,
  termB: 12,
  termC: 6,
  termD: 24,
  /** QT-06 step 4: a viewing is announced to the tenant this many days ahead. */
  viewNoticeDays: 1,
  /** QT-10: answer within working hours; above this amount an item needs `quotes` quotes. */
  respondHours: 4,
  quoteAbove: 5_000_000,
  quotes: 2,
  urgentHours: 24,
  normalDays: 7,
  /** Step 6: photos before and after the work. */
  repairPhotos: 2,
};

/** QT-07, QT-14 and QT-15 numbers. */
export const CARE_RULES = {
  /** QT-07 step 3: the handover notice goes out this many days ahead; the buyer may move the date once, within `rescheduleDays`. */
  handoverNoticeDays: 7,
  rescheduleDays: 15,
  /** QT-14: a batch holds 50 to 100 units of one project. */
  batchMin: 50,
  batchMax: 100,
  investorDays: 3,
  noticeDays: 2,
  collectDays: 10,
  debtDays: 2,
  checkDays: 5,
  submitDays: 2,
  fixDays: 3,
  /** QT-15: final debt check, notice to collect, and the day an uncollected book is listed. */
  finalDebtDays: 1,
  collectNoticeDays: 2,
  idleDays: 30,
  /** Phụ lục I: books handed to owners in the year. */
  target: 1500,
};

/** Leases not over: a unit sits in one at a time. */
export const LIVE_LEASE = ['DRAFT', 'IN_APPROVAL', 'SIGNED', 'ACTIVE', 'ENDING'];

export type LeaseRules = typeof LEASE_RULES;
export type CareRules = typeof CARE_RULES;

/** The stored numbers over the defaults; a key the defaults do not know is dropped. */
export function rulesOf<T extends Record<string, number>>(stored: unknown, defaults: T): T {
  const s = (stored ?? {}) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(defaults).map(([k, v]) => [k, typeof s[k] === 'number' ? s[k] : v])) as T;
}

/** What a settings form sent, checked: numbers from 0 (whole unless `decimals`, then up to four places), only known keys. */
export function cleanRules<T extends Record<string, number>>(input: unknown, defaults: T, decimals = false): T {
  if (input === undefined || input === null) return defaults;
  if (typeof input !== 'object') throw new BadRequestException('Quy tắc không hợp lệ.');
  const out = rulesOf(input, defaults);
  const ok = (v: number) => (decimals ? Number.isFinite(v) && Math.abs(Math.round(v * 10_000) - v * 10_000) < 1e-6 : Number.isInteger(v));
  for (const [k, v] of Object.entries(out)) if (!ok(v) || v < 0 || v > 100_000_000_000) throw new BadRequestException(`Giá trị «${k}» phải là số không âm${decimals ? '' : ', nguyên'}.`);
  return out;
}

export const termOf = (rules: LeaseRules, group: string | null) => (group && `term${group}` in rules ? rules[`term${group}` as 'termA'] : 0);

/** `yyyy-mm-dd` n months on, the day clamped to the month's end. */
export function addMonths(d: string, n: number): string {
  const [y, m, day] = d.split('-').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), Math.min(day, last))).toISOString().slice(0, 10);
}

const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000) + 1;

export interface PeriodLine { rent: bigint; endedOn: string | null }
export interface Period { no: number; fromOn: string; toOn: string; dueOn: string; amount: bigint }

/**
 * QT-09: rent is paid in advance, `payMonths` at a time, due on the first day of each period. A short last period pays for
 * its days only. A unit that left the lease before a period starts is not charged in it.
 */
export function periods(fromOn: string, toOn: string, payMonths: number, lines: PeriodLine[], startNo = 1): Period[] {
  const out: Period[] = [];
  for (let i = 0, from = fromOn; from <= toOn && i < 600; i++) {
    const fullEnd = addDays(addMonths(fromOn, (i + 1) * payMonths), -1);
    const end = fullEnd < toOn ? fullEnd : toOn;
    const rent = lines.filter((l) => !l.endedOn || l.endedOn > from).reduce((s, l) => s + l.rent, 0n);
    const full = rent * BigInt(payMonths);
    const amount = end === fullEnd ? full : (full * BigInt(days(from, end))) / BigInt(days(from, fullEnd));
    if (amount > 0n) out.push({ no: startNo + out.length, fromOn: from, toOn: end, dueOn: from, amount });
    from = addDays(end, 1);
  }
  return out;
}

export const monthsBetween = (fromOn: string, toOn: string) => {
  let n = 0;
  while (addDays(addMonths(fromOn, n + 1), -1) <= toOn && n < 1200) n++;
  return n;
};

export const quarterOf = (d: string) => `${d.slice(0, 4)}-Q${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1}`;

export const TITLE_CATEGORY: Record<string, string> = { READY: 'Đủ điều kiện nộp', MISSING: 'Thiếu hồ sơ khách', OWING: 'Khách còn nợ', PROJECT: 'Vướng pháp lý dự án' };

/** BM-17: the papers asked of each customer; Chuyên viên sổ đỏ confirms the list with the land office before use. */
export const TITLE_PAPERS = [
  'Giấy tờ nhân thân của người đứng tên', 'Giấy tờ về tình trạng hôn nhân', 'Hợp đồng mua bán và các phụ lục', 'Biên bản bàn giao sản phẩm',
  'Chứng từ thanh toán, hóa đơn', 'Đơn và tờ khai theo mẫu của cơ quan nhà nước',
];

export interface TitleLike {
  category: string; batchId: string | null; papersDueOn: string | null; papersDoneOn: string | null; debtAt: string | null; checkedAt: string | null;
  submittedOn: string | null; appointmentOn: string | null; returnedOn: string | null; fixBy: string | null; issuedOn: string | null;
  finalDebtAt: string | null; noticeOn: string | null; deliveredOn: string | null;
}
export interface BatchLike { createdAt: string; investorAt: string | null; noticeOn: string | null }

/** BM-18 columns as steps: where a book is, whose turn it is (seat) and by when. Dates are `yyyy-mm-dd`. */
export function titleStep(t: TitleLike, b: BatchLike | null, r: CareRules): { step: string; label: string; seat: string; dueOn: string | null } {
  const at = (d: string | null, n: number) => (d ? addDays(d.slice(0, 10), n) : null);
  if (t.deliveredOn) return { step: 'DELIVERED', label: 'Đã trả sổ', seat: '', dueOn: null };
  if (t.issuedOn) {
    if (!t.finalDebtAt) return { step: 'IN_STOCK', label: 'Sổ trong kho · chờ xác nhận công nợ cuối', seat: 'HOME-BKD-04', dueOn: at(t.issuedOn, r.finalDebtDays) };
    if (!t.noticeOn) return { step: 'IN_STOCK', label: 'Sổ trong kho · chờ thông báo nhận sổ', seat: 'HOME-BKD-06', dueOn: at(t.finalDebtAt, r.collectNoticeDays) };
    return { step: 'IN_STOCK', label: 'Sổ trong kho · chờ khách đến nhận', seat: 'HOME-BKD-06', dueOn: at(t.noticeOn, r.idleDays) };
  }
  if (t.returnedOn) return { step: 'RETURNED', label: 'Bị trả lại · bổ sung', seat: 'HOME-BKD-07', dueOn: t.fixBy };
  if (t.submittedOn) return { step: 'SUBMITTED', label: 'Đã nộp · chờ kết quả', seat: 'HOME-BKD-07', dueOn: t.appointmentOn };
  if (t.checkedAt) return { step: 'CHECKED', label: 'Đã kiểm tra chéo · chờ nộp', seat: 'HOME-BKD-07', dueOn: at(t.checkedAt, r.submitDays) };
  if (!t.batchId || !b) return { step: 'LISTED', label: TITLE_CATEGORY[t.category] ?? t.category, seat: 'HOME-BKD-07', dueOn: null };
  if (!b.investorAt) return { step: 'BATCH', label: 'Trong lô · chờ Pháp chế xác nhận hồ sơ chủ đầu tư', seat: 'HOME-ADM-02', dueOn: at(b.createdAt, r.investorDays) };
  if (!b.noticeOn) return { step: 'BATCH', label: 'Trong lô · chờ thông báo khách', seat: 'HOME-BKD-06', dueOn: at(b.investorAt, r.noticeDays) };
  if (!t.papersDoneOn) return { step: 'PAPERS', label: 'Đang thu hồ sơ khách', seat: 'HOME-BKD-06', dueOn: t.papersDueOn };
  if (!t.debtAt) return { step: 'DEBT', label: 'Chờ xác nhận công nợ, thuế phí', seat: 'HOME-BKD-04', dueOn: at(t.papersDoneOn, r.debtDays) };
  return { step: 'CHECK', label: 'Chờ kiểm tra chéo', seat: 'HOME-BKD-07', dueOn: at(t.debtAt, r.checkDays) };
}

export const TITLE_STEPS: [string, string][] = [
  ['LISTED', 'Chưa vào lô'], ['BATCH', 'Trong lô, chưa thu hồ sơ'], ['PAPERS', 'Đang thu hồ sơ'], ['DEBT', 'Chờ xác nhận công nợ'], ['CHECK', 'Chờ kiểm tra chéo'],
  ['CHECKED', 'Chờ nộp'], ['SUBMITTED', 'Đã nộp'], ['RETURNED', 'Bị trả lại'], ['IN_STOCK', 'Sổ trong kho'], ['DELIVERED', 'Đã trả sổ'],
];
