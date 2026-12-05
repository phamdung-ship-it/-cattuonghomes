import type { WorkCalendar } from '../schedule/calendar';

export type Status = 'NOT_STARTED' | 'IN_PROGRESS' | 'FILED' | 'DONE' | 'PAUSED' | 'NOT_APPLICABLE';
export const STATUS_LABEL: Record<Status, string> = {
  NOT_STARTED: 'Chưa bắt đầu', IN_PROGRESS: 'Đang thực hiện', FILED: 'Đã nộp hồ sơ, chờ cơ quan', DONE: 'Hoàn thành',
  PAUSED: 'Tạm dừng', NOT_APPLICABLE: 'Không áp dụng',
};
/** Which status may follow which in a batch line; reopening a done milestone takes an ad-hoc batch. */
export const NEXT: Record<Status, Status[]> = {
  NOT_STARTED: ['NOT_STARTED', 'IN_PROGRESS', 'FILED', 'DONE', 'PAUSED'],
  IN_PROGRESS: ['IN_PROGRESS', 'FILED', 'DONE', 'PAUSED'],
  FILED: ['FILED', 'IN_PROGRESS', 'DONE', 'PAUSED'],
  PAUSED: ['PAUSED', 'IN_PROGRESS', 'FILED', 'DONE'],
  DONE: ['DONE', 'IN_PROGRESS'],
  NOT_APPLICABLE: ['NOT_APPLICABLE'],
};
export const CAUSES: Record<string, string> = {
  CO_QUAN: 'Do cơ quan nhà nước', NOI_BO: 'Do CĐT, nội bộ', NHA_THAU: 'Do tư vấn, nhà thầu', GPMB: 'Do GPMB, người dân',
  PHAP_LUAT: 'Do thay đổi pháp luật', TAI_CHINH: 'Do vốn, tài chính', KE_HOACH: 'Kế hoạch ban đầu chưa sát', KHAC: 'Khác',
};

/** BR-119, table 5.4.1: the first condition met decides the colour. */
export type Color = 'RED' | 'YELLOW' | 'GREEN' | 'DONE' | 'NO_DATA' | 'NOT_DUE' | 'NOT_APPLICABLE';

export interface Thresholds { window: number; yellow: number; red: number; soon: number; commitMonths: number | null }
export const DEFAULTS: Thresholds = { window: 30, yellow: 0, red: 30, soon: 7, commitMonths: null };

type Day = string;
const diff = (a: Day, b: Day) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
const plus = (d: Day, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const plusMonths = (d: Day, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 10); };
const vn = (d: Day) => d.split('-').reverse().join('/');

export interface MilestoneIn {
  applicable: boolean; status: Status; critical: boolean; plannedOn: Day | null; forecastOn: Day | null; actualOn: Day | null;
  noForecastReason: string; commitmentOn: Day | null; legalDeadline: Day | null; prerequisitesOpen: boolean; updated: boolean; proof: boolean;
}

/** The customer's fn_milestone_status: expected end, slip against Concept, whether it is due in the window, colour and text. */
export function milestoneState(m: MilestoneIn, today: Day, t: Thresholds = DEFAULTS) {
  const done = m.status === 'DONE';
  const expected = done ? m.actualOn : m.forecastOn ? (m.forecastOn > today ? m.forecastOn : today) : m.plannedOn ? (m.plannedOn > today ? m.plannedOn : today) : null;
  const slip = expected && m.plannedOn ? diff(m.plannedOn, expected) : null;
  const horizon = plus(today, t.window);
  const due = m.applicable && (['IN_PROGRESS', 'FILED', 'PAUSED', 'DONE'].includes(m.status) || (!!m.plannedOn && m.plannedOn <= horizon) || (!!m.legalDeadline && m.legalDeadline <= horizon) || (!!m.commitmentOn && m.commitmentOn <= horizon));
  let color: Color; let text: string; let rule: string | null = null;
  if (!m.applicable) [color, text] = ['NOT_APPLICABLE', 'Không áp dụng'];
  else if (done) [color, text] = ['DONE', `Hoàn thành ${m.actualOn ? vn(m.actualOn) : ''}`.trim()];
  else if (!due) [color, text] = ['NOT_DUE', 'Chưa đến kỳ'];
  else if (m.plannedOn && slip !== null && slip > t.red) [color, text, rule] = ['RED', `Trễ ${slip} ngày`, '4a'];
  else if (m.critical && m.plannedOn && today > m.plannedOn) [color, text, rule] = ['RED', `Trễ ${slip} ngày`, '4b'];
  else if (m.legalDeadline && (today > m.legalDeadline || (expected ?? '') > m.legalDeadline)) [color, text, rule] = ['RED', `Quá hạn luật định ${vn(m.legalDeadline)}`, '4c'];
  else if (m.commitmentOn && t.commitMonths !== null && expected && expected > plusMonths(m.commitmentOn, t.commitMonths)) [color, text, rule] = ['RED', `Vượt cam kết hơn ${t.commitMonths} tháng`, '4d'];
  else if (m.plannedOn && slip !== null && slip > t.yellow) [color, text, rule] = ['YELLOW', `Có nguy cơ trễ — Trễ ${slip} ngày`, '5a'];
  else if (m.plannedOn && m.status === 'NOT_STARTED' && diff(today, m.plannedOn) <= t.soon) [color, text, rule] = ['YELLOW', 'Có nguy cơ trễ — Sắp đến hạn, chưa bắt đầu', '5b'];
  else if (m.plannedOn && diff(today, m.plannedOn) <= t.soon && m.prerequisitesOpen) [color, text, rule] = ['YELLOW', 'Có nguy cơ trễ — Sắp đến hạn, thiếu tiền đề', '5c'];
  else if (m.legalDeadline && diff(today, m.legalDeadline) <= t.soon) [color, text, rule] = ['YELLOW', 'Có nguy cơ trễ — Sắp đến hạn luật định', '5d'];
  else if (m.commitmentOn && expected && expected > m.commitmentOn) [color, text, rule] = ['YELLOW', 'Có nguy cơ trễ — Vượt hạn cam kết', '5e'];
  else if (m.status === 'PAUSED') [color, text, rule] = ['YELLOW', 'Có nguy cơ trễ — Tạm dừng', '5f'];
  else if (!m.plannedOn || (!m.forecastOn && m.noForecastReason)) [color, text, rule] = ['NO_DATA', `Chưa có dữ liệu${!m.forecastOn && m.noForecastReason ? ` — chưa có ngày dự báo: ${m.noForecastReason}` : ''}`, m.plannedOn ? '6b' : '6a'];
  else [color, text] = ['GREEN', 'Đúng kế hoạch'];
  const complete = m.applicable && m.updated && (done ? !!m.actualOn && m.proof : !!m.plannedOn && !!m.forecastOn);
  const missing = [!m.updated && 'chưa có dòng cập nhật đã duyệt', !done && !m.plannedOn && 'thiếu ngày theo Concept dự án', !done && !m.forecastOn && 'thiếu ngày dự báo'].filter(Boolean).join(', ');
  return { expected, slip, due, color, text, rule, complete, missing, overdueLegal: !!m.legalDeadline && !done && today > m.legalDeadline, overdueCommit: !!m.commitmentOn && !done && today > m.commitmentOn };
}

