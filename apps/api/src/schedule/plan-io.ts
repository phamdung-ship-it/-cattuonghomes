import { fold } from '@home/server-kit';
import ExcelJS from 'exceljs';
import { XMLParser } from 'fast-xml-parser';
import type { ScheduleTrack } from '../generated/prisma/client';
import type { LinkType } from './plan';
import { TRACKS } from './template';

/**
 * Plan files in and out. MS Project's XML (MSPDI) is what MS Project, ProjectLibre and Primavera
 * read and write; its codes follow Microsoft's schema: link Type 0=FF 1=FS 2=SF 3=SS, lags in tenths
 * of a minute, durations as PTnH0M0S over an 8-hour day. Binary .mpp needs Java (MPXJ), so users
 * «Save As › XML» in MS Project instead.
 */

export const TRACK_LABEL: Record<ScheduleTrack, string> = {
  MANAGEMENT: 'Quản lý dự án',
  LEGAL: 'Pháp lý',
  DESIGN: 'Thiết kế',
  TENDER: 'Đấu thầu',
  CONSTRUCTION: 'Thi công',
  SALES: 'Bán hàng',
  HANDOVER: 'Bàn giao',
};

export interface ExportRow {
  id: string;
  wbs: string;
  depth: number;
  name: string;
  track: ScheduleTrack;
  summary: boolean;
  milestone: boolean;
  duration: number | null;
  startsOn: string | null;
  endsOn: string | null;
  constraintOn: string | null;
  actualStart: string | null;
  actualFinish: string | null;
  progress: number;
  ownerTitle: string | null;
  links: { id: string; type: LinkType; lag: number; wbs: string }[];
}

export interface ImportLine {
  key: string;
  level: number;
  name: string;
  track: ScheduleTrack;
  duration: number | null;
  milestone: boolean;
  constraintOn: string | null;
  owner: string | null;
  links: { key: string; type: LinkType; lag: number }[];
}

const MINUTES_PER_DAY = 480;
const LAG_PER_DAY = MINUTES_PER_DAY * 10;
const MSP_TYPE: Record<LinkType, number> = { FF: 0, FS: 1, SF: 2, SS: 3 };
const FROM_MSP: Record<number, LinkType> = { 0: 'FF', 1: 'FS', 2: 'SF', 3: 'SS' };

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const el = (tag: string, value: string | number) => `<${tag}>${typeof value === 'string' ? esc(value) : value}</${tag}>`;

