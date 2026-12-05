import ExcelJS from 'exceljs';
import { fold } from '@home/server-kit';
import { periodsOf, plusDays, type Cycle, type Schedule } from './calendar';

/**
 * CTG One nhap-excel: the legal department's compliance library in Excel, three sheets found by name — «Theo dõi tuân
 * thủ» (duties), «Biểu rà soát thực trạng pháp lý» (review lines), «Điều kiện kinh doanh». Columns are found by their
 * header text, not their position; merged cells read their master's value; a row whose only content spans the row is the
 * group of the rows below; a row whose name cell is merged down from the row above is another deadline (mốc) of the same
 * duty; «Tháng 6» … «Tháng 10» columns are the submission history. Reading only: the controller looks entities up and writes, so preview and commit share it.
 */

export type SheetKind = 'DUTY' | 'REVIEW' | 'CONDITION';
export const SHEET_LABEL: Record<SheetKind, string> = { DUTY: 'Theo dõi tuân thủ', REVIEW: 'Rà soát pháp lý', CONDITION: 'Điều kiện kinh doanh' };
const SHEETS: [SheetKind, RegExp][] = [
  ['REVIEW', /ra soat|thuc trang/],
  ['CONDITION', /dieu kien kinh doanh|dieu kien kd|dkkd|nganh nghe/],
  ['DUTY', /theo doi tuan thu|tuan thu|theo doi bao cao|bao cao dinh ky/],
];

/** Header aliases per sheet, accents dropped; the longest alias that matches wins, so «bộ phận phối hợp» is not «bộ phận». */
export const ALIASES: Record<SheetKind, Record<string, string[]>> = {
  DUTY: {
    name: ['ten bao cao', 'bao cao', 'ten nghia vu', 'nghia vu', 'noi dung bao cao', 'noi dung', 'ten'],
    basis: ['cspl', 'co so phap ly', 'can cu phap ly', 'can cu', 'van ban quy dinh'],
    cycle: ['loai bao cao', 'chu ky', 'ky bao cao', 'tan suat', 'dinh ky'],
    owner: ['bo phan thuc hien', 'don vi thuc hien', 'bo phan chu tri', 'don vi chu tri', 'bo phan', 'phong ban', 'chu tri'],
    receiver: ['noi nhan bao cao', 'noi nhan', 'co quan nhan', 'noi nop', 'co quan tiep nhan'],
    channel: ['kenh nop', 'hinh thuc nop', 'phuong thuc nop', 'cach nop'],
    due: ['han nop', 'thoi han nop', 'thoi han', 'han bao cao', 'han'],
    form: ['bieu mau', 'mau bieu', 'mau bao cao', 'mau'],
    area: ['linh vuc'],
    entity: ['phap nhan', 'cong ty', 'don vi ap dung', 'ap dung'],
    note: ['ghi chu'],
  },
  REVIEW: {
    group: ['nhom', 'hang muc', 'nhom noi dung'],
    content: ['cong viec', 'noi dung kiem tra', 'noi dung ra soat', 'dau muc kiem tra', 'dau muc', 'yeu cau phap ly', 'noi dung', 'yeu cau'],
    basis: ['cspl', 'co so phap ly', 'can cu phap ly', 'can cu'],
    evidence: ['don vi cung cap', 'yeu cau minh chung', 'ho so minh chung', 'minh chung', 'ho so can co', 'tai lieu', 'ho so'],
    state: ['mo ta thuc trang', 'thuc trang', 'hien trang', 'tinh trang'],
    passRate: ['ty le dat'],
    standardRate: ['ty le tieu chuan'],
    rating: ['danh gia', 'ket qua danh gia', 'ket qua'],
    proposal: ['de xuat', 'kien nghi', 'giai phap', 'huong xu ly'],
    entity: ['phap nhan', 'cong ty'],
    note: ['ghi chu'],
  },
  CONDITION: {
    block: ['khoi'],
    line: ['mang kinh doanh hoat dong', 'mang kinh doanh', 'nganh nghe kinh doanh', 'nganh nghe', 'linh vuc kinh doanh', 'nganh'],
    licence: ['quy dinh ve giay phep', 'loai giay phep', 'giay phep', 'giay chung nhan', 'giay to'],
    condition: ['dieu kien kinh doanh', 'dieu kien nang luc', 'yeu cau dieu kien', 'dieu kien'],
    basis: ['cspl', 'co so phap ly', 'can cu phap ly', 'can cu'],
    check: ['check kiem', 'trang thai', 'tinh trang', 'dap ung'],
    entity: ['cong ty truc thuoc', 'phap nhan', 'cong ty', 'don vi'],
    note: ['ghi chu'],
  },
};
const REQUIRED: Record<SheetKind, string> = { DUTY: 'name', REVIEW: 'content', CONDITION: 'line' };

