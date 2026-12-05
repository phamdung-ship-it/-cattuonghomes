import ExcelJS from 'exceljs';

/** The Khối's unit-code prefix of each project; the debt and stock workbooks carry no project code of their own. */
export const LEDGER_PROJECT: Record<string, string> = { TNT: '01', TN: '04', ECO: '05', TNS: '06', CTS: '07' };

export type Section = 'SPA' | 'AGREEMENT' | 'LEASE' | 'SUSPENDED';
export interface Money { total: number; dueToDate: number; paid: number; overdue: number; remaining: number }
export interface LedgerRow extends Money {
  section: Section; house: string; unitCode: string; customerCode: string; customerName: string;
  signedOn: string | null; agreementOn: string | null; contractNo: string; titleStatus: string;
}
export interface Ledger { prefix: string; rows: LedgerRow[]; stated: Money | null }
export interface StockRow { prefix: string; code: string; work: string; kind: string }

export class SheetError extends Error {}

type Raw = string | number | Date | null;
function raw(v: ExcelJS.CellValue): Raw {
  if (v === null || v === undefined) return null;
  if (v instanceof Date || typeof v === 'number') return v;
  if (typeof v === 'object' && 'result' in v) return raw(v.result as ExcelJS.CellValue);
  if (typeof v === 'object' && 'richText' in v) return v.richText.map((t) => t.text).join('');
  if (typeof v === 'object' && 'text' in v) return String(v.text);
  if (typeof v === 'object') return null;
  return String(v);
}
const str = (v: Raw | undefined) => (v === null || v === undefined ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).replace(/\s+/g, ' ').trim());
// Float noise from the workbook's own formulas («2538708000.0000024», «-0.46») rounds to whole đồng.
const num = (v: Raw) => (typeof v === 'number' ? Math.round(v) : Number(str(v).replace(/[.,\s]/g, '')) || 0);
const date = (v: Raw) => (v instanceof Date ? v.toISOString().slice(0, 10) : null);
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();

/** `CTS-OTM.1-12` → CTS, `TN_N1_0201` → TN. */
export const prefixOf = (code: string) => code.split(/[-_]/)[0]!.toUpperCase();
/** The building or row of houses: everything between the project prefix and the unit number (`ECO-CT2-0207` → CT2). */
export const houseOf = (code: string) => code.split(/[-_]/).slice(1, -1).join('-') || code;

async function workbook(buffer: Buffer) {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buffer as unknown as ArrayBuffer); } catch { throw new SheetError('Không đọc được tệp Excel.'); }
  return wb;
}
const rowsOf = (ws: ExcelJS.Worksheet) => {
  const out: Raw[][] = [];
  ws.eachRow({ includeEmpty: true }, (row) => { out.push(Array.from({ length: ws.columnCount }, (_, i) => raw(row.getCell(i + 1).value))); });
  return out;
};

const sectionOf = (title: string): Section | null => {
  const t = fold(title);
  // «1. HỢP ĐỒNG…» opens a section; «01.LK» is a building subtotal inside one.
  if (!/^\d+\.\s/.test(t)) return null;
  return t.includes('thue') ? 'LEASE' : t.includes('tam dong') ? 'SUSPENDED' : t.includes('van ban thoa thuan') ? 'AGREEMENT' : 'SPA';
};

/** «Bảng tổng hợp công nợ» of one project: numbered sections, a subtotal row per building, then one row per contract. */
export async function readLedger(buffer: Buffer): Promise<Ledger> {
  const ws = (await workbook(buffer)).worksheets[0];
  if (!ws) throw new SheetError('Tệp không có sheet nào.');
  const rows = rowsOf(ws);
  const head = rows.findIndex((r) => r.some((c) => fold(str(c)) === 'ma can ho'));
  if (head < 0) throw new SheetError('Không thấy cột «Mã căn hộ». Hãy dùng tệp «Bảng tổng hợp công nợ» của dự án.');
  const names = rows[head]!.map((c) => fold(str(c)));
  const subs = (rows[head + 1] ?? []).map((c) => fold(str(c)));
  const at = (list: string[], label: string) => list.indexOf(label);
  const col = {
    unit: at(names, 'ma can ho'), customerCode: at(names, 'ma khach hang'), name: at(names, 'ho va ten'), signed: at(names, 'ngay ky hop dong'), agreement: at(names, 'ngay ky vbtt'),
    title: at(names, 'tinh trang so do'), no: at(names, 'so hop dong'),
    total: at(subs, 'tong phai thu'), due: at(subs, 'tong phai thu theo tien do'), paid: at(subs, 'tong da thu'), overdue: at(subs, 'so con lai theo tien do'), remaining: at(subs, 'tong cong no con lai'),
  };
  const missing = Object.entries(col).filter(([, i]) => i < 0).map(([k]) => k);
  if (missing.length) throw new SheetError('Tệp thiếu cột tổng hợp (Tổng phải thu, theo tiến độ, đã thu, còn lại). Có thể tiêu đề đã bị sửa.');
  const money = (r: Raw[]): Money => ({ total: num(r[col.total]!), dueToDate: num(r[col.due]!), paid: num(r[col.paid]!), overdue: num(r[col.overdue]!), remaining: num(r[col.remaining]!) });

  let section: Section = 'SPA';
  let stated: Money | null = null;
  const out: LedgerRow[] = [];
  for (const r of rows.slice(head + 2)) {
    const label = str(r[col.unit]!);
    if (!label) continue;
    if (fold(label).startsWith('tong cong')) { stated = money(r); continue; }
    const s = sectionOf(label);
    if (s) { section = s; continue; }
    // Some contract rows were typed in without a serial number; a customer on the row marks them. A building
    // subtotal is merged across the name cells, so its «name» is its own label.
    const name = str(r[col.name]);
    if (typeof r[0] !== 'number' && (!name || name === label)) continue;
    out.push({
      ...money(r), section, unitCode: label, house: houseOf(label), customerCode: str(r[col.customerCode]!), customerName: name,
      signedOn: date(r[col.signed]!), agreementOn: date(r[col.agreement]!), contractNo: str(r[col.no]!), titleStatus: str(r[col.title]!),
    });
  }
  if (!out.length) throw new SheetError('Tệp không có dòng hợp đồng nào.');
  const prefixes = new Set(out.map((r) => prefixOf(r.unitCode)));
  if (prefixes.size > 1) throw new SheetError(`Một tệp chỉ được chứa một dự án; tệp này có ${[...prefixes].join(', ')}.`);
  return { prefix: [...prefixes][0]!, rows: out, stated };
}

