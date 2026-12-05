/**
 * Loads Pháp chế's reference workbooks (03_Du_lieu_tham_chieu of the CTG One spec) for Khối Home's five legal entities:
 * the entity record and its registration history, powers of attorney, compliance duties, licences and conditions.
 * The workbooks cover the whole group; only rows matched with certainty to CT, TN, TD, DHP, TNT or the Khối are kept.
 *
 * Two steps, so the workbooks never leave the workstation:
 *   npx tsx scripts/load-legal-reference.ts prepare <folder> <out.json>
 *   npx tsx --env-file-if-exists=.env scripts/load-legal-reference.ts apply <file.json> [--apply] [--as=<username>]
 *
 * `prepare` writes only the fields to load, never an ID number, plus every row it left out and why. `apply` is a dry run
 * unless --apply is given, and adds only what is not there yet, so it can run twice.
 */
import ExcelJS from 'exceljs';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { searchText } from '@home/server-kit';
import { newPrisma } from '../src/db';
import type { Prisma } from '../src/generated/prisma/client';
import { today } from '../src/legal/common';
import { nextCode } from '../src/sale/common';

type Recurrence = 'ONCE' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY';

const PROOF_NOTE = 'Sổ theo dõi ĐKKD của Pháp chế';
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The five entities by tax code, so a renamed company still matches; `history` is its sheet in the ĐKKD workbook. */
const ENTITIES = [
  { code: 'CT', taxCode: '2300208362', history: 'Cát Tường', poa: 'CT' },
  { code: 'TN', taxCode: '2300280062', history: 'Thống Nhất', poa: 'Thống Nhất' },
  { code: 'TD', taxCode: '2300943739', history: 'Tiến Đạt', poa: null },
  { code: 'DHP', taxCode: '2300982047', history: 'Đại Hưng Phát', poa: 'Đại Hưng Phát' },
  // The «QLN» sheet is TNT: its title is «Công ty TNHH QLN TNT» and its last rows give the 80 tỷ capital and the three
  // members of «Cty đang hoạt động».
  { code: 'TNT', taxCode: '2301017716', history: 'QLN', poa: null },
];

/** «Cty đang hoạt động» writes «Phạm Hòa Nam» once; the QLN history names him «Phạm Hoài Nam» in four rows up to lần 17. */
const NAME_FIXES: Record<string, string> = { 'Phạm Hòa Nam': 'Phạm Hoài Nam' };

/** «Bộ phận thực hiện» → the Home seat that files the duty; anything else goes to Pháp chế and is reported. */
const SEATS: Record<string, string> = { pc: 'HOME-ADM-02', 'phap che': 'HOME-ADM-02', hcns: 'HOME-ADM-03', tckt: 'HOME-FIN-02', qlda: 'HOME-PMO-02', pkd: 'HOME-SAL-02' };
const DEFAULT_SEAT = 'HOME-ADM-02';
const PERIOD = { MONTHLY: 'tháng', QUARTERLY: 'quý', HALF_YEARLY: '6 tháng', YEARLY: 'năm', ONCE: 'một lần' } as const;

export const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/\s+/g, ' ').trim();
const clean = (s: string) => s.normalize('NFC').replace(/\r/g, '').split('\n').map((l) => l.replace(/[ \t\u00a0]+/g, ' ').trim()).filter(Boolean).join('\n');
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const monthDays = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** A full date from a cell: a date cell, or «12/3/2024» read day first. A year alone or anything else is null. */
export function parseDay(v: unknown): string | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (DAY.test(s)) return s;
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return mo >= 1 && mo <= 12 && d >= 1 && d <= monthDays(y, mo) ? iso(y, mo, d) : null;
}

/**
 * How often a duty recurs, from a column header or a phrase: «Tháng», «hằng tháng», «01 tháng/lần» are monthly, and so on.
 * «6 tháng» is HALF_YEARLY, which Home has no period for: the loader keeps it as a yearly duty for each due date stated.
 */
export function parseRecurrence(text: string): Recurrence | 'HALF_YEARLY' | null {
  const f = fold(text);
  if (/\b6 thang\b/.test(f)) return 'HALF_YEARLY';
  if (/^quy$|\bhang quy\b|\b0?3 thang ?\/ ?(1 )?lan\b/.test(f)) return 'QUARTERLY';
  if (/^thang$|\bhang thang\b|\b0?1 thang ?\/ ?(1 )?lan\b/.test(f)) return 'MONTHLY';
  if (/^nam$|\bhang nam\b|\b0?1 lan ?\/ ?nam\b|\bmoi nam\b/.test(f)) return 'YEARLY';
  return null;
}

/**
 * The next due dates on or after `from` that a deadline phrase gives for a recurrence: «ngày 20 hàng tháng», «ngày cuối
 * cùng của tháng đầu tiên trong quý», «15/06», «05/1; 05/7», «Tháng 6 hàng năm» (the month's last day), «90 ngày kể từ
 * ngày kết thúc kỳ kế toán năm». A full date («15/12/2026») is taken as written. Empty when the phrase gives no date.
 */