/** Track labels become level-1 summary lines, the way MS Project users group phases; import strips them again. */
export function toMspdi(project: { code: string; name: string; displayName: string | null; workWeek: number[] }, rows: ExportRow[], holidays: { day: string; name: string }[]): string {
  const start = rows.map((r) => r.startsOn).filter((d): d is string => !!d).sort()[0] ?? new Date().toISOString().slice(0, 10);
  const uid = new Map<string, number>();
  const ordered: { row: ExportRow | null; track: ScheduleTrack; level: number; wbs: string }[] = [];
  TRACKS.forEach((track) => {
    const mine = rows.filter((r) => r.track === track);
    if (!mine.length) return;
    const n = ordered.filter((o) => !o.row).length + 1;
    ordered.push({ row: null, track, level: 1, wbs: String(n) });
    // The plan's own WBS restarts under each group, so the file reads 1.1, 1.2…, 2.1…
    let top = 0;
    const prefix = new Map<string, string>();
    for (const r of mine) {
      const parentWbs = r.wbs.split('.').slice(0, -1).join('.');
      const wbs = r.depth === 0 ? `${n}.${++top}` : `${prefix.get(parentWbs)}.${r.wbs.split('.').at(-1)}`;
      prefix.set(r.wbs, wbs);
      ordered.push({ row: r, track, level: r.depth + 2, wbs });
    }
  });
  ordered.forEach((o, i) => o.row && uid.set(o.row.id, i + 1));
  const seats = [...new Set(rows.map((r) => r.ownerTitle).filter((t): t is string => !!t))];

  const tasks = ordered.map((o, i) => {
    const r = o.row;
    const id = i + 1;
    const group = !r;
    const span = group ? rows.filter((x) => x.track === o.track && x.startsOn) : [];
    const s = r ? r.startsOn : span.map((x) => x.startsOn!).sort()[0] ?? null;
    const f = r ? r.endsOn : span.map((x) => x.endsOn!).sort().at(-1) ?? null;
    const days = r?.milestone ? 0 : r?.duration ?? 1;
    const parts = [
      el('UID', id), el('ID', id), el('Name', r ? r.name : TRACK_LABEL[o.track]), el('Type', 1), el('IsNull', 0),
      el('WBS', o.wbs), el('OutlineNumber', o.wbs), el('OutlineLevel', o.level),
      s ? el('Start', `${s}T08:00:00`) : '', f ? el('Finish', `${f}T${r?.milestone ? '08' : '17'}:00:00`) : '',
      el('Duration', `PT${days * 8}H0M0S`), el('DurationFormat', 7), el('Manual', 0),
      el('Milestone', r?.milestone ? 1 : 0), el('Summary', group || r?.summary ? 1 : 0),
      el('PercentComplete', r ? r.progress : 0),
      r?.actualStart ? el('ActualStart', `${r.actualStart}T08:00:00`) : '',
      r?.actualFinish ? el('ActualFinish', `${r.actualFinish}T17:00:00`) : '',
      r?.constraintOn ? el('ConstraintType', 4) + el('ConstraintDate', `${r.constraintOn}T08:00:00`) : el('ConstraintType', 0),
      ...(r?.links ?? []).filter((k) => uid.has(k.id)).map((k) => `<PredecessorLink>${el('PredecessorUID', uid.get(k.id)!)}${el('Type', MSP_TYPE[k.type])}${el('CrossProject', 0)}${el('LinkLag', k.lag * LAG_PER_DAY)}${el('LagFormat', 7)}</PredecessorLink>`),
    ];
    return `<Task>${parts.join('')}</Task>`;
  });

  // DayType 1 is Sunday; the project keeps ISO weekdays (7 is Sunday).
  const weekDays = [1, 2, 3, 4, 5, 6, 7].map((type) => {
    const iso = type === 1 ? 7 : type - 1;
    const working = project.workWeek.includes(iso);
    const times = working ? '<WorkingTimes><WorkingTime><FromTime>08:00:00</FromTime><ToTime>12:00:00</ToTime></WorkingTime><WorkingTime><FromTime>13:00:00</FromTime><ToTime>17:00:00</ToTime></WorkingTime></WorkingTimes>' : '';
    return `<WeekDay>${el('DayType', type)}${el('DayWorking', working ? 1 : 0)}${times}</WeekDay>`;
  });
  const exceptions = holidays.map((h) => `<WeekDay>${el('DayType', 0)}${el('DayWorking', 0)}<TimePeriod>${el('FromDate', `${h.day}T00:00:00`)}${el('ToDate', `${h.day}T23:59:00`)}</TimePeriod></WeekDay>`);
  const resources = seats.map((name, i) => `<Resource>${el('UID', i + 1)}${el('ID', i + 1)}${el('Name', name)}${el('Type', 1)}</Resource>`);
  const assignments = ordered
    .filter((o) => o.row?.ownerTitle && !o.row.summary)
    .map((o, i) => `<Assignment>${el('UID', i + 1)}${el('TaskUID', uid.get(o.row!.id)!)}${el('ResourceUID', seats.indexOf(o.row!.ownerTitle!) + 1)}${el('Units', 1)}</Assignment>`);
  const title = `${project.code} · ${project.displayName ?? project.name}`;
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Project xmlns="http://schemas.microsoft.com/project">',
    el('SaveVersion', 14), el('Name', `${title}.xml`), el('Title', title), el('ScheduleFromStart', 1),
    el('StartDate', `${start}T08:00:00`), el('CalendarUID', 1),
    el('DefaultStartTime', '08:00:00'), el('DefaultFinishTime', '17:00:00'),
    el('MinutesPerDay', MINUTES_PER_DAY), el('MinutesPerWeek', MINUTES_PER_DAY * project.workWeek.length), el('DaysPerMonth', Math.round(project.workWeek.length * 4.33)),
    `<Calendars><Calendar>${el('UID', 1)}${el('Name', 'Lịch công trường')}${el('IsBaseCalendar', 1)}<WeekDays>${weekDays.join('')}${exceptions.join('')}</WeekDays></Calendar></Calendars>`,
    `<Tasks>${tasks.join('')}</Tasks>`,
    `<Resources>${resources.join('')}</Resources>`,
    `<Assignments>${assignments.join('')}</Assignments>`,
    '</Project>',
  ].join('\n');
}

const list = <T>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const datePart = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);

