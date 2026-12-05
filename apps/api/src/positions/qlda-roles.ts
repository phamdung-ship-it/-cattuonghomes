import type { Permission } from '../access/permissions';

/**
 * The roles of the Khối's own QLDA app and the seats of our org chart that stand for them (docs/qlda-parity/menu-by-role.md).
 * The first seat of each role is the one its test account holds.
 */
export const QLDA_ROLE_SEATS = {
  LD: ['HOME-BOD-01'],
  GDDA: ['HOME-PMO-01'],
  PLDA: ['HOME-PMO-02'],
  KTKH: ['HOME-PMO-04'],
  QLCL: ['HOME-PMO-03', 'HOME-PMO-05', 'HOME-PMO-06', 'HOME-PMO-07'],
  KTDA: ['HOME-FIN-02', 'HOME-FIN-01'],
  PCKS: ['HOME-ADM-02', 'HOME-IC-01'],
  QTHT: ['HOME-ADM-04'],
} as const;
export type QldaRole = keyof typeof QLDA_ROLE_SEATS;

/**
 * Each item of their QLDA menu and the roles their sidebar shows it to, read from their running app on 30/11/2026
 * (GET /session/menu per role; MN-15, 16, 17, 40, 54, 56, 64 from menu.json `chi_vai_tro` and each role's X rights,
 * because their local copy has those function groups switched off). The right `pm.menu.<code>` shows the item.
 */
