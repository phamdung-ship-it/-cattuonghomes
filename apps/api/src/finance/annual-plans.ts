/** FIN-AN01 «KH năm từng đơn vị»: the rows of the Khối's 7-sheet annual plan that are not cash flows (those are cash_plan_line). */
/** HTQT's fixed cash rows of the annual plan; the monthly plan's cash-flow group catalogue is far more detailed. */
export const CASH_IN_ROWS = {
  goods: 'Thu bán HH, DV', real_estate: 'Thu bán BĐS', construction: 'Thu xây lắp', rental: 'Thu cho thuê', borrowing: 'Thu vay vốn ngân hàng', other: 'Thu khác', capital: 'Thu góp vốn', internal: 'Thu nội bộ',
} as const;
export const CASH_OUT_ROWS = {
  operating: 'Chi vận hành', purchases: 'Chi mua hàng', labor: 'Chi nhân công', consulting: 'Chi tư vấn', contractor: 'Chi tổng thầu', investment: 'Chi đầu tư khác',
  internal: 'Chi nội bộ', tax: 'Chi thuế', principal: 'Chi trả nợ gốc', interest: 'Chi trả lãi vay', selling: 'Chi bán hàng/MKT', other: 'Chi khác',
} as const;
/** The row a stored cash line counts under: plans saved before 02/12/2026 keyed lines by group name, which now sum into «khác». */
export const cashRow = (direction: 'IN' | 'OUT', category: string) => (category in (direction === 'IN' ? CASH_IN_ROWS : CASH_OUT_ROWS) ? category : 'other');
export const REVENUE_ROWS = { goods: 'Doanh thu bán HH, DV', real_estate: 'Doanh thu bán BĐS', construction: 'Doanh thu xây lắp', rental: 'Doanh thu cho thuê', other: 'Doanh thu khác' } as const;
export const COST_ROWS = {
  real_estate: 'Giá vốn BĐS', construction: 'Giá vốn thi công xây lắp/nội thất', rental: 'Giá vốn cho thuê', operating: 'Chi phí vận hành',
  selling: 'Chi phí bán hàng/MKT', interest: 'Chi phí lãi vay', other: 'Chi phí khác phân bổ', tax: 'Thuế TNDN dự kiến',
} as const;
const ASSETS = { asset_st_investments: 'Đầu tư tài chính ngắn hạn', asset_receivables: 'Phải thu ngắn hạn', asset_inventory: 'Hàng tồn kho/CP dở dang', asset_fixed: 'Tài sản cố định', asset_other: 'Tài sản khác' } as const;
const SOURCES = {
  liab_st_borrowings: 'Vay ngắn hạn', liab_trade_payables: 'Phải trả người bán', liab_tax: 'Thuế phải nộp', liab_other: 'Nợ khác', liab_lt_borrowings: 'Vay dài hạn',
  equity_owner: 'Vốn chủ sở hữu', equity_retained: 'LNST chưa phân phối', equity_other: 'Vốn khác',
} as const;
export const BALANCE_ROWS = { ...ASSETS, ...SOURCES };

export type Grid = Record<string, bigint[]>;
export interface AnnualFigures { opening: bigint; cashIn: Grid; cashOut: Grid; revenue: Grid; costs: Grid; balanceSheet: Record<string, bigint> }

const sumGrid = (g: Grid) => Array.from({ length: 12 }, (_, i) => Object.values(g).reduce((s, row) => s + (row[i] ?? 0n), 0n));
const total = (xs: bigint[]) => xs.reduce((s, v) => s + v, 0n);

/** The Khối's computeSummary: the cash budget month by month, the P&L, and the balance sheet with cash from March's closing. */
export function annualSummary(f: AnnualFigures) {
  const cashIn = sumGrid(f.cashIn), cashOut = sumGrid(f.cashOut), revenue = sumGrid(f.revenue), costs = sumGrid(f.costs);
  const opening: bigint[] = [], closing: bigint[] = [];
  for (let i = 0; i < 12; i++) { opening.push(i ? closing[i - 1]! : f.opening); closing.push(opening[i]! + cashIn[i]! - cashOut[i]!); }
  const bs = (keys: object) => Object.keys(keys).reduce((s, k) => s + (f.balanceSheet[k] ?? 0n), 0n);
  const assets = closing[11]! + bs(ASSETS), sources = bs(SOURCES);
  return {
    cashIn, cashOut, opening, closing, net: cashIn.map((v, i) => v - cashOut[i]!), revenue, costs, profit: revenue.map((v, i) => v - costs[i]!),
    totalIn: total(cashIn), totalOut: total(cashOut), totalRevenue: total(revenue), totalCosts: total(costs), closingBalance: closing[11]!,
    assets, sources, difference: assets - sources,
  };
}

/** A plan whose balance sheet is off by more than one đồng cannot go to control, as in the Khối's app. */
export const balanced = (difference: bigint) => difference >= -1n && difference <= 1n;