/** «Danh sách hàng tồn kho»: one sheet per project; a «LIỀN KỀ» heading row switches the kind. */
export async function readStock(buffer: Buffer): Promise<StockRow[]> {
  const out: StockRow[] = [];
  for (const ws of (await workbook(buffer)).worksheets) {
    const rows = rowsOf(ws);
    const head = rows.findIndex((r) => r.some((c) => fold(str(c)) === 'ma can ho'));
    if (head < 0) continue;
    const names = rows[head]!.map((c) => fold(str(c)));
    const code = names.indexOf('ma can ho');
    const work = names.findIndex((n) => n.startsWith('cong trinh'));
    let kind = 'Căn hộ';
    for (const r of rows.slice(head + 1)) {
      const c = str(r[code]!);
      if (!c) continue;
      if (typeof r[0] !== 'number') { if (fold(c).includes('lien ke')) kind = 'Nhà liền kề'; else if (fold(c).includes('chung cu')) kind = 'Căn hộ'; continue; }
      out.push({ prefix: prefixOf(c), code: c, work: work >= 0 ? str(r[work]!) : '', kind });
    }
  }
  if (!out.length) throw new SheetError('Không thấy căn nào. Hãy dùng tệp «Danh sách hàng tồn kho» có cột «Mã căn hộ».');
  return out;
}

/** A signed finishing contract (HĐ hoàn thiện) as their dashboard counts it: its value, what came in, its schedule. */
export interface FinishFigure { project: string; unitCode: string; value: number; paid: number; rows: { amount: number; dueOn: string | null }[] }

/** What a finishing contract still owes per row, paying the earliest rows first, as their allocation does. */
export function finishOwed(f: FinishFigure) {
  let paid = f.paid;
  const rows = [...f.rows].sort((a, b) => (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999'));
  const out = rows.map((r) => { const take = Math.min(paid, r.amount); paid -= take; return { dueOn: r.dueOn, owed: r.amount - take }; });
  const scheduled = f.rows.reduce((t, r) => t + r.amount, 0);
  if (f.value - scheduled > 0) out.push({ dueOn: null, owed: Math.max(0, f.value - scheduled - paid) });
  return out.filter((r) => r.owed > 0);
}

/**
 * Their «doanh thu toàn dự án» (views.js dashboard, fullProject): every unit not out of business; sold = signed or
 * handed over; a unit with contracts counts at their value (sale and finishing), any other at its price on the table.
 */
export function wholeProject(units: { project: string; code: string; status: string; price: number | null }[], contracts: { project: string; unitCode: string; total: number }[]) {
  const byUnit = new Map<string, number>();
  for (const c of contracts) byUnit.set(`${c.project}|${c.unitCode}`, (byUnit.get(`${c.project}|${c.unitCode}`) ?? 0) + c.total);
  const out = new Map<string, { units: number; sold: number; saleValue: number; noPrice: number }>();
  for (const u of units) {
    const x = out.get(u.project) ?? { units: 0, sold: 0, saleValue: 0, noPrice: 0 };
    x.units++;
    if (['CONTRACTED', 'HANDED_OVER', 'TITLED'].includes(u.status)) x.sold++;
    const value = byUnit.get(`${u.project}|${u.code}`);
    if (value !== undefined) x.saleValue += value;
    else { x.saleValue += u.price ?? 0; if (!u.price) x.noPrice++; }
    out.set(u.project, x);
  }
  return out;
}