export const QLDA_MENU: [code: string, label: string, roles: QldaRole[]][] = [
  ['MN-30', 'Bảng điều hành Tập đoàn', ['LD', 'GDDA', 'PCKS']],
  ['MN-02', 'Hộp duyệt tập trung', ['LD', 'GDDA', 'PLDA', 'KTKH', 'QLCL', 'KTDA', 'PCKS', 'QTHT']],
  ['MN-03', 'Rủi ro và cảnh báo', ['LD', 'GDDA', 'PLDA', 'KTKH', 'QLCL', 'KTDA', 'PCKS', 'QTHT']],
  ['MN-06', 'Báo cáo tuần', ['LD', 'GDDA', 'PLDA', 'KTKH', 'QLCL', 'PCKS']],
  ['MN-31', 'Trung tâm thông báo', ['LD', 'GDDA', 'PLDA', 'KTKH', 'QLCL', 'KTDA', 'PCKS', 'QTHT']],
  ['MN-01', 'Tổng quan dự án', ['LD', 'GDDA', 'PLDA', 'KTKH', 'QLCL', 'KTDA', 'PCKS']],
  ['MN-32', 'Gói thầu và nhà thầu', ['LD', 'GDDA', 'KTKH', 'QLCL', 'PCKS']],
  ['MN-33', 'Kế hoạch thi công', ['LD', 'GDDA', 'PLDA', 'KTKH', 'QLCL', 'KTDA', 'PCKS']],
  ['MN-34', 'Nhật ký công trường', ['LD', 'GDDA', 'PLDA', 'KTKH', 'QLCL', 'KTDA', 'PCKS']],
  ['MN-04', 'Tiến trình', ['LD', 'GDDA', 'PLDA', 'KTKH', 'QLCL', 'KTDA', 'PCKS', 'QTHT']],
  ['MN-42', 'Mốc', ['LD', 'GDDA', 'PLDA', 'KTKH', 'QLCL', 'KTDA', 'PCKS', 'QTHT']],
  ['MN-05', 'Concept dự án', ['LD', 'GDDA', 'PLDA', 'KTKH', 'PCKS']],
  ['MN-43', 'Cập nhật tiến độ', ['LD', 'GDDA', 'PLDA', 'KTKH', 'QLCL', 'KTDA', 'PCKS', 'QTHT']],
  ['MN-44', 'Dòng thời gian', ['LD', 'GDDA', 'PLDA', 'KTKH', 'QLCL', 'KTDA', 'PCKS', 'QTHT']],
  ['MN-68', 'Tổng quan pháp lý', ['LD', 'GDDA', 'PLDA', 'KTKH', 'QLCL', 'KTDA', 'PCKS']],
  ['MN-69', 'Kế hoạch pháp lý', ['LD', 'GDDA', 'PLDA', 'KTKH', 'QLCL', 'KTDA', 'PCKS']],
  ['MN-70', 'Checklist hồ sơ', ['LD', 'GDDA', 'PLDA', 'KTKH', 'QLCL', 'KTDA', 'PCKS']],
  ['MN-71', 'Dự thảo văn bản', ['LD', 'GDDA', 'PLDA', 'KTKH', 'QLCL', 'KTDA', 'PCKS']],
  ['MN-72', 'Bồi thường từng hộ', ['LD', 'GDDA', 'PLDA', 'KTKH', 'QLCL', 'KTDA', 'PCKS']],
  ['MN-73', 'Thư viện checklist mẫu', ['LD', 'GDDA', 'PLDA', 'KTKH', 'QLCL', 'KTDA', 'PCKS']],
  ['MN-15', 'Hồ sơ thiết kế', ['LD', 'GDDA', 'KTKH', 'QLCL', 'PCKS', 'QTHT']],
  ['MN-64', 'Bóc tách khối lượng', ['LD', 'GDDA', 'KTKH', 'QLCL', 'PCKS']],
  ['MN-40', 'Thay đổi thiết kế', ['LD', 'GDDA', 'KTKH', 'QLCL', 'PCKS']],
  ['MN-07', 'Tổng mức đầu tư', ['LD', 'GDDA', 'KTKH', 'KTDA', 'PCKS']],
  ['MN-67', 'Danh sách dự toán', ['LD', 'GDDA', 'KTKH', 'QLCL', 'PCKS']],
  ['MN-66', 'Quy tắc ghép khối lượng', ['LD', 'GDDA', 'KTKH', 'QLCL', 'PCKS']],
  ['MN-65', 'Quản trị đơn giá', ['LD', 'GDDA', 'KTKH', 'PCKS']],
  ['MN-51', 'Tổng hợp chi phí', ['LD', 'GDDA', 'KTKH', 'KTDA', 'PCKS']],
  ['MN-53', 'Phát sinh tăng/giảm', ['LD', 'GDDA', 'PLDA', 'KTKH', 'KTDA', 'PCKS']],
  ['MN-16', 'Kế hoạch giao thầu', ['LD', 'GDDA', 'KTKH', 'QLCL', 'PCKS', 'QTHT']],
  ['MN-08', 'Gói thầu và dự toán gói', ['LD', 'GDDA', 'KTKH', 'QLCL', 'PCKS']],
  ['MN-54', 'HSYC, HSĐX', ['LD', 'GDDA', 'KTKH', 'QLCL', 'PCKS', 'QTHT']],
  ['MN-56', 'Mẫu HSYC', ['LD', 'GDDA', 'KTKH', 'QLCL', 'PCKS']],
  ['MN-10', 'Biên bản nghiệm thu', ['LD', 'GDDA', 'KTKH', 'QLCL', 'KTDA', 'PCKS']],
  ['MN-57', 'Kiểm soát vượt giá trị hợp đồng', ['LD', 'GDDA', 'KTKH', 'KTDA', 'PCKS']],
  ['MN-58', 'Hồ sơ đính kèm nghiệm thu', ['LD', 'GDDA', 'PLDA', 'KTKH', 'QLCL', 'KTDA', 'PCKS']],
  ['MN-59', 'Hồ sơ quyết toán', ['LD', 'GDDA', 'PLDA', 'KTKH', 'KTDA', 'PCKS']],
  ['MN-09', 'Danh sách hợp đồng', ['LD', 'GDDA', 'PLDA', 'KTKH', 'KTDA', 'PCKS', 'QTHT']],
  ['MN-11', 'Đề nghị thanh toán', ['LD', 'GDDA', 'PLDA', 'KTKH', 'KTDA', 'PCKS', 'QTHT']],
  ['MN-60', 'Tạm ứng và thu hồi', ['LD', 'GDDA', 'PLDA', 'KTKH', 'KTDA', 'PCKS', 'QTHT']],
  ['MN-61', 'Giữ lại và bảo lãnh', ['LD', 'GDDA', 'PLDA', 'KTKH', 'KTDA', 'PCKS']],
  ['MN-62', 'Lũy kế thanh toán', ['LD', 'GDDA', 'KTKH', 'KTDA', 'PCKS']],
  ['MN-12', 'Bồi thường, hỗ trợ (BTHT)', ['LD', 'GDDA', 'PLDA', 'KTDA', 'PCKS', 'QTHT']],
  ['MN-17', 'Hợp đồng thu, NOXH', ['LD', 'GDDA', 'PLDA', 'KTKH', 'KTDA', 'PCKS', 'QTHT']],
  ['MN-14', 'Sổ văn bản', ['LD', 'GDDA', 'PLDA', 'KTKH', 'QLCL', 'KTDA', 'PCKS', 'QTHT']],
  ['MN-63', 'Kho mẫu biểu', ['LD', 'GDDA', 'PLDA', 'KTKH', 'QLCL', 'KTDA', 'PCKS']],
  ['MN-47', 'Văn bản pháp luật và hiệu lực', ['LD', 'GDDA', 'PLDA', 'KTKH', 'QLCL', 'KTDA', 'PCKS']],
  ['MN-25', 'Người dùng', ['QTHT']],
  ['MN-26', 'Phân công vai trò và quyền', ['QTHT']],
  ['MN-27', 'Luồng duyệt và cấu hình', ['QTHT']],
  ['MN-20', 'Danh mục dùng chung', ['LD', 'GDDA', 'PLDA', 'KTKH', 'QLCL', 'KTDA', 'PCKS', 'QTHT']],
  ['MN-21', 'Tham số và quy tắc cảnh báo', ['LD', 'GDDA', 'PLDA', 'KTKH', 'KTDA', 'PCKS']],
  ['MN-23', 'Tra cứu nhật ký', ['QTHT']],
  ['MN-29', 'Quản trị Trợ lý AI', ['QTHT']],
  ['MN-24', 'Bảo vệ dữ liệu cá nhân', ['LD', 'PCKS']],
];

export const menuRight = (code: string) => `pm.menu.${code.replace('-', '').toLowerCase()}` as Permission;

/** The menu rights a seat holds as the role(s) it stands for. */
export function menuRightsOf(seat: string): Permission[] {
  const roles = (Object.keys(QLDA_ROLE_SEATS) as QldaRole[]).filter((r) => (QLDA_ROLE_SEATS[r] as readonly string[]).includes(seat));
  return QLDA_MENU.filter(([, , who]) => who.some((r) => roles.includes(r))).map(([code]) => menuRight(code));
}
