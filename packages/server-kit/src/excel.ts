import { BadRequestException, type Type } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import ExcelJS from 'exceljs';
import type { Response } from 'express';
import { body } from './pipes';
import { fold } from './search';

const MAX_BYTES = 5 * 1024 * 1024;
export const upload = FileInterceptor('file', { limits: { fileSize: MAX_BYTES } });

/** Cell values as plain text, numbers or dates: exceljs wraps formulas, links and rich text. */
function plain(v: ExcelJS.CellValue): unknown {
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('result' in v) return plain(v.result as ExcelJS.CellValue);
    if ('richText' in v) return v.richText.map((t) => t.text).join('');
    if ('text' in v) return v.text;
  }
  return v;
}

/** Rows of the first sheet, or of the first one whose name `pick` accepts. */
export async function sheetRows(buffer: Buffer, pick?: (name: string) => boolean): Promise<unknown[][]> {
  const wb = new ExcelJS.Workbook();
  try {
    // exceljs types predate Node 22's generic Buffer.
    await wb.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  } catch {
    throw new BadRequestException('Không đọc được file. Hãy lưu lại dạng .xlsx rồi thử lại.');
  }
  const ws = (pick && wb.worksheets.find((w) => pick(w.name))) || wb.worksheets[0];
  if (!ws) throw new BadRequestException('File không có trang tính nào.');
  const rows: unknown[][] = [];
  ws.eachRow({ includeEmpty: true }, (row) => {
    // exceljs rows are 1-based with an empty slot 0.
    rows.push((row.values as ExcelJS.CellValue[]).slice(1).map(plain));
  });
  return rows;
}

export const text = (v: unknown): string => (v instanceof Date ? v.toISOString().slice(0, 10) : v === null || v === undefined ? '' : String(v).trim());

/** Exact code, then exact name, then a name that contains the text — but only if exactly one does. */
export function match<T extends { code: string; name: string }>(list: T[], raw: string): T | 'many' | undefined {
  const q = fold(raw);
  const exact = list.find((x) => fold(x.code) === q) ?? list.find((x) => fold(x.name) === q);
  if (exact) return exact;
  const loose = list.filter((x) => fold(x.name).includes(q));
  return loose.length === 1 ? loose[0] : loose.length > 1 ? 'many' : undefined;
}

/** `match` with the error a person can act on; `what` names the catalogue, e.g. «pháp nhân». */
export function lookup<T extends { code: string; name: string }>(list: T[], raw: string, what: string, errors: string[]): T | undefined {
  if (!raw) return undefined;
  const hit = match(list, raw);
  if (!hit) errors.push(`Không tìm thấy ${what} «${raw}»`);
  else if (hit === 'many') errors.push(`«${raw}» khớp nhiều ${what}, hãy ghi mã`);
  return hit && hit !== 'many' ? hit : undefined;
}

export function parseAmount(v: unknown, allowNegative = false): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) && (allowNegative || v >= 0) ? Math.round(v) : undefined;
  const s = text(v).replace(/\s|đ|vnd/gi, '');
  const sign = allowNegative && s.startsWith('-') ? -1 : 1;
  const digits = sign < 0 ? s.slice(1) : s;
  // Vietnamese files group thousands with dots or commas; amounts are whole VND, so drop both.
  return /^\d{1,3}([.,]?\d{3})*$/.test(digits) ? sign * Number(digits.replace(/[.,]/g, '')) : undefined;
}

export function parseDate(v: unknown): string | undefined {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  // Excel serial number: days since 1899-12-30.
  if (typeof v === 'number') return new Date(Date.UTC(1899, 11, 30) + v * 86_400_000).toISOString().slice(0, 10);
  const s = text(v);
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined;
}

export interface ImportColumn {
  key: string;
  /** Template header, as the old app's template named it. */
  header: string;
  /** Other headers people type, compared without accents. */
  aliases?: string[];
}