/** A TOI_DA clock: the latest allowed date, counted from the day its source milestone was done. */
export function legalDeadline(sourceDone: Day | null, value: number | null, unit: string | null, cal: WorkCalendar) {
  if (!sourceDone || value === null) return null;
  if (unit === 'THANG') return plusMonths(sourceDone, value);
  if (unit === 'NAM') return plusMonths(sourceDone, value * 12);
  if (unit === 'NGAY_LAM_VIEC') return cal.add(sourceDone, value);
  return plus(sourceDone, value);
}

export interface LineIn {
  unchanged: boolean; status: Status | null; forecastOn: Day | null; actualStartOn: Day | null; actualOn: Day | null; proof: boolean;
  reason: string; cause: string | null; noForecastReason: string; reliability: string;
}
export interface Current { status: Status; forecastOn: Day | null; actualStartOn: Day | null; actualOn: Day | null; proofId: string | null }

/** SCR-T1-06 checks on a line, as the customer words them; an empty list means it may be applied. */
export function lineProblems(l: LineIn, cur: Current, kind: string, dataOn: Day): string[] {
  if (l.unchanged) return [];
  const out: string[] = [];
  const to = l.status ?? cur.status;
  if (to === 'NOT_APPLICABLE') out.push('Không áp dụng chỉ đổi qua phiên bản cơ cấu công việc.');
  if (!NEXT[cur.status].includes(to)) out.push(`Không chuyển được từ «${STATUS_LABEL[cur.status]}» sang «${STATUS_LABEL[to]}».`);
  if (cur.status === 'DONE' && to !== 'DONE' && kind !== 'ADHOC') out.push('Mốc đã hoàn thành chỉ mở lại qua lần cập nhật đột xuất.');
  if (cur.status === 'DONE' && to !== 'DONE' && l.reason.trim().length < 10) out.push('Ghi lý do mở lại (ít nhất 10 ký tự).');
  if (cur.status === 'NOT_STARTED' && to !== 'NOT_STARTED' && !(l.actualStartOn ?? cur.actualStartOn)) out.push('Ghi ngày bắt đầu thực tế khi mốc bắt đầu.');
  for (const d of [l.actualStartOn, l.actualOn]) if (d && d > dataOn) out.push('Ngày thực tế không được sau ngày số liệu.');
  if (l.actualStartOn && l.actualOn && l.actualStartOn > l.actualOn) out.push('Ngày bắt đầu thực tế phải trước ngày hoàn thành.');
  if (to === 'DONE' && !(l.actualOn ?? cur.actualOn)) out.push('Mốc hoàn thành cần ngày thực tế.');
  if (to === 'DONE' && !l.proof) out.push('Mốc hoàn thành cần văn bản chứng minh chính.');
  if (to !== 'DONE') {
    const f = l.forecastOn ?? cur.forecastOn;
    if (!f && !(kind === 'INITIAL' && l.noForecastReason.trim())) out.push('Mốc chưa hoàn thành cần ngày dự báo.');
    if (l.forecastOn && l.forecastOn < dataOn) out.push('Ngày dự báo không được trước ngày số liệu.');
    if (l.forecastOn && cur.forecastOn && l.forecastOn !== cur.forecastOn) {
      if (l.reason.trim().length < 10) out.push('Ghi lý do đổi dự báo (ít nhất 10 ký tự).');
      if (!l.cause) out.push('Chọn nhóm nguyên nhân đổi dự báo.');
    }
  }
  if (l.cause === 'KHAC' && l.reason.trim().length < 10) out.push('Nhóm nguyên nhân «Khác» cần mô tả.');
  if (kind === 'INITIAL' && !l.reliability) out.push('Dòng khởi tạo cần nguồn và độ tin cậy.');
  return out;
}

/** ISO week «2026-W48» of a day. */
export function isoWeek(day: Day): string {
  const d = new Date(`${day}T00:00:00Z`);
  const dow = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dow);
  const y = d.getUTCFullYear();
  const w = Math.ceil(((d.getTime() - Date.UTC(y, 0, 1)) / 86_400_000 + 1) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}