const key = (s: string) => fold(s).replace(/[^a-z0-9/ ]/g, ' ').replace(/\s+/g, ' ').trim();

/** The cycles written in words («Tháng», «Hằng quý», «6 tháng», «Năm»…) or ticked under a «Loại báo cáo» sub-header. */
const CYCLE_WORDS: [RegExp, Cycle][] = [[/tuan/g, 'WEEKLY'], [/6 thang|sau thang|nua nam/g, 'HALF_YEARLY'], [/quy/g, 'QUARTERLY'], [/thang/g, 'MONTHLY'], [/nam/g, 'YEARLY'], [/mot lan|1 lan/g, 'ONCE'], [/phat sinh|bat thuong|khac/g, 'IRREGULAR']];
export function cyclesOf(text: string): Cycle[] {
  let t = key(text);
  const out: Cycle[] = [];
  // Longer words first and removed once read, so «6 tháng» is not also «tháng» and «nửa năm» not also «năm».
  for (const [re, c] of CYCLE_WORDS) if (t.match(re)) { out.push(c); t = t.replace(re, ' '); }
  return out;
}

/**
 * The due rule from the «Hạn nộp» text: «ngày 15 tháng sau», «trước ngày 20 của tháng đầu quý sau», «31/3 năm sau».
 * Without a day the rule is not guessed: the row is refused so the cell gets fixed (CTG One: «không đoán»).
 */
export function dueRuleOf(text: string, cycle: Cycle): Pick<Schedule, 'dueDay' | 'monthsAfter' | 'daysAfter'> | null {
  const t = key(text);
  const dm = /(\d{1,2})\s*\/\s*(\d{1,2})/.exec(t);
  // A fixed day/month counts from the period's last month: a year's «15/12» is that December, «31/3» the next March;
  // a half-year's «15/06» is its own June, «10/07» or «05/01» the month after (CTG One docHan).
  if (dm && cycle === 'YEARLY') { const m = Number(dm[2]); return { dueDay: Number(dm[1]), monthsAfter: m === 12 ? 0 : m }; }
  const span = cycle === 'HALF_YEARLY' ? 6 : cycle === 'QUARTERLY' ? 3 : 0;
  if (dm && span) return { dueDay: Number(dm[1]), monthsAfter: (((Number(dm[2]) - span) % span) + span) % span };
  const after = /(\d{1,3})\s*ngay\s*(ke tu|sau|tu)/.exec(t);
  if (after) return { daysAfter: Number(after[1]) };
  const d = /ngay\s*(\d{1,2})/.exec(t);
  if (!d) return null;
  return { dueDay: Number(d[1]), monthsAfter: /sau|tiep theo|ke tiep/.test(t) ? 1 : 0 };
}

/** One deadline of a duty: its first row, or a continuation row with its own due date, form or ticked cycle. */
export interface Milestone { row: number; values: Record<string, string>; cycles: Cycle[]; months: Record<string, string> }
export interface ReadRow {
  sheet: SheetKind; row: number; group: string; values: Record<string, string>; cycles: Cycle[];
  /** Duties only: the first row and its continuation rows. */
  milestones?: Milestone[];
  /** The year the «Tháng N» history columns belong to, and the first day after the last one. */
  historyYear?: number; startFrom?: string;
}
export interface ReadBook { rows: ReadRow[]; skipped: string[] }