export interface SheetLine {
  row: number;
  cells: Record<string, unknown>;
}

/** Finds the header row (the first that names every `required` column) and reads the rows under it. */
export function readTable(rows: unknown[][], columns: ImportColumn[], required: string[]): SheetLine[] {
  const names = (c: ImportColumn) => [c.header, ...(c.aliases ?? [])].map((n) => fold(n).replace(/\s+/g, ' '));
  for (let at = 0; at < Math.min(rows.length, 20); at++) {
    const cells = rows[at].map((c) => fold(text(c)).replace(/\s+/g, ' '));
    const col = new Map<string, number>();
    for (const c of columns) {
      const i = cells.findIndex((x) => names(c).includes(x));
      if (i >= 0) col.set(c.key, i);
    }
    if (!required.every((k) => col.has(k))) continue;
    return rows.slice(at + 1).flatMap((r, i) =>
      r.every((c) => text(c) === '') ? [] : [{ row: at + i + 2, cells: Object.fromEntries([...col].map(([k, idx]) => [k, r[idx]])) }],
    );
  }
  const need = columns.filter((c) => required.includes(c.key)).map((c) => `«${c.header}»`).join(', ');
  throw new BadRequestException(`Không tìm thấy dòng tiêu đề (cần có cột ${need}). Hãy dùng file mẫu.`);
}

export async function sendTemplate(res: Response, name: string, columns: ImportColumn[], samples: unknown[][]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Dữ liệu');
  ws.addRow(columns.map((c) => c.header)).font = { bold: true };
  for (const s of samples) ws.addRow(s);
  ws.columns.forEach((c, i) => { c.width = Math.max(14, columns[i].header.length + 4); });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${name}.xlsx"`);
  res.end(Buffer.from(await wb.xlsx.writeBuffer()));
}

/** One file row turned into the body of the screen's own create call, with what the preview shows. */
export interface ParsedRow {
  row: number;
  errors: string[];
  body?: object;
  labels: Record<string, string | number | null>;
}

const messages = (e: unknown): string[] => {
  const r = e instanceof BadRequestException ? (e.getResponse() as { message?: string | string[] }) : null;
  const m = r?.message ?? (e as Error).message;
  return Array.isArray(m) ? m : [m];
};

/** Checks each body with the create endpoint's own DTO, so the preview catches what the form would. */
export async function checkRows(parsed: ParsedRow[], dto: Type) {
  const out = [];
  for (const p of parsed) {
    const errors = [...p.errors];
    let checked: object | undefined;
    if (!errors.length && p.body) {
      try {
        checked = await body(dto).transform(p.body, { type: 'body', metatype: dto });
      } catch (e) {
        errors.push(...messages(e));
      }
    }
    out.push({ row: p.row, status: errors.length ? ('error' as const) : ('ok' as const), errors, labels: p.labels, body: checked });
  }
  return out;
}

/**
 * Saves the picked rows one by one through the screen's create call, as the old app did: a row the
 * business rules refuse (over the plan, a duplicate invoice) is reported and the rest still go in.
 */
export async function commitRows(checked: Awaited<ReturnType<typeof checkRows>>, picked: string | undefined, save: (body: object, row: number) => Promise<unknown>) {
  const wanted = new Set((picked ?? '').split(',').map(Number).filter(Number.isInteger));
  let created = 0;
  const failed: { row: number; message: string }[] = [];
  for (const r of checked.filter((x) => wanted.has(x.row))) {
    if (!r.body) { failed.push({ row: r.row, message: r.errors.join(' · ') }); continue; }
    try {
      await save(r.body, r.row);
      created++;
    } catch (e) {
      failed.push({ row: r.row, message: messages(e).join(' · ') });
    }
  }
  return { created, failed };
}

export function requireFile(file: Express.Multer.File | undefined): Express.Multer.File {
  if (!file) throw new BadRequestException('Chưa chọn file.');
  return file;
}