export function dueDates(text: string, recurrence: Recurrence | 'HALF_YEARLY', from: string): string[] {
  const f = fold(text);
  const [y0, m0, d0] = from.split('-').map(Number) as [number, number, number];
  const full = [...text.matchAll(/(\d{1,2})\/(\d{1,2})\/(\d{4})/g)].map((m) => parseDay(m[0])).filter((x): x is string => !!x);
  if (full.length) return [full[full.length - 1]!];
  const yearly = (m: number, d: number) => {
    const day = Math.min(d, monthDays(y0, m));
    return iso(y0, m, day) >= from ? iso(y0, m, day) : iso(y0 + 1, m, Math.min(d, monthDays(y0 + 1, m)));
  };
  if (recurrence === 'MONTHLY') {
    const m = /ngay ?(\d{1,2})(?: ?- ?(\d{1,2}))?/.exec(f);
    if (!m) return [];
    const d = Number(m[2] ?? m[1]);
    for (let i = 0; i < 2; i++) {
      const y = y0 + Math.floor((m0 - 1 + i) / 12);
      const mo = ((m0 - 1 + i) % 12) + 1;
      const at = iso(y, mo, Math.min(d, monthDays(y, mo)));
      if (at >= from) return [at];
    }
    return [];
  }
  if (recurrence === 'QUARTERLY') {
    let months: number[];
    let d: number | null;
    if (/cuoi cung cua thang dau tien (trong|cua) quy/.test(f)) [months, d] = [[1, 4, 7, 10], null];
    else {
      const m = /ngay ?(\d{1,2}) ?(cua )?thang cuoi quy/.exec(f);
      if (!m) return [];
      [months, d] = [[3, 6, 9, 12], Number(m[1])];
    }
    const all = [y0, y0 + 1].flatMap((y) => months.map((mo) => iso(y, mo, Math.min(d ?? 31, monthDays(y, mo)))));
    return [all.find((x) => x >= from)!];
  }
  const after = /(\d{1,3}) ngay ke tu ngay ket thuc (ky ke toan |nam tai chinh)/.exec(f);
  if (after) {
    const at = new Date(Date.UTC(y0, 11, 31) + Number(after[1]) * 86400e3);
    return [yearly(at.getUTCMonth() + 1, at.getUTCDate())];
  }
  const short = [...f.matchAll(/(?<![\d/])(\d{1,2})\/(\d{1,2})(?![\d/])/g)].map((m) => [Number(m[1]), Number(m[2])] as const).filter(([d, m]) => m >= 1 && m <= 12 && d >= 1 && d <= 31);
  if (short.length) return [...new Set(short.map(([d, m]) => yearly(m, d)))];
  const month = /\bthang ?(\d{1,2})\b(?! ?\/)/.exec(f);
  if (month && Number(month[1]) >= 1 && Number(month[1]) <= 12) return [yearly(Number(month[1]), 31)];
  return [];
}

interface Skipped { source: string; row: string; what: string; why: string }
interface EntityOut {
  code: string; taxCode: string; nameInSheet: string; validFrom: string;
  profile: Record<string, string>;
  officers: { role: string; name: string }[];
  members: { memberKind: string; name: string; capital: string; pct: number }[];
  changes: { title: string; types: string[]; on: string; note: string }[];
}
interface AuthorityOut { entityCode: string; number: string; grantor: string; granteeName: string; scope: string; validFrom: string; validTo: string | null; ended: boolean }
interface DutyOut { title: string; kind: string; authority: string; basis: string; recurrence: Recurrence; dueOn: string; ownerSeat: string; entityCode: string | null; department: string }
interface RecordOut { kind: string; name: string; entityCode: string; number: string; issuer: string; issuedOn: string | null; expiresOn: string | null; note: string }
interface Prepared { preparedOn: string; seats: Record<string, string>; entities: EntityOut[]; authorities: AuthorityOut[]; duties: DutyOut[]; records: RecordOut[]; skipped: Skipped[] }

const value = (v: ExcelJS.CellValue): unknown => (v && typeof v === 'object' && !(v instanceof Date) && 'result' in v ? v.result : v);
function text(v: ExcelJS.CellValue): string {
  const x = value(v);
  if (x == null) return '';
  if (x instanceof Date) return x.toISOString().slice(0, 10);
  if (typeof x === 'object') {
    if ('richText' in x) return clean((x as ExcelJS.CellRichTextValue).richText.map((t) => t.text).join(''));
    if ('text' in x) return clean(String((x as { text: unknown }).text));
    return '';
  }
  return clean(String(x));
}
/** A cell's own value: a cell merged into the one above reads empty, so a tick is not counted twice. */
const own = (ws: ExcelJS.Worksheet, r: number, c: number) => {
  const cell = ws.getCell(r, c);
  return cell.isMerged && cell.master.address !== cell.address ? '' : text(cell.value);
};
const at = (ws: ExcelJS.Worksheet, r: number, c: number) => text(ws.getCell(r, c).value);

async function book(folder: string, prefix: string) {
  const name = readdirSync(folder).find((f) => fold(f).startsWith(prefix) && f.endsWith('.xlsx'));
  if (!name) throw new Error(`Missing workbook «${prefix}…» in ${folder}`);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(join(folder, name));
  const sheet = (title: string) => {
    const ws = wb.worksheets.find((w) => fold(w.name) === fold(title));
    if (!ws) throw new Error(`Missing sheet «${title}» in ${name}`);
    return ws;
  };
  return { name: name.normalize('NFC'), sheet };
}

