import { BadRequestException } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { annualSummary, BALANCE_ROWS, CASH_IN_ROWS, CASH_OUT_ROWS, COST_ROWS, REVENUE_ROWS, type AnnualFigures } from './annual-plans';
import { amountOf, text } from './sheets';

/** The screen's month labels: the fiscal year starts in April. */
export const MONTH_LABELS = ['T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'T10', 'T11', 'T12', 'T1', 'T2', 'T3'];
type GridSheet = 'cashIn' | 'cashOut' | 'revenue' | 'costs';
const GRID_SHEETS: Record<GridSheet, string> = { cashIn: 'Dòng thu', cashOut: 'Dòng chi', revenue: 'Doanh thu', costs: 'Chi phí' };
const BUDGET = 'Ngân sách', PNL = 'KQKD', BS = 'Cân đối kế toán';
const OPENING = 'Số dư tiền đầu kỳ (01/04)';
const TOTAL_COLUMN = 'Tổng cộng';
const ASSET_KEYS = Object.keys(BALANCE_ROWS).filter((k) => k.startsWith('asset_'));

const COLUMNS: Record<GridSheet, [string, string][]> = { cashIn: Object.entries(CASH_IN_ROWS), cashOut: Object.entries(CASH_OUT_ROWS), revenue: Object.entries(REVENUE_ROWS), costs: Object.entries(COST_ROWS) };

const sum = (xs: bigint[]) => xs.reduce((a, b) => a + b, 0n);
const num = (v: bigint | undefined) => Number(v ?? 0n);

function addTable(ws: ExcelJS.Worksheet, header: string[], body: (string | number | null)[][]) {
  ws.addRow(header).font = { bold: true };
  body.forEach((r, i) => { const row = ws.addRow(r); if (i === body.length - 1) row.font = { bold: true }; });
}

function finish(ws: ExcelJS.Worksheet, firstWidth: number) {
  ws.columns.forEach((c, i) => { c.width = i ? 20 : firstWidth; if (i) c.numFmt = '#,##0'; });
}

/**
 * «Xuất Excel» and «Tải mẫu» of «KH năm từng đơn vị»: one sheet per tab with the screen's rows and columns. Without figures
 * it is the empty template; the same file read back by readPlanWorkbook fills a draft.
 */
export async function planWorkbook(f: AnnualFigures | null): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const s = f && annualSummary(f);
  for (const key of Object.keys(GRID_SHEETS) as GridSheet[]) {
    const ws = wb.addWorksheet(GRID_SHEETS[key]);
    const cols = COLUMNS[key];
    const cell = (k: string, i: number) => (f ? num(f[key][k]?.[i]) : null);
    const colTotal = (i: number) => (f ? num(sum(cols.map(([k]) => f[key][k]?.[i] ?? 0n))) : null);
    addTable(ws, ['Tháng', ...cols.map(([, l]) => l), TOTAL_COLUMN], [
      ...MONTH_LABELS.map((m, i) => [m, ...cols.map(([k]) => cell(k, i)), colTotal(i)]),
      ['Tổng năm', ...cols.map(([k]) => (f ? num(sum(f[key][k] ?? [])) : null)), f ? num(sum(cols.flatMap(([k]) => f[key][k] ?? []))) : null],
    ]);
    ws.views = [{ state: 'frozen', xSplit: 1, ySplit: 1 }];
    finish(ws, 12);
  }

  const budget = wb.addWorksheet(BUDGET);
  budget.addRow([OPENING, f ? num(f.opening) : null]).font = { bold: true };
  budget.addRow([]);
  const v = (xs: bigint[] | undefined, i: number) => (xs ? num(xs[i]) : null);
  addTable(budget, ['Tháng', 'Tồn đầu kỳ', 'Tổng dòng thu', 'Tổng dòng chi', 'Dòng tiền ròng', 'Tồn cuối kỳ'], [
    ...MONTH_LABELS.map((m, i) => [m, v(s?.opening, i), v(s?.cashIn, i), v(s?.cashOut, i), v(s?.net, i), v(s?.closing, i)]),
    ['Tổng năm', v(s?.opening, 0), s && num(s.totalIn), s && num(s.totalOut), s && num(s.totalIn - s.totalOut), v(s?.closing, 11)],
  ]);
  finish(budget, 28);

  const pnl = wb.addWorksheet(PNL);
  addTable(pnl, ['Tháng', 'Doanh thu', 'Tổng chi phí', 'Lợi nhuận sau thuế'], [
    ...MONTH_LABELS.map((m, i) => [m, v(s?.revenue, i), v(s?.costs, i), v(s?.profit, i)]),
    ['Tổng năm', s && num(s.totalRevenue), s && num(s.totalCosts), s && num(s.totalRevenue - s.totalCosts)],
  ]);
  finish(pnl, 12);

  const bs = wb.addWorksheet(BS);
  const bsValue = (k: string) => (f ? num(f.balanceSheet[k]) : null);
  addTable(bs, ['Nhóm', 'Chỉ tiêu', 'Số tiền'], [
    ['Tài sản', 'Tiền và tương đương tiền (tồn cuối kỳ)', s && num(s.closingBalance)],
    ...Object.entries(BALANCE_ROWS).map(([k, l]) => [ASSET_KEYS.includes(k) ? 'Tài sản' : 'Nguồn vốn', l, bsValue(k)]),
    ['', 'Tổng tài sản', s && num(s.assets)],
    ['', 'Tổng nguồn vốn', s && num(s.sources)],
    ['', 'Chênh lệch', s && num(s.difference)],
  ]);
  bs.getColumn(2).width = 40;
  bs.getColumn(3).width = 20;
  bs.getColumn(3).numFmt = '#,##0';
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export interface PlanImportRow { row: number; sheet: string; month: string; content: string; amount: bigint | null; errors: string[]; apply: (f: AnnualFigures) => void }

const texts = (row: ExcelJS.Row) => { const vals = row.values as ExcelJS.CellValue[]; return Array.from({ length: vals.length }, (_, i) => text(vals[i] ?? null)); };

/**
 * Reads a file laid out by planWorkbook. One preview row per month row of a typed sheet, plus the opening and each balance
 * row; computed sheets and total cells are ignored. An empty row is skipped so a half-filled template leaves the rest as is.
 */
export async function readPlanWorkbook(buffer: Buffer): Promise<PlanImportRow[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer).catch(() => { throw new BadRequestException('Không đọc được file Excel.'); });
  const names = [...Object.values(GRID_SHEETS), BUDGET, BS];
  if (!wb.worksheets.some((w) => names.includes(w.name))) throw new BadRequestException(`File không có biểu nào của kế hoạch năm (${names.join(', ')}). Tải mẫu rồi điền vào đó.`);
  const out: Omit<PlanImportRow, 'row'>[] = [];

  for (const key of Object.keys(GRID_SHEETS) as GridSheet[]) {
    const ws = wb.getWorksheet(GRID_SHEETS[key]);
    if (!ws) continue;
    const head = texts(ws.getRow(1));
    const known = new Map(COLUMNS[key].map(([k, l]) => [l, k]));
    ws.eachRow((row, n) => {
      const cells = texts(row);
      const i = MONTH_LABELS.indexOf((cells[1] ?? '').toUpperCase());
      if (n === 1 || i < 0) return;
      const errors: string[] = [], values: [string, bigint][] = [];
      head.forEach((h, c) => {
        const raw = cells[c] ?? '';
        if (c < 2 || !h || h === TOTAL_COLUMN || !raw) return;
        const a = amountOf(raw), k = known.get(h);
        if (a === null) errors.push(`Cột «${h}»: «${raw}» không phải số tiền`);
        else if (!k) { if (a !== '0') errors.push(`Cột «${h}» không có trong biểu`); }
        else values.push([k, BigInt(a)]);
      });
      if (!values.length && !errors.length) return;
      out.push({
        sheet: GRID_SHEETS[key], month: MONTH_LABELS[i]!, content: `dòng ${n}`, amount: errors.length ? null : sum(values.map(([, a]) => a)), errors,
        apply: (f) => { for (const [k, a] of values) (f[key][k] ??= Array<bigint>(12).fill(0n))[i] = a; },
      });
    });
  }

  wb.getWorksheet(BUDGET)?.eachRow((row, n) => {
    const cells = texts(row);
    if (cells[1] !== OPENING || !cells[2]) return;
    const a = amountOf(cells[2]);
    out.push({ sheet: BUDGET, month: '', content: `${OPENING} · dòng ${n}`, amount: a === null ? null : BigInt(a), errors: a === null ? [`«${cells[2]}» không phải số tiền`] : [], apply: (f) => { f.opening = BigInt(a!); } });
  });

  const balanceKeys = new Map(Object.entries(BALANCE_ROWS).map(([k, l]) => [l as string, k]));
  wb.getWorksheet(BS)?.eachRow((row, n) => {
    const cells = texts(row), k = balanceKeys.get(cells[2] ?? '');
    if (!k || !cells[3]) return;
    const a = amountOf(cells[3]);
    out.push({ sheet: BS, month: '', content: `${cells[2]} · dòng ${n}`, amount: a === null ? null : BigInt(a), errors: a === null ? [`«${cells[3]}» không phải số tiền`] : [], apply: (f) => { f.balanceSheet[k] = BigInt(a!); } });
  });

  return out.map((r, i) => ({ ...r, row: i + 1 }));
}