const text = (c: ExcelJS.Cell): string => {
  const v = (c.isMerged ? c.master : c).value as unknown;
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    const o = v as { richText?: { text: string }[]; text?: string; result?: unknown };
    if (o.richText) return o.richText.map((r) => r.text).join('').trim();
    if (o.text !== undefined) return String(o.text).trim();
    if (o.result !== undefined) return String(o.result).trim();
  }
  return String(v).trim();
};

const MONTH_HEADER = /^(t|thang)\s*0?(\d{1,2})(\s*\/\s*\d{2,4})?$/;
/** A cell merged down from a row above: its text belongs to that row, not this one. */
const spill = (c: ExcelJS.Cell, r: number) => c.isMerged && Number(c.master.row) < r;

/** `today` (yyyy-mm-dd) dates the history columns: the sheet names no year, so it is this year unless that month is to come. */
export async function readBook(buffer: Buffer, today = new Date().toISOString().slice(0, 10)): Promise<ReadBook> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  const rows: ReadRow[] = [];
  const skipped: string[] = [];
  wb.eachSheet((ws) => {
    const kind = SHEETS.find(([, re]) => re.test(key(ws.name)))?.[0];
    if (!kind) { skipped.push(ws.name); return; }
    const aliases = ALIASES[kind];
    let header = 0, cols: Record<string, number> = {};
    for (let r = 1; r <= Math.min(15, ws.rowCount); r++) {
      const found: Record<string, number> = {};
      ws.getRow(r).eachCell({ includeEmpty: false }, (c, col) => {
        const h = key(text(c));
        if (MONTH_HEADER.test(h)) return;
        let best: [string, number] | null = null;
        for (const [field, names] of Object.entries(aliases)) for (const n of names) if ((h === n || h.includes(n)) && (!best || n.length > best[1])) best = [field, n.length];
        if (best && !(best[0] in found)) found[best[0]] = col;
      });
      if (Object.keys(found).length > Object.keys(cols).length) { header = r; cols = found; }
    }
    if (!header || !(REQUIRED[kind] in cols)) { skipped.push(`${ws.name} (không thấy cột tiêu đề)`); return; }
    // A «Loại báo cáo» header split into Tháng / Quý / 6 tháng / Năm columns ticked with «x».
    let ticks: [number, Cycle][] = [];
    const sub = ws.getRow(header + 1);
    sub.eachCell({ includeEmpty: false }, (c, col) => {
      if (spill(c, header + 1) || MONTH_HEADER.test(key(text(c)))) return;
      const cy = cyclesOf(text(c));
      if (cy.length === 1 && key(text(c)).length <= 12) ticks.push([col, cy[0]!]);
    });
    // A sub-header has several cycle words and no name; a first data row that happens to say «Nửa năm» is not one.
    if (ticks.length < 2 || (text(sub.getCell(cols[REQUIRED[kind]]!)) && !spill(sub.getCell(cols[REQUIRED[kind]]!), header + 1))) ticks = [];
    const used = new Set([...Object.values(cols), ...ticks.map(([c]) => c)]);
    const months: [number, string][] = [];
    let monthRow = false;
    for (const hr of kind === 'DUTY' ? [header, header + 1] : []) {
      ws.getRow(hr).eachCell({ includeEmpty: false }, (c, col) => {
        const m = MONTH_HEADER.exec(key(text(c)));
        if (!m || used.has(col) || spill(c, hr) || Number(m[2]) < 1 || Number(m[2]) > 12) return;
        months.push([col, m[2]!.padStart(2, '0')]);
        if (hr === header + 1) monthRow = true;
      });
    }
    const last = Math.max(0, ...months.map(([, m]) => Number(m)));
    const historyYear = last ? Number(today.slice(0, 4)) - (last > Number(today.slice(5, 7)) ? 1 : 0) : undefined;
    const startFrom = historyYear ? (last === 12 ? `${historyYear + 1}-01-01` : `${historyYear}-${String(last + 1).padStart(2, '0')}-01`) : undefined;
    let group = '';
    const byNameRow = new Map<number, ReadRow>();
    for (let r = header + 1 + (ticks.length || monthRow ? 1 : 0); r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const cells = new Set<string>();
      row.eachCell({ includeEmpty: false }, (c) => { const v = text(c); if (v) cells.add(v); });
      if (!cells.size) continue;
      const values = Object.fromEntries(Object.entries(cols).map(([f, col]) => [f, text(row.getCell(col))]));
      // A row whose single value fills the row is the group heading («Lĩnh vực: ĐẦU TƯ, XÂY DỰNG»).
      if (cells.size === 1 && Object.values(values).filter(Boolean).length >= Math.min(3, Object.keys(cols).length)) { const g = [...cells][0]!; group = key(g).startsWith('linh vuc') && g.includes(':') ? g.slice(g.indexOf(':') + 1).trim() : g; continue; }
      if (!values[REQUIRED[kind]]) continue;
      const ownText = (c: ExcelJS.Cell) => (spill(c, r) ? '' : text(c));
      const ticked = ticks.filter(([col]) => /^[x✓v]$/i.test(ownText(row.getCell(col)))).map(([, c]) => c);
      const history = Object.fromEntries(months.map(([col, m]) => [m, ownText(row.getCell(col))]).filter(([, v]) => v));
      if (kind === 'DUTY') {
        const nameCell = row.getCell(cols.name!);
        const first = spill(nameCell, r) ? byNameRow.get(Number(nameCell.master.row)) : undefined;
        if (first) {
          const own = Object.fromEntries(Object.entries(cols).map(([f, col]) => [f, ownText(row.getCell(col))]).filter(([, v]) => v));
          const cycles = ticked.length ? ticked : cyclesOf(own.cycle ?? '');
          // A continuation row is a deadline only with data of its own, not cells merged down from the first row.
          if (cycles.length || Object.keys(history).length || ['due', 'form', 'receiver', 'owner', 'basis'].some((f) => own[f])) first.milestones!.push({ row: r, values: { ...first.values, ...own }, cycles, months: history });
          continue;
        }
      }
      const cycles = ticked.length ? ticked : cyclesOf(values.cycle ?? '');
      const read: ReadRow = { sheet: kind, row: r, group, values, cycles, ...(kind === 'DUTY' && { milestones: [{ row: r, values, cycles, months: history }], historyYear, startFrom }) };
      rows.push(read);
      if (kind === 'DUTY') byNameRow.set(r, read);
    }
  });
  return { rows, skipped };
}

