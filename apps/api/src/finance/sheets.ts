import ExcelJS from 'exceljs';

export const text = (v: ExcelJS.CellValue): string => {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  // ExcelJS drops a cached result of 0 and keeps only the formula; read that cell as empty, not «[object Object]».
  if (typeof v === 'object' && ('result' in v || 'formula' in v || 'sharedFormula' in v)) return text(v.result as ExcelJS.CellValue);
  if (typeof v === 'object' && 'richText' in v) return v.richText.map((t) => t.text).join('');
  if (typeof v === 'object' && 'text' in v) return String(v.text);
  return String(v).trim();
};

/** dd/mm/yyyy, yyyy-mm-dd or an Excel date → yyyy-mm-dd; mm/yyyy or yyyy-mm → yyyy-mm. */
export function dateOf(s: string): string | null {
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  return d ? `${d[3]}-${d[2]!.padStart(2, '0')}-${d[1]!.padStart(2, '0')}` : null;
}
export function monthOf(s: string): string | null {
  if (/^\d{4}-\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 7);
  const m = /^(\d{1,2})\/(\d{4})$/.exec(s);
  return m ? `${m[2]}-${m[1]!.padStart(2, '0')}` : null;
}
/**
 * Whole đồng from «1.234.567», «1,234,567» or a number cell; negative allowed. A number cell reads as «51602763541.59»:
 * one dot not followed by exactly three digits is a decimal point and is rounded, not read as a thousands dot (100× off).
 */
export function amountOf(s: string): string | null {
  if (/^-?\d+\.(\d{1,2}|\d{4,})$/.test(s)) return String(Math.round(Number(s)));
  const clean = s.replace(/[.,\s]/g, '').replace(/đ$/i, '');
  return /^-?\d+$/.test(clean) ? clean.replace(/^(-?)0+(?=\d)/, '$1') : null;
}

/** The first sheet as rows keyed by the header row's labels. */
export async function readRows(buffer: Buffer): Promise<Record<string, string>[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  if (!ws) return [];
  const head = (ws.getRow(1).values as ExcelJS.CellValue[]).map((v) => text(v).toLowerCase());
  const rows: Record<string, string>[] = [];
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const r: Record<string, string> = {};
    (row.values as ExcelJS.CellValue[]).forEach((v, i) => { if (head[i]) r[head[i]!] = text(v); });
    if (Object.values(r).some(Boolean)) rows.push(r);
  });
  return rows;
}

export async function writeSheet(name: string, columns: { header: string; key: string; width?: number }[], rows: Record<string, string | number | null>[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(name);
  ws.columns = columns.map((c) => ({ ...c, width: c.width ?? 18 }));
  ws.getRow(1).font = { bold: true };
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