/** Drops ID papers from a change's text; a row about a representative's own details keeps only its title. */
function changeNote(title: string, before: string, after: string): string {
  const personal = /cccd|cmnd|cmtnd|thong tin nddtpl/;
  if (personal.test(fold(title))) return '';
  const keep = (s: string) => s.split('\n').filter((l) => !personal.test(fold(l))).join('\n').replace(/\d{9,}/g, '…');
  const [b, a] = [keep(before), keep(after)];
  return [b && `Nội dung cũ:\n${b}`, a && `Nội dung mới:\n${a}`].filter(Boolean).join('\n');
}

function changeTypes(title: string): string[] {
  const f = fold(title);
  const rules: [RegExp, string][] = [
    [/\bvon\b/, 'CAPITAL'], [/thanh vien|tvien|\btv\b|chuyen nhuong|co dong|co phan|\bcsh\b/, 'MEMBERS'], [/nddt?pl|ndd|dai dien/, 'LEGAL_REP'],
    [/giam doc|chuc danh/, 'MANAGERS'], [/dia chi|tru so/, 'ADDRESS'], [/nganh nghe/, 'LINES'], [/loai hinh/, 'FORM'], [/\bten\b|cccd|thong tin/, 'INFO'],
  ];
  const types = rules.filter(([re]) => re.test(f)).map(([, t]) => t);
  return types.length ? [...new Set(types)] : ['OTHER'];
}

/** «0,51», «73,5%», «33,334%» → percent. */
function percent(v: ExcelJS.CellValue): number | null {
  const x = value(v);
  if (typeof x === 'number') return x <= 1 ? Math.round(x * 1e6) / 1e4 : x;
  const m = /^([\d.,]+)\s*%$/.exec(text(v));
  return m ? Number(m[1]!.replace(',', '.')) : null;
}
const money = (v: ExcelJS.CellValue) => {
  const x = value(v);
  return typeof x === 'number' && Number.isInteger(x) ? x : null;
};

async function prepareEntities(folder: string, out: Prepared) {
  const { name, sheet } = await book(folder, '3. theo doi dkkd');
  const ws = sheet('Cty đang hoạt động');
  const source = `${name} › Cty đang hoạt động`;
  for (const e of ENTITIES) {
    let first = 0;
    for (let r = 5; r <= ws.rowCount; r++) if (own(ws, r, 3).replace(/\s/g, '') === e.taxCode) first = r;
    if (!first) {
      out.skipped.push({ source, row: '', what: e.code, why: `Không thấy MST ${e.taxCode}` });
      continue;
    }
    let last = first;
    while (last < ws.rowCount && !own(ws, last + 1, 1) && !own(ws, last + 1, 2) && at(ws, last + 1, 9)) last++;
    const companyName = at(ws, first, 2);

    const hist = sheet(e.history);
    const hsource = `${name} › ${hist.name}`;
    const changes: EntityOut['changes'] = [];
    let latest: { on: string; title: string } | null = null;
    for (let r = 4; r <= hist.rowCount; r++) {
      const title = at(hist, r, 2);
      if (!title) continue;
      const before = at(hist, r, 3);
      const after = at(hist, r, 4);
      const on = parseDay(value(hist.getCell(r, 5).value));
      if (!on) {
        out.skipped.push({ source: hsource, row: String(r), what: title, why: at(hist, r, 5) ? `Ngày «${at(hist, r, 5)}» không đủ ngày tháng năm` : before || after ? 'Không ghi ngày thay đổi' : 'Không có nội dung và ngày thay đổi' });
        continue;
      }
      changes.push({ title: title.replace(/\n/g, ' ').slice(0, 300), types: changeTypes(title), on, note: changeNote(title, before, after) });
      if (!latest || on > latest.on) latest = { on, title };
    }
    if (!latest) {
      out.skipped.push({ source: hsource, row: '', what: e.code, why: 'Sổ lịch sử không có dòng nào có ngày: không biết hồ sơ hiện tại có hiệu lực từ ngày nào' });
      continue;
    }

    const capital = money(ws.getCell(first, 8).value);
    const members: EntityOut['members'] = [];
    for (let r = first; r <= last; r++) {
      const memberName = at(ws, r, 9).replace(/\s*\([\d.,]+\s*%\)\s*$/, '');
      if (memberName) members.push({ memberKind: /^(cong ty|ctcp|ct tnhh|ct )/.test(fold(memberName)) ? 'ORG' : 'PERSON', name: memberName, capital: String(money(ws.getCell(r, 11).value) ?? ''), pct: percent(ws.getCell(r, 10).value) ?? NaN });
    }
    const sum = members.reduce((s, m) => s + Number(m.capital || NaN), 0);
    const consistent = capital !== null && sum === capital && members.every((m) => m.capital && Math.abs((capital * m.pct) / 100 - Number(m.capital)) <= 1e6);
    if (!consistent) {
      out.skipped.push({ source, row: `${first}-${last}`, what: `${e.code}: thành viên, cổ đông`, why: `Tỷ lệ và giá trị góp không khớp vốn điều lệ (${members.map((m) => `${m.name} ${m.pct}% = ${m.capital}`).join('; ')}; vốn ${capital})` });
    }

    const f = fold(companyName);
    const form = /\bcp\b|co phan|ctcp/.test(f) ? 'JSC' : /tnhh/.test(f) ? (members.length > 1 ? 'LLC2' : members.length === 1 ? 'LLC1' : '') : '';
    const regNo = /^l\w{1,2} (\d+)\b/.exec(fold(latest.title))?.[1];
    const profile: Record<string, string> = {
      ...(form && { form }),
      ...(fold(at(ws, first, 12)) === 'dang hoat dong' && { status: 'ACTIVE' }),
      ...(at(ws, first, 4) && { address: at(ws, first, 4) }),
      ...(capital !== null && { charterCapital: String(capital) }),
      ...(regNo && { regChangeNo: regNo, regChangeOn: latest.on }),
    };
    const people = (s: string) => s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean).map((x) => NAME_FIXES[x] ?? x);
    const officers = [
      ...people(at(ws, first, 5)).map((n) => ({ role: 'CHAIRMAN', name: n })),
      ...people(at(ws, first, 6)).map((n) => ({ role: 'LEGAL_REP', name: n })),
      ...people(at(ws, first, 7)).map((n) => ({ role: 'CHIEF_ACCOUNTANT', name: n })),
    ];
    out.entities.push({ code: e.code, taxCode: e.taxCode, nameInSheet: companyName, validFrom: latest.on, profile, officers, members: consistent ? members : [], changes });
  }
}