/**
 * A «Tháng N» history cell as a filing: only a cell that says «nộp» counts («Nhắc lịch: …» alone was not filed). The date is
 * the first one after «nộp» («Đã nộp: 19/08», «nộp ngày 20») or «m4 đã nộp» (day 4 of the column's month); names and
 * company shorthand in the cell are dropped — only the state and the date are kept.
 */
export function historyEntry(cell: string, month: number, year: number): { submittedOn: string | null; note: string } | null {
  const t = key(cell);
  const at = t.search(/\bnop\b/);
  if (at < 0) return null;
  const after = t.slice(at + 3);
  let dd: number | null = null, mm = month, yy = year;
  const dm = /m?(\d{1,2})\s*\/\s*(\d{1,2})(?:\s*\/\s*(\d{2,4}))?/.exec(after);
  const ngay = /ngay (\d{1,2})/.exec(after);
  const before = /\bm(\d{1,2})\s+(?:da )?nop/.exec(t);
  if (dm) { dd = Number(dm[1]); mm = Number(dm[2]); if (dm[3]) yy = Number(dm[3].length === 2 ? `20${dm[3]}` : dm[3]); }
  else if (ngay) dd = Number(ngay[1]);
  else if (before) dd = Number(before[1]);
  let iso: string | null = null;
  if (dd && dd <= 31 && mm >= 1 && mm <= 12) {
    const x = new Date(Date.UTC(yy, mm - 1, dd));
    if (x.getUTCMonth() === mm - 1) iso = x.toISOString().slice(0, 10);
  }
  return { submittedOn: iso, note: iso ? `Đã nộp ngày ${iso.split('-').reverse().join('/')}` : 'Đã nộp' };
}