/** Working days in an MSPDI duration such as PT24H0M0S or P3DT0H0M0S. */
export function mspDays(v: unknown, minutesPerDay = MINUTES_PER_DAY): number | null {
  const m = typeof v === 'string' ? /^P(?:(\d+(?:\.\d+)?)D)?T?(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?/.exec(v) : null;
  if (!m) return null;
  const minutes = Number(m[1] ?? 0) * minutesPerDay + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
  return Math.round(minutes / minutesPerDay);
}

/** Which track a line belongs to, from the nearest group it sits under; building work when nothing says. */
export function trackOf(names: string[], fallback: ScheduleTrack = 'CONSTRUCTION'): ScheduleTrack {
  for (const n of names) {
    const hit = TRACKS.find((t) => fold(TRACK_LABEL[t]) === fold(n));
    if (hit) return hit;
  }
  for (const n of names) {
    const f = fold(n);
    if (/phap ly|giai phong mat bang|chu truong|giay phep/.test(f)) return 'LEGAL';
    if (/thiet ke/.test(f)) return 'DESIGN';
    if (/dau thau|lua chon nha thau|goi thau/.test(f)) return 'TENDER';
    if (/ban hang|kinh doanh|mo ban/.test(f)) return 'SALES';
    if (/ban giao|nghiem thu hoan thanh|so do/.test(f)) return 'HANDOVER';
  }
  return fallback;
}

export function fromMspdi(xml: string): ImportLine[] {
  const doc = new XMLParser({ ignoreAttributes: true, parseTagValue: false, isArray: (name) => ['Task', 'PredecessorLink', 'Resource', 'Assignment'].includes(name) }).parse(xml) as { Project?: Record<string, unknown> };
  const p = doc.Project;
  if (!p) throw new Error('not MSPDI');
  const perDay = Number(p.MinutesPerDay) || MINUTES_PER_DAY;
  const raw = list((p.Tasks as { Task?: Record<string, unknown>[] } | undefined)?.Task).filter((t) => String(t.UID) !== '0' && String(t.IsNull ?? '0') !== '1' && String(t.Name ?? '').trim());
  const resources = new Map(list((p.Resources as { Resource?: Record<string, unknown>[] } | undefined)?.Resource).map((r) => [String(r.UID), String(r.Name ?? '')]));
  const ownerOf = new Map<string, string>();
  for (const a of list((p.Assignments as { Assignment?: Record<string, unknown>[] } | undefined)?.Assignment)) {
    const name = resources.get(String(a.ResourceUID));
    if (name && !ownerOf.has(String(a.TaskUID))) ownerOf.set(String(a.TaskUID), name);
  }
  // A level-1 group named after a track only says which track its lines belong to.
  const groupKeys = new Set(raw.filter((t, i) => Number(t.OutlineLevel) === 1 && String(t.Summary) === '1' && TRACKS.some((k) => fold(TRACK_LABEL[k]) === fold(String(t.Name))) && Number(raw[i + 1]?.OutlineLevel) === 2).map((t) => String(t.UID)));
  const stack: { level: number; name: string }[] = [];
  const out: ImportLine[] = [];
  let shift = 0;
  for (const t of raw) {
    const level = Number(t.OutlineLevel) || 1;
    while (stack.length && stack.at(-1)!.level >= level) stack.pop();
    stack.push({ level, name: String(t.Name) });
    if (level === 1) shift = groupKeys.has(String(t.UID)) ? 1 : 0;
    if (groupKeys.has(String(t.UID))) continue;
    const milestone = String(t.Milestone) === '1';
    const links = list(t.PredecessorLink as Record<string, unknown>[] | undefined).map((k) => ({
      key: String(k.PredecessorUID),
      type: FROM_MSP[Number(k.Type ?? 1)] ?? 'FS',
      // Percent lags (format 19/20) have no day value; they are dropped rather than guessed.
      lag: [19, 20].includes(Number(k.LagFormat)) ? 0 : Math.round(Number(k.LinkLag ?? 0) / (perDay * 10)),
    })).filter((k) => !groupKeys.has(k.key));
    const constraint = [2, 4].includes(Number(t.ConstraintType)) ? datePart(t.ConstraintDate) : null;
    out.push({
      key: String(t.UID),
      level: level - shift,
      name: String(t.Name).trim(),
      track: trackOf([...stack].reverse().map((s) => s.name)),
      duration: milestone ? 0 : mspDays(t.Duration, perDay),
      milestone,
      // A line with nothing before it keeps the start MS Project gave it.
      constraintOn: constraint ?? (links.length ? null : datePart(t.Start)),
      owner: ownerOf.get(String(t.UID)) ?? null,
      links,
    });
  }
  return out;
}

const HEADER = ['WBS', 'Công việc', 'Nhóm', 'Thời lượng (ngày làm việc)', 'Bắt đầu', 'Kết thúc', 'Việc trước', 'Phụ trách', 'Mốc', '% hoàn thành'];

/** MS Project's predecessor notation by WBS: «1.2», «1.3SS+2», «2.1FF-1». */
export const linkText = (k: { wbs: string; type: LinkType; lag: number }) => `${k.wbs}${k.type === 'FS' && !k.lag ? '' : k.type}${k.lag ? (k.lag > 0 ? `+${k.lag}` : k.lag) : ''}`;

export async function toWorkbook(project: { code: string; name: string; displayName: string | null }, rows: ExportRow[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Kế hoạch tổng thể');
  ws.addRow([`Kế hoạch tổng thể · ${project.code} · ${project.displayName ?? project.name}`]).font = { bold: true, size: 13 };
  const head = ws.addRow(HEADER);
  head.font = { bold: true };
  const asDate = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`) : null);
  for (const r of rows) {
    const line = ws.addRow([r.wbs, r.name, TRACK_LABEL[r.track], r.duration, asDate(r.startsOn), asDate(r.endsOn), r.links.map(linkText).join(', '), r.ownerTitle, r.milestone ? 'x' : '', r.progress]);
    line.getCell(2).alignment = { indent: r.depth * 2 };
    if (r.summary) line.font = { bold: true };
  }
  ws.getColumn(5).numFmt = 'dd/mm/yyyy';
  ws.getColumn(6).numFmt = 'dd/mm/yyyy';
  [10, 55, 12, 14, 12, 12, 22, 40, 6, 12].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  ws.views = [{ state: 'frozen', ySplit: 2 }];
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const cellText = (v: ExcelJS.CellValue): string => {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  // ExcelJS drops a cached result of 0 and keeps only the formula; read that cell as empty, not «[object Object]».
  if (typeof v === 'object' && ('result' in v || 'formula' in v || 'sharedFormula' in v)) return cellText(v.result as ExcelJS.CellValue);
  if (typeof v === 'object' && 'richText' in v) return v.richText.map((t) => t.text).join('');
  if (typeof v === 'object' && 'text' in v) return String(v.text);
  return String(v).trim();
};

const vnDate = (s: string) => {
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  return m ? `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}` : null;
};

/** The sheet `toWorkbook` writes, after PMO edits it: rows by WBS, «Việc trước» in MS Project notation. */
export async function fromWorkbook(buffer: Buffer): Promise<ImportLine[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  if (!ws) return [];
  let headerRow = 0;
  ws.eachRow((row, n) => {
    if (!headerRow && fold(cellText(row.getCell(2).value)) === fold(HEADER[1]!)) headerRow = n;
  });
  if (!headerRow) throw new Error('no header');
  const out: ImportLine[] = [];
  const parents: { level: number; track: ScheduleTrack }[] = [];
  for (let n = headerRow + 1; n <= ws.rowCount; n++) {
    const c = (i: number) => cellText(ws.getRow(n).getCell(i).value);
    const name = c(2);
    if (!name) continue;
    const wbs = c(1) || String(out.length + 1);
    const level = wbs.split('.').length;
    while (parents.length && parents.at(-1)!.level >= level) parents.pop();
    const track = TRACKS.find((t) => fold(TRACK_LABEL[t]) === fold(c(3))) ?? parents.at(-1)?.track ?? trackOf([name]);
    parents.push({ level, track });
    const links = c(7)
      .split(/[,;]/)
      .map((s) => /^\s*([\d.]+?)(FS|SS|FF|SF)?([+-]\d+)?\s*$/i.exec(s))
      .filter((m): m is RegExpExecArray => !!m)
      .map((m) => ({ key: m[1]!, type: (m[2]?.toUpperCase() ?? 'FS') as LinkType, lag: Number(m[3] ?? 0) }));
    const milestone = !!c(9) || c(4) === '0';
    out.push({
      key: wbs, level, name, track,
      duration: milestone ? 0 : c(4) ? Math.max(0, Math.round(Number(c(4).replace(',', '.')))) || null : null,
      milestone,
      constraintOn: links.length ? null : vnDate(c(5)),
      owner: c(8) || null,
      links,
    });
  }
  return out;
}