async function prepareAuthorities(folder: string, out: Prepared) {
  const { name, sheet } = await book(folder, 'ds theo doi uq');
  for (const e of ENTITIES.filter((x) => x.poa)) {
    const ws = sheet(e.poa!);
    const source = `${name} › ${ws.name}`;
    let header = 0;
    for (let r = 1; r <= 5 && !header; r++) if (fold(at(ws, r, 1)) === 'stt') header = r;
    const rows: { r: number; cells: string[]; date: unknown; scope: string[] }[] = [];
    for (let r = header + 1; r <= ws.rowCount; r++) {
      const cells = Array.from({ length: 10 }, (_, i) => at(ws, r, i + 1));
      if (!cells.some(Boolean)) continue;
      const head = [0, 1, 2, 3, 4, 6].some((i) => cells[i]);
      if (!head && rows.length) rows[rows.length - 1]!.scope.push(cells[8]!);
      else rows.push({ r, cells, date: value(ws.getCell(r, 4).value), scope: [cells[8]!] });
    }
    const seen = new Set<string>();
    for (const { r, cells, date, scope } of rows) {
      const [, , number, dateText, grantor, grantorTitle, grantee, granteeTitle, , validity] = cells as string[];
      const what = `${number || '(không số)'} · ${grantee}`;
      const validFrom = parseDay(date);
      const body = scope.filter(Boolean).join('\n');
      if (/cham dut uy quyen/.test(fold(body))) { out.skipped.push({ source, row: String(r), what, why: 'Thông báo chấm dứt ủy quyền, không phải ủy quyền: không rõ chấm dứt văn bản nào' }); continue; }
      if (!number) { out.skipped.push({ source, row: String(r), what, why: 'Không có số văn bản' }); continue; }
      if (!validFrom) { out.skipped.push({ source, row: String(r), what, why: dateText ? `Ngày «${dateText}» không đủ ngày tháng năm` : 'Không ghi ngày' }); continue; }
      if (!grantee || !grantor) { out.skipped.push({ source, row: String(r), what, why: 'Thiếu người ủy quyền hoặc người được ủy quyền' }); continue; }
      const validTo = parseDay(value(ws.getCell(r, 10).value));
      const key = `${number}|${fold(grantee)}|${validFrom}`;
      if (seen.has(key)) { out.skipped.push({ source, row: String(r), what, why: 'Trùng dòng trên (cùng số, người được ủy quyền và ngày)' }); continue; }
      seen.add(key);
      const ended = fold(validity) === 'het hieu luc';
      const notes = [!validTo && validity && !ended ? `Hiệu lực: ${validity}` : '', granteeTitle ? `Chức vụ người được ủy quyền: ${granteeTitle}` : ''].filter(Boolean);
      out.authorities.push({
        entityCode: e.code, number, grantor: grantorTitle ? `${grantor} – ${grantorTitle}` : grantor, granteeName: grantee,
        scope: [body || '(không ghi nội dung)', ...notes].join('\n').slice(0, 4000), validFrom, validTo, ended,
      });
    }
  }
}