const HISTORY_ORDER: Cycle[] = ['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY', 'WEEKLY'];

/**
 * The period a history cell of month N filed: one due in month N of the row's own schedules (month, then quarter, half,
 * year, week; for a week the one closest to the filing), else the latest one due in the three months before (a Q1 report
 * due 30/4 marked in the June column), then the same over the duty's other schedules. An event-only duty gets an
 * inherited event period of that month. Null when nothing fits: the cell is reported, not guessed.
 */
export function historyPeriod(own: Schedule[], others: Schedule[], month: number, year: number, submittedOn: string | null): { scheduleCode: string; periodKey: string; dueOn: string } | null {
  const mm = String(month).padStart(2, '0');
  const first = `${year}-${mm}-01`;
  const end = plusDays(month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`, -1);
  const sorted = (l: Schedule[]) => l.filter((s) => HISTORY_ORDER.includes(s.cycle)).sort((a, b) => HISTORY_ORDER.indexOf(a.cycle) - HISTORY_ORDER.indexOf(b.cycle));
  for (const list of [sorted(own), sorted(others)]) {
    for (const s of list) {
      const hit = periodsOf({ ...s, from: null, to: null }, `${year - 1}-01-01`, end).filter((p) => p.due >= first);
      if (!hit.length) continue;
      const p = submittedOn ? hit.reduce((a, b) => (Math.abs(Date.parse(b.due) - Date.parse(submittedOn)) < Math.abs(Date.parse(a.due) - Date.parse(submittedOn)) ? b : a)) : hit[hit.length - 1]!;
      return { scheduleCode: s.code, periodKey: p.key, dueOn: p.due };
    }
    for (const s of list) {
      const hit = periodsOf({ ...s, from: null, to: null }, `${year - 1}-01-01`, end).filter((p) => p.due >= plusDays(end, -92));
      if (hit.length) return { scheduleCode: s.code, periodKey: hit[hit.length - 1]!.key, dueOn: hit[hit.length - 1]!.due };
    }
  }
  const event = own.find((s) => s.cycle === 'IRREGULAR') ?? others.find((s) => s.cycle === 'IRREGULAR');
  return event ? { scheduleCode: event.code, periodKey: `SK-LS-${year}-M${mm}`, dueOn: submittedOn ?? end } : null;
}

/** The template offered for download: the three sheets with their headers. */
export async function templateBook(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const sheets: [string, string[]][] = [
    ['Theo dõi tuân thủ', ['STT', 'Tên báo cáo', 'Cơ sở pháp lý', 'Loại báo cáo', 'Bộ phận thực hiện', 'Nơi nhận báo cáo', 'Kênh nộp', 'Hạn nộp', 'Biểu mẫu', 'Lĩnh vực', 'Pháp nhân', 'Ghi chú']],
    ['Biểu rà soát thực trạng pháp lý', ['STT', 'Nhóm', 'Công việc', 'Mô tả thực trạng', 'Tỷ lệ đạt', 'Tỷ lệ tiêu chuẩn', 'Hồ sơ minh chứng', 'Cơ sở pháp lý', 'Đánh giá', 'Đề xuất', 'Pháp nhân', 'Ghi chú']],
    ['Điều kiện kinh doanh', ['STT', 'Khối', 'Công ty trực thuộc', 'Mảng kinh doanh', 'Quy định về giấy phép', 'Điều kiện kinh doanh', 'Cơ sở pháp lý', 'Check kiểm', 'Ghi chú']],
  ];
  for (const [name, cols] of sheets) {
    const ws = wb.addWorksheet(name);
    ws.addRow(cols).font = { bold: true };
    ws.columns.forEach((c) => { c.width = 22; });
  }
  wb.getWorksheet('Theo dõi tuân thủ')!.addRow([1, 'Báo cáo tình hình sử dụng lao động', 'Nghị định 145/2020/NĐ-CP', 'Nửa năm', 'Phòng Hành chính – Tổng hợp', 'Sở Lao động', 'Cổng dịch vụ công', 'Trước ngày 05 tháng sau kỳ', '', 'Lao động', 'CT', '']);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
