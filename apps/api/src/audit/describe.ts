/** What an audited call did, in words: «Duyệt · Đề nghị chi» rather than «POST /finance/spends/<uuid>/approve». */
const RESOURCES: [string, string][] = [
  ['/auth/login', 'Đăng nhập'], ['/auth/logout', 'Đăng xuất'], ['/auth/refresh', 'Gia hạn phiên đăng nhập'], ['/auth', 'Tài khoản đăng nhập'],
  ['/approvals', 'Phê duyệt'], ['/files', 'Tệp đính kèm'], ['/upload/files', 'Tệp đính kèm'], ['/staff', 'Hồ sơ nhân sự'], ['/intake', 'Hộp nạp tài liệu'],
  ['/work-plans', 'Kế hoạch công việc'], ['/dept-plans', 'Kế hoạch năm của phòng'], ['/attendance', 'Chấm công'], ['/payroll', 'Lương'],
  ['/ops/cycles', 'BSC, KPI'], ['/ops/succession', 'Kế nhiệm'], ['/ops', 'Vận hành'], ['/meetings', 'Họp'], ['/letters', 'Văn thư'],
  ['/drawings', 'Bản vẽ'], ['/inspections', 'Nghiệm thu'], ['/schedule', 'Tiến độ'], ['/payments', 'Thanh toán hợp đồng'], ['/contracts', 'Hợp đồng'],
  ['/projects', 'Dự án'], ['/positions', 'Vị trí'], ['/position-holders', 'Người giữ vị trí'], ['/accounts', 'Tài khoản'], ['/delegations', 'Ủy quyền'],
  ['/finance/spends', 'Đề nghị chi'], ['/finance/budgets', 'Ngân sách'], ['/finance/transfers', 'Lệnh chuyển tiền'], ['/finance/reports', 'Báo cáo tài chính'], ['/finance', 'Tài chính'],
  ['/sale/titles', 'Sổ đỏ'], ['/sale/customers', 'Khách hàng'], ['/sale/units', 'Căn'], ['/sale/bookings', 'Giữ chỗ'], ['/sale/contracts', 'Hợp đồng bán'],
  ['/sale/ledger', 'Công nợ khách hàng'], ['/sale/bank-lines', 'Sao kê ngân hàng'], ['/sale/price-lists', 'Bảng giá'], ['/sale/receipts', 'Thu tiền'],
  ['/sale/leads', 'Khách tiềm năng'], ['/sale/stock', 'Tồn kho căn'], ['/sale/launch-checks', 'Kiểm tra mở bán'], ['/sale/installments', 'Lịch thu'],
  ['/sale/tickets', 'Yêu cầu khách hàng'], ['/sale', 'Kinh doanh'],
  ['/legal/templates', 'Mẫu hợp đồng'], ['/legal/reviews', 'Rà soát pháp lý'], ['/legal/law-changes', 'Văn bản pháp luật mới'], ['/legal/contracts', 'Hợp đồng (pháp chế)'],
  ['/legal/settings', 'Cài đặt pháp chế'], ['/legal', 'Pháp chế'], ['/control', 'Kiểm soát nội bộ'],
  ['/service-requests', 'Yêu cầu dịch vụ'], ['/complaints', 'Khiếu nại'], ['/quality-inspections', 'Kiểm tra chất lượng'], ['/quality-issues', 'Lỗi chất lượng'],
  ['/capa', 'Khắc phục phòng ngừa'], ['/master-data', 'Dữ liệu chủ'],
];
const ACTIONS: Record<string, string> = {
  approve: 'Duyệt', reject: 'Trả lại', return: 'Trả lại', submit: 'Trình', sign: 'Ký', confirm: 'Xác nhận', close: 'Đóng', cancel: 'Huỷ', done: 'Báo xong',
  pay: 'Chi', state: 'Đổi trạng thái', status: 'Đổi trạng thái', reopen: 'Mở lại', assign: 'Giao việc', notes: 'Ghi chú', conclude: 'Kết luận', ready: 'Sẵn sàng',
  liquidate: 'Thanh lý', deposit: 'Ghi tiền cọc', checklist: 'Cập nhật danh mục kiểm tra', unbatch: 'Tách khỏi đợt', waive: 'Miễn', review: 'Rà soát', result: 'Ghi kết quả',
  punch: 'Chấm công', import: 'Nhập Excel', export: 'Xuất', unlock: 'Mở khoá', lock: 'Khoá', revoke: 'Thu hồi', interactions: 'Ghi tương tác',
};
const VERBS: Record<string, string> = { GET: 'Xem', POST: 'Tạo', PATCH: 'Sửa', PUT: 'Sửa', DELETE: 'Xoá' };
const ID = /^([0-9a-f-]{36}|\d+|[A-Z]{2,}[-\w]*|\d{4}-(Q\d|\d{2}))$/;

export function describe(method: string, path: string): string {
  const clean = path.split('?')[0]!.replace(/^\/api/, '');
  const resource = RESOURCES.find(([p]) => clean === p || clean.startsWith(`${p}/`))?.[1] ?? 'Hệ thống';
  if (/^\/auth\/(login|logout|refresh)$/.test(clean)) return resource;
  const last = clean.split('/').filter((x) => x && !ID.test(x)).at(-1) ?? '';
  const action = method !== 'GET' && ACTIONS[last] ? ACTIONS[last] : VERBS[method] ?? method;
  return `${action} · ${resource}`;
}