async function prepareDuties(folder: string, out: Prepared, t: string) {
  const { name, sheet } = await book(folder, '1. cspl');
  const ws = sheet('Theo dõi tuân thủ');
  const source = `${name} › ${ws.name}`;
  const labels = [4, 5, 6, 7, 8].map((c) => ({ c, label: at(ws, 3, c) }));
  const found: (DutyOut & { base: string; label: string })[] = [];
  for (let r = 5; r <= ws.rowCount; r++) {
    const title = at(ws, r, 2);
    if (!title) {
      if (at(ws, r, 1) && !/^\d+$/.test(at(ws, r, 1)) && !/^linh vuc|^thuc hien/.test(fold(at(ws, r, 1)))) out.skipped.push({ source, row: String(r), what: at(ws, r, 1), why: 'Không có tên báo cáo' });
      continue;
    }
    const group = at(ws, r, 1).split('\n').slice(1).join(' ');
    const base = group ? `${group.charAt(0)}${group.slice(1).toLowerCase()} – ${title}` : title;
    const ticks = labels.filter(({ c }) => own(ws, r, c));
    const merged = ws.getCell(r, 2).isMerged && ws.getCell(r, 2).master.address !== ws.getCell(r, 2).address;
    const raw = fold([title, at(ws, r, 10), at(ws, r, 11), at(ws, r, 12)].join(' '));
    if (/jutech|dong y/.test(raw)) { out.skipped.push({ source, row: String(r), what: title, why: 'Thuộc cơ sở ngoài Khối Home (cụm công nghiệp Jutech, hoặc chỉ mảng Đông y)' }); continue; }
    if (!ticks.length) {
      if (!merged) out.skipped.push({ source, row: String(r), what: title, why: 'Không đánh dấu kỳ báo cáo (tháng, quý, 6 tháng, năm, khác)' });
      continue;
    }
    const head = merged ? Number(ws.getCell(r, 2).master.row) : r;
    const dept = at(ws, r, 9) || at(ws, head, 9);
    const authority = at(ws, r, 10) || at(ws, head, 10);
    const due = at(ws, r, 11);
    const segments = due.split(/;\s*/);
    for (const { label } of ticks) {
      const rec = parseRecurrence(label);
      const seg = segments.find((s) => fold(s).startsWith(`${fold(label)}:`)) ?? due;
      if (!rec) { out.skipped.push({ source, row: String(r), what: `${title} (${label})`, why: `Kỳ «${label}», không có hạn cố định: «${due || 'không ghi hạn'}»` }); continue; }
      const dates = dueDates(seg, rec, t);
      if (!dates.length) { out.skipped.push({ source, row: String(r), what: `${title} (${label})`, why: `Không tính được hạn nộp từ «${seg || 'không ghi hạn'}»` }); continue; }
      for (const dueOn of dates) {
        const recurrence = rec === 'HALF_YEARLY' ? 'YEARLY' : rec;
        const twin = found.find((d) => d.base === base && d.recurrence === recurrence && d.dueOn === dueOn);
        if (twin) { out.skipped.push({ source, row: String(r), what: `${title} (${PERIOD[rec]})`, why: `Cùng hạn ${dueOn} với kỳ «${twin.label}»: gộp làm một nghĩa vụ hằng năm` }); continue; }
        found.push({
          base, label: dates.length > 1 ? `${PERIOD[rec]}, hạn ${dueOn.slice(8)}/${dueOn.slice(5, 7)}` : PERIOD[rec],
          title: base, kind: dutyKind(title), authority: authority.replace(/\n/g, ' ').slice(0, 200), basis: at(ws, r, 3).replace(/\n/g, ' ').slice(0, 500),
          recurrence, dueOn, ownerSeat: seatOf(dept, out), entityCode: /\bcts\b/.test(fold(title)) ? 'CT' : null, department: dept,
        });
      }
    }
    if (segments.some((s) => fold(s).startsWith('tuan:'))) out.skipped.push({ source, row: String(r), what: `${title} (tuần)`, why: 'Home chưa có kỳ hằng tuần' });
  }
  const count = new Map<string, number>();
  for (const d of found) count.set(d.base, (count.get(d.base) ?? 0) + 1);
  for (const { base, label, ...d } of found) out.duties.push({ ...d, title: (count.get(base)! > 1 ? `${base} (${label})` : base).slice(0, 300) });
}

function dutyKind(title: string) {
  const f = fold(title);
  if (/^cong bo|^cong khai|de cong khai/.test(f)) return 'DISCLOSURE';
  if (/bao cao|quyet toan|thong bao|bang can doi|thuyet minh|danh sach/.test(f)) return 'REPORT';
  return 'OTHER';
}

function seatOf(dept: string, out: Prepared) {
  const k = fold(dept);
  const seat = SEATS[k] ?? DEFAULT_SEAT;
  out.seats[dept || '(trống)'] = SEATS[k] ? seat : `${seat} (không rõ bộ phận)`;
  return seat;
}

