/** FIN-26 «Bảng CĐKT»: the fields of the Khối's actual balance sheet, in their order and wording. */
export const ASSET_FIELDS: [string, string][] = [
  ['cash', 'I. Tiền và tương đương tiền'], ['short_investments', 'II. Đầu tư tài chính ngắn hạn'],
  ['receivables_total', 'III. Các khoản phải thu ngắn hạn'], ['receivables_external', '- Công nợ ngoài'], ['receivables_internal', '- Công nợ nội bộ'],
  ['inventory_total', 'IV. Hàng tồn kho (CP ĐTXD dở dang)'], ['inventory_goods', '- Hàng tồn kho'], ['cip', '- Chi phí xây dựng cơ bản dở dang'],
  ['current_other', 'V. Tài sản ngắn hạn khác'], ['fixed_assets', 'I. Tài sản cố định (hữu hình + vô hình)'],
  ['investment_property', 'II. Bất động sản đầu tư'], ['long_investments', 'III. Đầu tư tài chính dài hạn'], ['long_other', 'IV. Tài sản dài hạn khác'],
];
export const SOURCE_FIELDS: [string, string][] = [
  ['short_borrowings', '- Vay và nợ thuê tài chính NH'], ['trade_payables', '- Phải trả người bán ngắn hạn'],
  ['trade_payables_external', '+ Công nợ ngoài'], ['trade_payables_internal', '+ Công nợ nội bộ'],
  ['customer_advances_internal', '- Người mua trả tiền trước - Công nợ nội bộ'], ['tax_payables', '- Thuế và các khoản nộp NS'],
  ['employee_payables', '- Phải trả người lao động'], ['unearned_revenue', '- Doanh thu chưa thực hiện'], ['short_other', '- Nợ ngắn hạn khác'],
  ['long_borrowings', '- Vay và nợ thuê tài chính DH'], ['long_accrued', '- Chi phí phải trả dài hạn'], ['long_debt_other', '- Nợ dài hạn khác'],
  ['owner_equity', 'I. Vốn đầu tư của chủ sở hữu'], ['retained_earnings', 'II. Lợi nhuận sau thuế chưa phân phối'],
  ['retained_earnings_book', 'III. Lợi nhuận sau thuế chưa phân phối (sổ TC)'], ['equity_other', 'IV. Vốn khác'],
];
export const BS_FIELDS = new Map([...ASSET_FIELDS, ...SOURCE_FIELDS]);

/** The Khối's summarize(): sub-lines (external / internal, goods / work in progress) are detail of a total, never added twice. */
export function bsSummary(data: Record<string, bigint>) {
  const n = (k: string) => data[k] ?? 0n;
  const currentAssets = n('cash') + n('short_investments') + n('receivables_total') + n('inventory_total') + n('current_other');
  const longAssets = n('fixed_assets') + n('investment_property') + n('long_investments') + n('long_other');
  const shortDebt = n('short_borrowings') + n('trade_payables') + n('customer_advances_internal') + n('tax_payables') + n('employee_payables') + n('unearned_revenue') + n('short_other');
  const longDebt = n('long_borrowings') + n('long_accrued') + n('long_debt_other');
  const liabilities = shortDebt + longDebt;
  const equity = n('owner_equity') + n('retained_earnings') + n('retained_earnings_book') + n('equity_other');
  return {
    currentAssets, longAssets, totalAssets: currentAssets + longAssets, shortDebt, longDebt, liabilities, equity, totalSources: liabilities + equity,
    difference: currentAssets + longAssets - liabilities - equity, receivablesInternal: n('receivables_internal'), payablesInternal: n('trade_payables_internal') + n('customer_advances_internal'),
  };
}