/** «11. Danh mục tuân thủ PCCC+MT» is about one project; it is CT's only when the sheet names CT as the investor. */
async function preparePccc(folder: string, out: Prepared, t: string) {
  const { name, sheet } = await book(folder, '11. danh muc tuan thu pccc');
  const overview = sheet('Tong quan');
  const facts = new Map<string, string>();
  for (let r = 1; r <= overview.rowCount; r++) if (at(overview, r, 1)) facts.set(fold(at(overview, r, 1)), at(overview, r, 2));
  const owner = facts.get('chu du an/chu dau tu') ?? '';
  if (fold(owner) !== 'cong ty co phan cat tuong') {
    out.skipped.push({ source: `${name} › Tong quan`, row: '7', what: owner, why: 'Chủ đầu tư không phải Công ty CP Cát Tường: bỏ cả tệp' });
    return;
  }
  const project = /\(([^)]+)\)/.exec(facts.get('ten du an') ?? '')?.[1] ?? facts.get('ten du an') ?? '';
  const scale = facts.get('quy mo theo dtm') ?? '';
  out.records.push(
    { kind: 'OTHER', name: `Báo cáo ĐTM – ${project}`, entityCode: 'CT', number: '', issuer: '', issuedOn: null, expiresOn: null, note: scale ? `Quy mô theo ĐTM: ${scale}` : '' },
    { kind: 'LICENSE', name: `Giấy phép môi trường – ${project}`, entityCode: 'CT', number: '', issuer: '', issuedOn: null, expiresOn: null, note: [facts.get('du lieu gpmt/anh nguoi dung'), facts.get('quan trac nuoc thai')].filter(Boolean).join('\n') },
    { kind: 'OTHER', name: `Phương án chữa cháy của cơ sở – ${project}`, entityCode: 'CT', number: '', issuer: '', issuedOn: null, expiresOn: null, note: [facts.get('phuong an pccc'), facts.get('luu y quan trong')].filter(Boolean).join('\n') },
  );

  const cal = sheet('Lich 2026');
  const source = `${name} › ${cal.name}`;
  for (let r = 4; r <= cal.rowCount; r++) {
    const when = at(cal, r, 1);
    const deadline = at(cal, r, 4);
    for (const [c, area] of [[2, 'môi trường'], [3, 'PCCC']] as const) {
      const task = at(cal, r, c).replace(/\.$/, '');
      if (!task) continue;
      const what = `${when} · ${area}: ${task}`;
      // The 2026 annual environment report is «Báo cáo công tác BVMT năm CTS» of «Theo dõi tuân thủ», loaded once from there.
      if (/bao cao ctbvmt nam/.test(fold(task))) { out.skipped.push({ source, row: String(r), what, why: 'Trùng «Báo cáo công tác BVMT năm CTS» của sheet «Theo dõi tuân thủ»' }); continue; }
      const dl = area === 'PCCC' && /cho bao cao moi truong/.test(fold(deadline)) ? '' : deadline;
      const parsed = parseRecurrence(task) ?? parseRecurrence(when) ?? 'ONCE';
      const rec = parsed === 'HALF_YEARLY' ? 'YEARLY' : parsed;
      const [dueOn] = dueDates(dl, rec === 'ONCE' ? 'YEARLY' : rec, t);
      if (!dueOn || (rec === 'ONCE' && !/\d{4}/.test(dl))) { out.skipped.push({ source, row: String(r), what, why: `Không có hạn cụ thể («${dl || 'không ghi'}»)` }); continue; }
      if (dueOn < t) { out.skipped.push({ source, row: String(r), what, why: `Hạn ${dueOn} đã qua` }); continue; }
      out.duties.push({ title: `${task} – ${project}`.slice(0, 300), kind: /bao cao/.test(fold(task)) ? 'REPORT' : 'OTHER', authority: '', basis: area === 'PCCC' ? 'Phương án chữa cháy của cơ sở' : 'ĐTM, giấy phép môi trường của dự án', recurrence: rec, dueOn, ownerSeat: seatOf('', out), entityCode: 'CT', department: '' });
    }
  }
}

async function prepareRecords(folder: string, out: Prepared) {
  const { name, sheet } = await book(folder, '1. cspl');
  const ws = sheet('Điều kiện kinh doanh');
  const source = `${name} › ${ws.name}`;
  const companies: Record<string, string> = { 'cat tuong': 'CT', 'thong nhat': 'TN', 'quan ly nha tnt': 'TNT' };
  for (let r = 3; r <= ws.rowCount; r++) {
    const company = own(ws, r, 3);
    const line = at(ws, r, 4);
    const rule = at(ws, r, 5);
    if (!line && !rule) continue;
    const code = companies[fold(company)];
    if (!code) { out.skipped.push({ source, row: String(r), what: `${company || '(không ghi công ty)'} · ${line}`, why: company ? 'Không thuộc 5 pháp nhân Khối Home' : 'Không ghi công ty' }); continue; }
    const f = fold(rule);
    out.records.push({
      kind: /giay phep/.test(f) ? 'LICENSE' : /^dkkd/.test(f) ? 'REGISTRATION' : 'OTHER', name: `Điều kiện kinh doanh – ${line}: ${rule}`.slice(0, 300), entityCode: code,
      number: '', issuer: '', issuedOn: null, expiresOn: null, note: [at(ws, r, 6) && `Kiểm tra: ${at(ws, r, 6)}`, at(ws, r, 7)].filter(Boolean).join('\n'),
    });
  }
}

async function prepare(folder: string, file: string) {
  const t = today();
  const out: Prepared = { preparedOn: t, seats: {}, entities: [], authorities: [], duties: [], records: [], skipped: [] };
  await prepareEntities(folder, out);
  await prepareAuthorities(folder, out);
  await prepareDuties(folder, out, t);
  await preparePccc(folder, out, t);
  await prepareRecords(folder, out);
  writeFileSync(file, JSON.stringify(out, null, 2));
  for (const e of out.entities) console.log(`${e.code} «${e.nameInSheet}»: hồ sơ từ ${e.validFrom}, ${e.officers.length} người quản lý, ${e.members.length} thành viên, ${e.changes.length} lần thay đổi`);
  const by = <T extends { entityCode: string | null }>(xs: T[]) => Object.entries(xs.reduce<Record<string, number>>((m, x) => ({ ...m, [x.entityCode ?? 'Khối']: (m[x.entityCode ?? 'Khối'] ?? 0) + 1 }), {})).map(([k, n]) => `${k} ${n}`).join(', ');
  console.log(`Ủy quyền: ${out.authorities.length} (${by(out.authorities)})`);
  console.log(`Nghĩa vụ: ${out.duties.length} (${by(out.duties)})`);
  console.log(`Giấy phép, điều kiện: ${out.records.length} (${by(out.records)})`);
  console.log(`Bỏ qua: ${out.skipped.length} dòng — xem "skipped" trong ${file}`);
}

/** Adds what the file holds and the database lacks; with write false it only counts. */
async function apply(file: string, write: boolean, asName: string) {
  const data = JSON.parse(readFileSync(file, 'utf8')) as Prepared;
  const bad = (what: string) => { throw new Error(`Bad ${what} in ${file}`); };
  for (const d of data.duties) if (!['ONCE', 'MONTHLY', 'QUARTERLY', 'YEARLY'].includes(d.recurrence) || !DAY.test(d.dueOn)) bad(`duty «${d.title}»`);
  for (const a of data.authorities) if (!DAY.test(a.validFrom) || (a.validTo && !DAY.test(a.validTo))) bad(`authority «${a.number}»`);

  const prisma = newPrisma();
  const by = (await prisma.user.findUnique({ where: { username: asName }, select: { id: true } }))?.id;
  if (!by) throw new Error(`No user «${asName}»: pass --as=<username> of an account that exists`);
  const t = today();
  const tally = new Map<string, { file: number; added: number; there: number }>();
  const count = (kind: string, entity: string | null, added: boolean) => {
    const k = `${kind}|${entity ?? 'Khối'}`;
    const c = tally.get(k) ?? { file: 0, added: 0, there: 0 };
    c.file++;
    if (added) c.added++;
    else c.there++;
    tally.set(k, c);
  };
  const notes: string[] = [];

  const run = async (db: Prisma.TransactionClient) => {
    for (const e of data.entities) {
      const entity = await db.legalEntity.findUnique({ where: { code: e.code } });
      if (!entity) { notes.push(`${e.code}: không có trong legal_entity, bỏ qua`); continue; }
      if (!entity.taxCode) {
        const clash = await db.legalEntity.findFirst({ where: { taxCode: e.taxCode } });
        if (clash) notes.push(`${e.code}: MST ${e.taxCode} đang thuộc ${clash.code}, không ghi`);
        else if (write) await db.legalEntity.update({ where: { code: e.code }, data: { taxCode: e.taxCode, search: searchText(entity.code, entity.name, e.taxCode) } });
        count('taxCode', e.code, !clash);
      } else {
        if (entity.taxCode !== e.taxCode) notes.push(`${e.code}: MST trên hệ thống ${entity.taxCode} khác sổ ${e.taxCode}, giữ nguyên`);
        count('taxCode', e.code, false);
      }

      const versions = await db.legalEntityVersion.findMany({ where: { entityCode: e.code }, select: { proofNote: true } });
      const rows: Prisma.LegalEntityVersionCreateManyInput[] = [
        { kind: 'PROFILE' as const, key: 'PROFILE', data: e.profile },
        ...e.officers.map((o) => ({ kind: 'OFFICER' as const, key: randomUUID(), data: { role: o.role, name: o.name, userId: null, title: '', idNumber: '', termTo: null, decision: '', decisionOn: null } })),
        ...e.members.map((m) => ({ kind: 'MEMBER' as const, key: randomUUID(), data: { memberKind: m.memberKind, name: m.name, idNumber: '', capital: m.capital, pct: m.pct, shares: null } })),
      ].map((v) => ({ ...v, entityCode: e.code, validFrom: new Date(e.validFrom), proofSource: 'ERC', proofNote: PROOF_NOTE, createdById: by }));
      const loaded = versions.some((v) => v.proofNote === PROOF_NOTE);
      // Versions are never updated or deleted, so loading over a record kept by hand would leave two of each officer.
      if (!loaded && versions.length) notes.push(`${e.code}: đã có ${versions.length} dòng hồ sơ nhập tay, không nạp hồ sơ hiện tại`);
      const add = !loaded && !versions.length;
      if (add && write) await db.legalEntityVersion.createMany({ data: rows });
      for (const v of rows) count(v.kind === 'PROFILE' ? 'profile' : v.kind === 'OFFICER' ? 'officer' : 'member', e.code, add);

      const titles = new Set((await db.legalEntityChange.findMany({ where: { entityCode: e.code }, select: { title: true } })).map((c) => c.title));
      for (const c of e.changes) {
        const add = !titles.has(c.title);
        count('change', e.code, add);
        if (!add || !write) continue;
        const code = await nextCode(db.legalEntityChange, 'DKDN');
        await db.legalEntityChange.create({
          data: {
            code, entityCode: e.code, title: c.title, types: c.types, filing: true, status: 'APPLIED', resultOn: new Date(c.on), effectiveOn: new Date(c.on), appliedAt: new Date(),
            createdById: by, search: searchText(c.title, e.code), log: [{ from: null, to: 'APPLIED', note: [`Nạp từ ${PROOF_NOTE}.`, c.note].filter(Boolean).join('\n'), at: new Date().toISOString(), by }],
          },
        });
      }
    }

    const users = await db.user.findMany({ where: { status: 'ACTIVE' }, select: { id: true, fullName: true } });
    const byName = new Map<string, string[]>();
    for (const u of users) byName.set(u.fullName.normalize('NFC').trim().toLowerCase(), [...(byName.get(u.fullName.normalize('NFC').trim().toLowerCase()) ?? []), u.id]);
    const existing = await db.signingAuthority.findMany({ select: { entityCode: true, number: true, granteeName: true, validFrom: true } });
    const keyOf = (a: { entityCode: string; number: string; granteeName: string; validFrom: string }) => `${a.entityCode}|${a.number}|${fold(a.granteeName)}|${a.validFrom}`;
    const have = new Set(existing.map((a) => keyOf({ ...a, validFrom: a.validFrom.toISOString().slice(0, 10) })));
    let linked = 0;
    for (const a of data.authorities) {
      const add = !have.has(keyOf(a));
      count('authority', a.entityCode, add);
      if (!add) continue;
      const ids = byName.get(a.granteeName.normalize('NFC').trim().toLowerCase()) ?? [];
      if (ids.length === 1) linked++;
      if (!write) continue;
      const code = await nextCode(db.signingAuthority, 'UQ');
      await db.signingAuthority.create({
        data: {
          code, number: a.number, entityCode: a.entityCode, grantor: a.grantor, granteeId: ids.length === 1 ? ids[0]! : null, granteeName: a.granteeName, scope: a.scope,
          validFrom: new Date(a.validFrom), validTo: a.validTo ? new Date(a.validTo) : null, createdById: by, search: searchText(code, a.number, a.entityCode, a.granteeName, a.grantor, a.scope),
          // The register says «Hết hiệu lực» without a date: ended as of the load, so it never passes a signer check.
          ...(a.ended && { revokedOn: new Date(t), revokeReason: 'Sổ theo dõi ủy quyền ghi «Hết hiệu lực», không ghi ngày hết hiệu lực.' }),
        },
      });
    }
    notes.push(`Ủy quyền mới gắn được tài khoản người được ủy quyền: ${linked}`);

    const duties = new Set((await db.complianceTask.findMany({ select: { title: true, entityCode: true } })).map((d) => `${d.title}|${d.entityCode ?? ''}`));
    for (const d of data.duties) {
      const add = !duties.has(`${d.title}|${d.entityCode ?? ''}`);
      count('duty', d.entityCode, add);
      if (add && write) await db.complianceTask.create({ data: { title: d.title, kind: d.kind, authority: d.authority, basis: d.basis, recurrence: d.recurrence, dueOn: new Date(d.dueOn), ownerSeat: d.ownerSeat, entityCode: d.entityCode } });
    }

    const records = new Set((await db.legalRecord.findMany({ select: { name: true, entityCode: true } })).map((r) => `${r.name}|${r.entityCode ?? ''}`));
    for (const r of data.records) {
      const add = !records.has(`${r.name}|${r.entityCode}`);
      count('record', r.entityCode, add);
      if (add && write) await db.legalRecord.create({ data: { kind: r.kind, name: r.name, entityCode: r.entityCode, number: r.number, issuer: r.issuer, issuedOn: r.issuedOn ? new Date(r.issuedOn) : null, expiresOn: r.expiresOn ? new Date(r.expiresOn) : null, note: r.note } });
    }
  };

  if (write) await prisma.$transaction(run, { timeout: 300_000, maxWait: 30_000 });
  else await run(prisma as unknown as Prisma.TransactionClient);
  console.log(write ? 'ĐÃ NẠP' : 'CHẠY THỬ (thêm --apply để ghi)');
  console.log('loại | pháp nhân | trong tệp | thêm mới | đã có');
  for (const [k, c] of [...tally].sort()) console.log(`${k.replace('|', ' | ')} | ${c.file} | ${c.added} | ${c.there}`);
  for (const n of notes) console.log(`lưu ý: ${n}`);
  await prisma.$disconnect();
}

async function main() {
  const [step, a, b] = process.argv.slice(2).filter((x) => !x.startsWith('--'));
  if (step === 'prepare' && a && b) return prepare(a, b);
  if (step === 'apply' && a) return apply(a, process.argv.includes('--apply'), process.argv.find((x) => x.startsWith('--as='))?.slice(5) ?? 'admin');
  throw new Error('Usage: load-legal-reference.ts prepare <folder> <out.json> | apply <file.json> [--apply] [--as=<username>]');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
