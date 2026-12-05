import ExcelJS from 'exceljs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { amountOf, dateOf } from '../finance/sheets';

/**
 * The 19 Excel templates the Khối fills to bring a project into the app («Bộ mẫu nhập liệu ERP Khối Home»).
 * Headers are the contract with the files already sent out (docs/customer/2026-11-19-data-templates/build.py):
 * rename one there and here together, or files the Khối sends back stop loading.
 */
export type Kind = 'text' | 'date' | 'money' | 'pct' | 'int';
export interface Col { h: string; w: number; req: boolean; list?: string; kind: Kind; note?: string; alt?: string[] }
export interface TemplateSpec { key: string; title: string; owner: string; when: string; cols: Col[]; example?: (string | number | null)[] }

const col = (h: string, w = 18, req = false, list?: string, kind: Kind = 'text', note?: string): Col => ({ h, w, req, list, kind, note });
const T: Kind = 'text', D: Kind = 'date', M: Kind = 'money', P: Kind = 'pct';

export const LISTS: Record<string, string[]> = {
  'Có/Không': ['Có', 'Không'],
  'Loại công trình': ['CC – Chung cư', 'LK – Liền kề', 'XH – Công trình xã hội', 'HT – Hạ tầng', 'CH – Hạng mục chung', 'TV – Tư vấn', 'QL – Quản lý dự án', 'DP – Dự phòng', 'KH – Chi phí khác', 'GP – Giải phóng mặt bằng'],
  'Nhóm chi phí': ['XD – Xây lắp', 'TB – Thiết bị', 'TV – Tư vấn', 'QL – Quản lý', 'KH – Chi phí khác', 'DP – Dự phòng', 'GP – Giải phóng mặt bằng', 'LV – Lãi vay'],
  'Tình trạng dự án': ['Đang chuẩn bị', 'Đang thực hiện', 'Đã hoàn thành'],
  // codes.ts PROJECT_KINDS and PROJECT_GRADES
  'Loại dự án': ['XH – Nhà ở xã hội', 'TM – Nhà ở thương mại', 'HH – Hỗn hợp'],
  'Cấp công trình': ['Cấp đặc biệt', 'Cấp I', 'Cấp II', 'Cấp III', 'Cấp IV'],
  'Trạng thái gói thầu': ['Kế hoạch', 'Mời thầu', 'Đã ký', 'Thực hiện', 'Quyết toán', 'Đóng'],
  'Hình thức lựa chọn nhà thầu': ['Đấu thầu rộng rãi', 'Đấu thầu hạn chế', 'Chỉ định thầu', 'Chào hàng cạnh tranh', 'Mua sắm trực tiếp', 'Tự thực hiện'],
  'Nhóm hợp đồng': ['Thi công', 'Tư vấn', 'Kiểm định', 'Khác'],
  'Loại giá hợp đồng': ['Trọn gói', 'Đơn giá cố định', 'Đơn giá điều chỉnh', 'Theo thời gian'],
  'Tình trạng hợp đồng': ['Đang thực hiện', 'Dừng', 'Quyết toán'],
  'Vai trò đối tác': ['Nhà thầu thi công', 'Tư vấn', 'Nhà cung cấp', 'Kiểm định', 'Cơ quan nhà nước', 'Khác'],
  'Loại bảo lãnh': ['Tạm ứng', 'Thực hiện hợp đồng', 'Bảo hành', 'Bảo lãnh người mua nhà', 'Khác'],
  'Trạng thái pháp lý': ['Đã xong', 'Đang làm', 'Chưa làm', 'Đã có'],
  'Giới tính': ['Nam', 'Nữ'],
  'Loại hợp đồng lao động': ['Thử việc', 'Xác định thời hạn', 'Không xác định thời hạn', 'Dịch vụ, cộng tác'],
  'Loại sản phẩm bán hàng': ['Căn hộ', 'Nhà liền kề', 'Biệt thự', 'Shophouse', 'Đất nền', 'Nhà ở xã hội', 'Văn phòng', 'Ki-ốt'],
  'Loại tài sản': ['TSCĐ – Tài sản cố định', 'CCDC – Công cụ dụng cụ', 'IT – Thiết bị CNTT', 'XE – Phương tiện', 'PM – Phần mềm'],
};

/**
 * Words the Khối used in the files sent back on 21/11 for a pick-list value, read as the list's own value. «Không
 * thực hiện» has no package state of its own: it is kept as «Đóng» and the check says so.
 */
export const ALIASES: Record<string, Record<string, string>> = {
  'Trạng thái gói thầu': { 'Chưa thực hiện': 'Kế hoạch', 'Đang thực hiện': 'Thực hiện', 'Không thực hiện': 'Đóng' },
  'Loại dự án': { NOXH: 'XH – Nhà ở xã hội', 'Nhà ở xã hội': 'XH – Nhà ở xã hội', 'Thương mại': 'TM – Nhà ở thương mại', 'Nhà ở thương mại': 'TM – Nhà ở thương mại', 'Hỗn hợp': 'HH – Hỗn hợp' },
  'Có/Không': { 'Chưa thực hiện': 'Không', 'Chưa': 'Không', 'Chưa đạt': 'Không', 'Đã đạt': 'Có' },
};

/** A delegation «until a new decision» has no end date; it is kept with this one. */
export const OPEN_END = '2099-12-31';

export const TEMPLATES: TemplateSpec[] = [
  { key: '01', title: 'Dự án', owner: 'Trưởng phòng Quản lý dự án', when: 'Mọi dự án', cols: [
    col('Mã dự án', 10, true, undefined, T, '2 chữ số, ví dụ 08. Đã dùng thì không đổi.'),
    col('Tên dự án', 45, true), col('Tên gọi ngắn', 20, true, undefined, T, 'Tên hiện trên màn hình, ví dụ Đại Hưng Phát'),
    col('Pháp nhân chủ đầu tư', 28, true, 'Pháp nhân'), col('Địa điểm', 40, true), col('Loại hình', 16, true, 'Loại dự án'),
    col('Cấp công trình', 12, false, 'Cấp công trình'), col('Nguồn vốn', 24), col('Cấp quyết định đầu tư', 20),
    col('Quy mô', 20, true, undefined, T, 'Diện tích đất, diện tích sàn, số căn'),
    col('Tổng mức đầu tư (đồng)', 20, true, undefined, M), col('Số quyết định phê duyệt tổng mức', 22),
    col('Tình trạng pháp lý hiện tại', 34, true, undefined, T, 'Một câu: đang ở bước nào'),
    col('Ngày bắt đầu', 13, true, undefined, D), col('Ngày kết thúc dự kiến', 13, true, undefined, D),
    col('Tình trạng', 16, true, 'Tình trạng dự án'), col('Ghi chú', 30),
  ] },
  { key: '02', title: 'Công trình', owner: 'Trưởng phòng Quản lý dự án', when: 'Mọi dự án', cols: [
    col('Mã công trình', 13, true, undefined, T, 'Mã dự án.số thứ tự, ví dụ 08.01. Công trình kỹ thuật dùng chữ: 08.TV, 08.QL, 08.DP, 08.GP'),
    col('Tên công trình', 40, true), col('Mã dự án', 10, true), col('Loại công trình', 24, true, 'Loại công trình'),
    col('Quy mô', 22), col('Ngày bắt đầu', 13, false, undefined, D), col('Ngày kết thúc', 13, false, undefined, D), col('Ghi chú', 30),
  ] },
  { key: '03', title: 'Hạng mục chuẩn', owner: 'Chuyên viên Hợp đồng – Khối lượng – Chi phí', when: 'Một lần cho cả Khối', cols: [
    col('Mã hạng mục', 12, true, undefined, T, '2 chữ cái, ví dụ EC = ép cọc'), col('Tên hạng mục', 55, true),
    col('Giữ trong bộ chuẩn', 14, true, 'Có/Không', T, 'Bộ chuẩn 50–61 mã dùng chung mọi dự án; mã cũ không dùng nữa chọn Không'),
    col('Thay bằng mã', 12, false, undefined, T, 'Nếu hai mã trùng nghĩa: ghi mã giữ lại'), col('Ghi chú', 30),
  ] },
  { key: '04', title: 'Gói thầu', owner: 'Chuyên viên Hợp đồng – Khối lượng – Chi phí', when: 'Mọi dự án; dự án mới theo kế hoạch lựa chọn nhà thầu đã duyệt', cols: [
    col('Mã gói thầu', 16, true, undefined, T, 'Mã dự án.công trình.hạng mục.số thứ tự, ví dụ 08.01.XD.01'),
    col('Tên gói thầu', 45, true), col('Mã dự án', 10, true), col('Mã công trình', 13, true), col('Mã hạng mục', 11, true),
    col('Nhóm chi phí', 18, true, 'Nhóm chi phí'),
    col('Giá gói thầu trước thuế (đồng)', 20, true, undefined, M, 'Lấy từ dự toán G8 hoặc kế hoạch lựa chọn nhà thầu'),
    col('Thuế GTGT (đồng)', 16, false, undefined, M), col('Hình thức lựa chọn nhà thầu', 22, false, 'Hình thức lựa chọn nhà thầu'),
    col('Loại giá hợp đồng', 18, false, 'Loại giá hợp đồng'), col('Thời gian bắt đầu lựa chọn nhà thầu', 16, false, undefined, D),
    col('Thời gian thực hiện hợp đồng (ngày)', 14, false, undefined, 'int'), col('Khối lượng chính', 26, false, undefined, T, 'Ví dụ 12.500 m2 sàn'),
    col('Trạng thái', 14, true, 'Trạng thái gói thầu'), col('Số quyết định kế hoạch lựa chọn nhà thầu', 24), col('Ghi chú', 30),
  ] },
  { key: '05', title: 'Đối tác', owner: 'Chuyên viên Pháp chế; Chuyên viên Hợp đồng – Khối lượng – Chi phí', when: 'Đối tác đã ký hợp đồng', cols: [
    col('Mã số thuế', 14, true, undefined, T, 'Khoá của đối tác: mỗi mã số thuế một dòng'), col('Tên đối tác', 45, true),
    col('Tên viết tắt', 16), col('Vai trò', 18, true, 'Vai trò đối tác'), col('Địa chỉ', 36),
    col('Người đại diện', 22), col('Điện thoại', 14), col('Email', 24),
    col('Ngân hàng', 22, false, undefined, T, 'Bỏ trống nếu chưa chốt'), col('Số tài khoản', 18, false, undefined, T, 'Bỏ trống nếu chưa chốt'), col('Chi nhánh', 22),
    col('Hồ sơ năng lực (tên tệp gửi kèm)', 26), col('Ghi chú', 30),
  ], example: ['0101234567', 'Công ty CP Xây dựng Ví Dụ', 'XD Ví Dụ', 'Nhà thầu thi công', 'Số 1 đường A, Bắc Ninh', 'Nguyễn Văn A', '0900000000', 'lienhe@vidu.vn', 'Vietcombank', '0011000000000', 'Bắc Ninh', 'HSNL-ViDu.pdf'] },
  { key: '06', title: 'Hợp đồng', owner: 'Chuyên viên Hợp đồng – Khối lượng – Chi phí; Kế toán tổng hợp', when: 'Dự án 06, 07 tại ngày chốt; dự án mới nếu đã ký', cols: [
    col('Mã dự án', 10, true), col('Số hợp đồng', 24, true), col('Ngày hợp đồng', 13, true, undefined, D),
    col('Nhóm hợp đồng', 13, true, 'Nhóm hợp đồng'), col('Đối tác', 40, true), col('Mã số thuế đối tác', 14, true),
    col('Nội dung hợp đồng', 45, true), col('Mã chi phí', 18, true, undefined, T, 'Như bảng công nợ giao thầu; mã gói thầu nếu có'),
    col('Mã gói thầu', 16, false, undefined, T, 'Nếu hợp đồng thuộc một gói ở sheet 04'), col('Loại giá hợp đồng', 16, false, 'Loại giá hợp đồng'),
    col('Giá trị hợp đồng (đồng)', 18, true, undefined, M), col('Giá trị phụ lục (đồng)', 16, false, undefined, M),
    col('Nghiệm thu luỹ kế (đồng)', 18, true, undefined, M), col('Được thanh toán luỹ kế (đồng)', 18, true, undefined, M),
    col('Tạm ứng (đồng)', 16, true, undefined, M), col('Đã khấu trừ tạm ứng (đồng)', 16, true, undefined, M),
    col('Đã thanh toán (đồng)', 18, true, undefined, M), col('Bảo hành giữ lại (đồng)', 16, false, undefined, M),
    col('Tình trạng', 15, true, 'Tình trạng hợp đồng'),
    col('Tỷ lệ tạm ứng', 11, false, undefined, P, 'Chỉ hợp đồng còn thanh toán tiếp'),
    col('Tỷ lệ thu hồi tạm ứng mỗi đợt', 13, false, undefined, P, 'Chỉ hợp đồng còn thanh toán tiếp'),
    col('Tỷ lệ giữ lại bảo hành', 11, false, undefined, P, 'Chỉ hợp đồng còn thanh toán tiếp'),
    col('Ngày bắt đầu', 13, false, undefined, D), col('Ngày kết thúc', 13, false, undefined, D), col('Ghi chú', 30),
  ] },
  { key: '07', title: 'Ngân sách', owner: 'Kế toán trưởng', when: 'Dự án 06, 07 tại ngày chốt; dự án mới từ dự toán G8', cols: [
    col('Mã dự án', 10, true), col('Mã gói thầu', 16, false, undefined, T, 'Ghi mã gói hoặc chỉ ghi nhóm chi phí'),
    col('Nhóm chi phí', 18, true, 'Nhóm chi phí'), col('Nội dung', 36, true),
    col('Ngân sách duyệt (đồng)', 18, true, undefined, M), { ...col('Đã chi luỹ kế theo MISA (đồng)', 18, false, undefined, M), alt: ['Đã chi luỹ kế (đồng)'] },
    col('Căn cứ (số quyết định, tệp G8)', 28), col('Ghi chú', 30),
  ], example: ['08', '08.01.XD.01', 'XD – Xây lắp', 'Xây lắp nhà NOXH01', 250_000_000_000, 0, 'Dự toán G8 lần 1'] },
  { key: '08', title: 'Tiến độ, mốc', owner: 'Trưởng phòng Quản lý dự án', when: 'Mốc còn lại (06, 07); mốc chính của dự án mới', cols: [
    col('Mã dự án', 10, true), col('Mã công trình hoặc gói thầu', 18, false, undefined, T, 'Bỏ trống nếu là mốc cả dự án'),
    col('Tên mốc', 40, true, undefined, T, 'Ví dụ: Khởi công, Xong móng, Cất nóc, Nghiệm thu bàn giao'),
    col('Ngày kế hoạch', 13, true, undefined, D), col('Đã đạt', 9, true, 'Có/Không'), col('Ngày đạt thực tế', 13, false, undefined, D),
    col('% hoàn thành hiện tại', 12, false, undefined, P, 'Của công trình hoặc gói, tại ngày chốt'), col('Ghi chú', 30),
  ], example: ['08', '08.01', 'Khởi công nhà NOXH01', '2027-03-01', 'Không', null, 0] },
  { key: '09', title: 'Pháp lý', owner: 'Chuyên viên Phát triển dự án & Pháp lý đầu tư', when: 'Mọi dự án đang chạy và dự án mới', cols: [
    col('Mã dự án', 10, true), col('Thủ tục', 45, true, undefined, T, 'Hệ thống có sẵn lộ trình theo loại dự án; ở đây chỉ cần thủ tục đã xong và đang làm'),
    col('Cơ quan giải quyết', 26), col('Trạng thái', 12, true, 'Trạng thái pháp lý'),
    col('Ngày xong', 13, false, undefined, D), col('Số văn bản kết quả', 22), col('Hạn dự kiến (thủ tục đang làm)', 14, false, undefined, D),
    col('Vị trí phụ trách', 30, false, 'Vị trí'), col('Ghi chú', 30),
  ], example: ['08', 'Chấp thuận chủ trương đầu tư', 'UBND tỉnh Bắc Ninh', 'Đã xong', '2025-06-10', '123/QĐ-UBND', null, 'HOME-PMO-02 – Chuyên viên Phát triển dự án & Pháp lý đầu tư'] },
  { key: '10', title: 'Vay', owner: 'Kế toán trưởng', when: 'Khoản vay còn dư nợ tại ngày chốt', cols: [
    col('Pháp nhân vay', 24, true, 'Pháp nhân'), col('Ngân hàng', 22, true), col('Số hợp đồng vay', 22, true),
    col('Ngày ký', 13, false, undefined, D), col('Ngày giải ngân', 13, false, undefined, D), col('Ngày đáo hạn', 13, true, undefined, D),
    col('Hạn mức (đồng)', 18, true, undefined, M), col('Dư nợ tại ngày chốt (đồng)', 18, true, undefined, M),
    col('Lãi suất (%/năm)', 11, false, undefined, P), col('Mã dự án', 10), col('Ghi chú', 30),
  ], example: ['CT – Công ty CP Cát Tường', 'BIDV Bắc Ninh', '01/2025/HĐTD', '2025-01-15', '2025-02-01', '2030-01-15', 500_000_000_000, 320_000_000_000, 0.085, '07'] },
  { key: '11', title: 'Bảo lãnh', owner: 'Kế toán trưởng', when: 'Bảo lãnh còn hiệu lực tại ngày chốt', cols: [
    col('Loại bảo lãnh', 20, true, 'Loại bảo lãnh'), col('Số bảo lãnh', 20, true), col('Ngân hàng phát hành', 22, true),
    col('Bên liên quan', 34, true, undefined, T, 'Nhà thầu được bảo lãnh, hoặc bên nhận bảo lãnh'),
    col('Số tiền (đồng)', 18, true, undefined, M), col('Ngày phát hành', 13, false, undefined, D), col('Ngày hết hạn', 13, true, undefined, D),
    col('Số hợp đồng liên quan', 22), col('Mã dự án', 10), col('Ghi chú', 30),
  ], example: ['Thực hiện hợp đồng', 'BL-2026-001', 'Vietinbank Bắc Ninh', 'Công ty CP Xây dựng Ví Dụ', 5_000_000_000, '2026-03-01', '2027-03-01', '01/2026/HĐXD', '07'] },
  { key: '12', title: 'Tạm ứng cá nhân', owner: 'Kế toán tổng hợp', when: 'Tạm ứng còn treo tại ngày chốt', cols: [
    col('Họ tên', 24, true), col('Vị trí', 30, false, 'Vị trí'), col('Mã dự án', 10),
    col('Nội dung tạm ứng', 36, true), col('Ngày tạm ứng', 13, true, undefined, D),
    col('Số tiền còn treo (đồng)', 18, true, undefined, M), col('Hạn hoàn ứng', 13, false, undefined, D), col('Ghi chú', 30),
  ], example: ['Trần Thị B', 'HOME-PMO-05 – Kỹ sư Giám sát & Điều phối hiện trường (1)', '07', 'Tạm ứng chi phí thí nghiệm vật liệu', '2026-10-05', 15_000_000, '2026-11-30'] },
  { key: '13', title: 'Nhân sự', owner: 'Trưởng phòng Hành chính – Tổng hợp', when: 'Một lần cho cả Khối; cập nhật khi đổi người', cols: [
    col('Vị trí', 46, true, 'Vị trí'), col('Họ tên', 24, true), col('Email', 26, true, undefined, T, 'Dùng làm tên đăng nhập'),
    col('Điện thoại', 14), col('Từ ngày', 13, true, undefined, D),
    col('Dự án phụ trách', 16, false, undefined, T, 'Bỏ trống = toàn Khối; nhiều dự án ghi 08, 09'),
    col('Kiêm nhiệm', 9, false, 'Có/Không', T, 'Có nếu người này giữ thêm vị trí khác (thêm một dòng cho vị trí đó); bỏ trống là Không'), col('Ghi chú', 30),
  ] },
  { key: '14', title: 'Uỷ quyền', owner: 'Trưởng phòng Hành chính – Tổng hợp', when: 'Uỷ quyền đang hiệu lực', cols: [
    col('Vị trí uỷ quyền', 46, true, 'Vị trí'), col('Người được uỷ quyền', 24, true),
    col('Email người được uỷ quyền', 26, true), col('Từ ngày', 13, true, undefined, D), col('Đến ngày', 13, false, undefined, D, 'Bỏ trống nếu hiệu lực đến khi có quyết định mới'),
    col('Hạn mức (đồng)', 18, false, undefined, M, 'Bỏ trống nếu không giới hạn'), col('Phạm vi, số văn bản uỷ quyền', 34, true), col('Ghi chú', 30),
  ], example: ['HOME-BOD-01 – Giám đốc Khối Home', 'Nguyễn Văn C', 'c@vidu.vn', '2026-12-01', '2027-06-30', 3_000_000_000, 'Duyệt đề nghị thanh toán hợp đồng, Giấy uỷ quyền 05/UQ'] },
  { key: '15', title: 'Tài khoản dự án', owner: 'Kế toán tổng hợp', when: 'Mọi dự án', cols: [
    col('Mã dự án', 10, false, undefined, T, 'Bỏ trống nếu là tài khoản chung của pháp nhân'), col('Pháp nhân chủ tài khoản', 26, true, 'Pháp nhân'), col('Ngân hàng', 22, true),
    col('Số tài khoản', 18, true), col('Chi nhánh', 22), col('Mục đích', 28, false, undefined, T, 'Thu tiền bán hàng, chi dự án, ký quỹ…'), col('Ghi chú', 30),
  ], example: ['08', 'DHP – Công ty CP Đầu Tư và Xây Dựng Đại Hưng Phát', 'BIDV Bắc Ninh', '0000000000', 'Bắc Ninh', 'Chi dự án'] },
  { key: '16', title: 'Công nợ MISA', owner: 'Kế toán tổng hợp', when: 'Tại ngày chốt, xuất từ MISA', cols: [
    col('Ngày', 13, true, undefined, D), col('Số hợp đồng', 24, true), col('Đối tượng', 40, true), col('Số tiền', 18, true, undefined, M),
  ], example: ['2026-11-30', '01/2026/HĐXD', 'Công ty CP Xây dựng Ví Dụ', 1_250_000_000] },
  { key: '17', title: 'Số dư tài khoản', owner: 'Kế toán tổng hợp', when: 'Tại ngày chốt, xuất từ MISA', cols: [
    col('Ngày', 13, true, undefined, D), col('Tài khoản', 14, true, undefined, T, 'Số hiệu tài khoản MISA, ví dụ 1121'), col('Số tiền', 18, true, undefined, M),
  ], example: ['2026-11-30', '1121', 8_500_000_000] },
  { key: '18', title: 'Hồ sơ nhân sự', owner: 'Chuyên viên Hành chính – Nhân sự', when: 'Cả danh sách nhân sự; người chưa có tài khoản được tạo tài khoản', cols: [
    col('Mã NV', 10, false, undefined, T, 'Ghi mã nhân viên hoặc email để nhận ra người'), col('Email', 26), col('Họ tên', 24, true),
    col('Ngày sinh', 13, false, undefined, D), col('Giới tính', 9, false, 'Giới tính'), col('Số CCCD', 14), col('Ngày cấp CCCD', 13, false, undefined, D), col('Nơi cấp CCCD', 22),
    col('Địa chỉ', 34), col('Trình độ', 26), col('Ngày vào làm', 13, false, undefined, D), col('Thử việc đến', 13, false, undefined, D), col('Số sổ BHXH', 14),
    col('Loại hợp đồng', 20, false, 'Loại hợp đồng lao động'), col('Số hợp đồng', 18), col('Ngày ký hợp đồng', 13, false, undefined, D),
    col('Hợp đồng từ ngày', 13, false, undefined, D), col('Hợp đồng đến ngày', 13, false, undefined, D, 'Bỏ trống nếu không xác định thời hạn'),
    col('Điện thoại', 14), col('Mã số thuế', 14), col('Ngân hàng', 18), col('Số tài khoản', 18), col('Số người phụ thuộc', 10, false, undefined, T, 'Số người giảm trừ gia cảnh'),
  ], example: ['NV0001', 'an.nguyen@cattuong.vn', 'Nguyễn Văn An', '1990-05-01', 'Nam', '001090012345', '2021-06-10', 'Cục Cảnh sát QLHC về TTXH', 'Hà Nội', 'Kỹ sư xây dựng', '2026-01-05', '2026-03-04', '0123456789', 'Xác định thời hạn', '12/2026/HĐLĐ', '2026-03-01', '2026-03-05', '2028-03-04', '0912345678', '8012345678', 'BIDV', '12010000123456', '1'] },
  { key: '19', title: 'Tài sản', owner: 'Chuyên viên Hành chính – Nhân sự', when: 'Khi đưa sổ tài sản đang có vào app; sau mẫu 13', cols: [
    col('Mã tài sản', 16, false, undefined, T, 'Bỏ trống: app tự cấp mã TS-…; ghi mã đã có để sửa'), col('Loại', 22, true, 'Loại tài sản'), col('Tên tài sản', 32, true),
    col('Quy cách', 26), col('Số serial', 18), col('Biển số', 12, false, undefined, T, 'Với phương tiện'), col('Ngày mua', 13, false, undefined, D), col('Nguyên giá', 16, false, undefined, M),
    col('Mã TSCĐ MISA', 16), col('Bộ phận', 10, false, undefined, T, 'Mã bộ phận: BOD, PMO, FIN, ADM, SAL, IC'), col('Người giữ', 24, false, undefined, T, 'Mã nhân viên hoặc email'),
    col('Vị trí', 22), col('Định mức nhiên liệu', 12, false, undefined, T, 'Lít/100 km, với phương tiện'), col('Chu kỳ bảo dưỡng (ngày)', 12, false, undefined, 'int'), col('Ghi chú', 30),
  ], example: [null, 'IT – Thiết bị CNTT', 'Máy tính xách tay Dell Latitude 5440', 'Core i5, 16 GB', 'DL5440-001', null, '2026-03-15', 22_500_000, '2113-001', 'ADM', 'NV0001', 'Văn phòng tầng 5', null, 365, null] },
  { key: '20', title: 'Sản phẩm bán hàng', owner: 'Trưởng phòng Kinh doanh', when: 'Trước khi lập bảng giá đợt đầu; sau mẫu 01, 02', cols: [
    col('Mã dự án', 10, true), col('Mã sản phẩm', 16, true, undefined, T, 'Mã căn hoặc lô, duy nhất trong dự án'), col('Loại', 16, true, 'Loại sản phẩm bán hàng'),
    col('Khu / toà', 14, false, undefined, T, 'Toà nhà, dãy hoặc khu chứa sản phẩm'), col('Mã công trình', 14, false, undefined, T, 'Mã công trình ở mẫu 02, nếu có'), col('Tầng', 8, false, undefined, 'int'),
    col('Số phòng ngủ', 10, false, undefined, 'int'), col('Diện tích đất (m²)', 12), col('Diện tích sàn (m²)', 12, false, undefined, T, 'Thông thủy với căn hộ'), col('Hướng', 12), col('View', 18),
    col('Giá niêm yết', 18, false, undefined, M, 'Trước thuế GTGT; bảng giá đợt đầu lấy giá này'), col('Ghi chú', 30),
  ], example: ['08', 'LK01-05', 'Nhà liền kề', 'LK01', null, null, 4, 90, 315, 'Đông Nam', 'Công viên', 6_200_000_000, null] },
];

export const fileName = (t: TemplateSpec) => `${t.key} ${t.title}.xlsx`;
export const EXAMPLE_NOTE = 'Dòng ví dụ – xoá khi điền';
const DATA_SHEET = 'Dữ liệu';
const NAVY = 'FF07142C', NAVY_OPT = 'FF5B6B8C', YELLOW = 'FFFFF2A8', GREY = 'FFEEEEEE';

const PROMPT = `Bạn là chuyên viên nhập liệu. Tôi gửi kèm tệp mẫu «{name}» của ERP Khối Home và các tệp số liệu của tôi (bảng công nợ, danh mục, hợp đồng, xuất MISA, quyết định, dự toán G8…).

Việc cần làm:
1. Đọc sheet «Hướng dẫn» và tiêu đề cột ở sheet «Dữ liệu» (kể cả ghi chú trên tiêu đề).
2. Lấy thông tin từ các tệp tôi gửi, điền vào đúng cột của sheet «Dữ liệu». Ưu tiên lấp các ô vàng; giữ các dòng đã có, chỉ bổ sung.
3. Giữ nguyên tên sheet, tiêu đề cột, thứ tự cột. Không thêm sheet, không thêm cột.
4. Cột có danh sách chọn: chỉ dùng giá trị trong sheet «Danh mục».
5. Ngày dạng dd/mm/yyyy; tiền là số nguyên tính bằng đồng; mã số thuế giữ đủ số, kể cả số 0 đầu.
6. Tên và mã số thuế đối tác phải giống tệp «Đối tác» nếu tôi gửi kèm.
7. Không tìm thấy thông tin thì để trống, không đoán, không bịa. Ghi ở cột Ghi chú nguồn đã dùng hoặc lý do để trống.
8. Xoá dòng ví dụ (ô xám).
9. Trả lại một tệp .xlsx cùng cấu trúc, kèm danh sách ngắn: ô nào còn trống và cần ai cung cấp.`;

export type Cell = string | number | null;
const asCell = (v: Cell, kind: Kind): ExcelJS.CellValue => (kind === 'date' && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : v);

/**
 * One template as a workbook: «Hướng dẫn», «Dữ liệu» (the rows given, or a grey example row when there are none)
 * and «Danh mục» with the pick lists; `lists` adds the ones read from the database (positions, legal entities).
 */
export async function templateWorkbook(t: TemplateSpec, rows: Cell[][], lists: Record<string, string[]>): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const all = { ...LISTS, ...lists };
  const guide = wb.addWorksheet('Hướng dẫn', { views: [{ showGridLines: false }] });
  const ws = wb.addWorksheet(DATA_SHEET);
  const used = [...new Set(t.cols.map((c) => c.list).filter((l): l is string => !!l))];
  const ranges: Record<string, string> = {};
  if (used.length) {
    const ls = wb.addWorksheet('Danh mục', { views: [{ state: 'frozen', ySplit: 1 }] });
    used.forEach((name, i) => {
      const values = all[name] ?? [];
      const c = ls.getColumn(i + 1);
      const letter = c.letter;
      ls.getCell(1, i + 1).value = name;
      ls.getCell(1, i + 1).font = { name: 'Arial', bold: true, color: { argb: 'FFFFFFFF' } };
      ls.getCell(1, i + 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
      values.forEach((v, j) => (ls.getCell(j + 2, i + 1).value = v));
      c.width = Math.max(16, ...values.map((v) => v.length + 2), name.length + 2);
      ranges[name] = `'Danh mục'!$${letter}$2:$${letter}$${Math.max(2, values.length + 1)}`;
    });
  }

  t.cols.forEach((c, j) => {
    const cell = ws.getCell(1, j + 1);
    cell.value = c.h + (c.req ? ' *' : '');
    cell.font = { name: 'Arial', bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: c.req ? NAVY : NAVY_OPT } };
    cell.alignment = { wrapText: true, vertical: 'middle' };
    if (c.note) cell.note = c.note;
    ws.getColumn(j + 1).width = c.w;
  });
  ws.getRow(1).height = 42;
  const example = !rows.length && t.example;
  const body: Cell[][] = example ? [[...t.example!, ...Array(Math.max(0, t.cols.length - t.example!.length - 1)).fill(null), EXAMPLE_NOTE]] : rows;
  const n = Math.max(body.length, 30);
  const fmt: Record<Kind, string> = { date: 'dd/mm/yyyy', money: '#,##0', pct: '0.0%', int: '0', text: '@' };
  for (let i = 0; i < n; i++) {
    const r = body[i] ?? [];
    t.cols.forEach((c, j) => {
      const v = r[j] ?? null;
      const cell = ws.getCell(i + 2, j + 1);
      cell.value = asCell(v, c.kind);
      cell.numFmt = fmt[c.kind];
      const grey = example && i === 0;
      cell.font = { name: 'Arial', italic: !!grey, color: { argb: grey ? 'FF777777' : 'FF000000' } };
      if (grey) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREY } };
      else if (c.req && (v === null || v === '')) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: YELLOW } };
    });
  }
  const last = n + 201;
  // Range validation exists at runtime in exceljs but is missing from its typings.
  const rules = (ws as unknown as { dataValidations: { add(range: string, v: ExcelJS.DataValidation): void } }).dataValidations;
  t.cols.forEach((c, j) => {
    const letter = ws.getColumn(j + 1).letter;
    const range = `${letter}2:${letter}${last}`;
    if (c.list && ranges[c.list]) rules.add(range, { type: 'list', allowBlank: true, formulae: [ranges[c.list]!], showErrorMessage: true, errorTitle: 'Chọn trong danh sách', error: `Chọn một giá trị trong sheet Danh mục, cột «${c.list}».` });
    else if (c.kind === 'money' || c.kind === 'pct') rules.add(range, { type: 'decimal', operator: 'greaterThanOrEqual', allowBlank: true, formulae: [0], showErrorMessage: true, error: 'Nhập số, không nhập chữ.' });
    else if (c.kind === 'date') rules.add(range, { type: 'date', operator: 'greaterThan', allowBlank: true, formulae: [new Date('2000-01-01')], showErrorMessage: true, error: 'Nhập ngày dạng dd/mm/yyyy.' });
  });
  ws.views = [{ state: 'frozen', xSplit: t.cols.length > 6 ? 1 : 0, ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: n + 1, column: t.cols.length } };

  const req = t.cols.flatMap((c, i) => (c.req ? [i] : []));
  const missing = rows.filter((r) => req.some((i) => r[i] === null || r[i] === undefined || r[i] === '')).length;
  const lines: [string, Partial<ExcelJS.Font>][] = [
    [`${t.title} — mẫu nhập liệu ERP Khối Home`, { bold: true, size: 16, color: { argb: NAVY } }],
    [`Người giữ: ${t.owner}. Áp dụng: ${t.when}.`, { color: { argb: 'FF555555' } }],
    [rows.length ? `Tải từ hệ thống: ${rows.length} dòng đang có, ${missing} dòng còn thiếu thông tin. Sửa, thêm dòng rồi nạp lại.` : 'Chưa có dòng nào: điền vào sheet «Dữ liệu».', { bold: true }],
    ['Dùng cho mọi dự án: dự án mới thì thêm dòng vào tệp này, không tạo tệp mới.', { color: { argb: 'FF555555' } }],
    ['', {}],
    ['Cách điền', { bold: true, size: 12, color: { argb: NAVY } }],
    ['• Cột tiêu đề xanh đậm có dấu * là bắt buộc; xanh nhạt là có thì điền.', {}],
    ['• Ô vàng: còn thiếu, cần điền. Ô xám chữ nghiêng: dòng ví dụ, xoá khi điền.', {}],
    ['• Rê chuột lên tiêu đề có góc đỏ để xem giải thích. Cột có mũi tên: chọn trong danh sách, không gõ.', {}],
    ['• Ngày: dd/mm/yyyy. Tiền: đồng, số nguyên, không ghi chữ «đ». Tỷ lệ: 10% hoặc 0,1.', {}],
    ['• Không đổi tên sheet, không đổi hay chèn cột tiêu đề: hệ thống đọc lại đúng các tiêu đề này.', {}],
    ['• Không biết thì để trống, không đoán. Ghi lý do ở cột Ghi chú.', {}],
    ['', {}],
    ['Nhờ AI điền: dán đoạn dưới vào AI, gửi kèm tệp này và các tệp số liệu đang có', { bold: true, size: 12, color: { argb: NAVY } }],
    [PROMPT.replace('{name}', t.title), {}],
  ];
  guide.getColumn(1).width = 110;
  lines.forEach(([text, font], i) => {
    const cell = guide.getCell(i + 1, 1);
    cell.value = text || null;
    cell.font = { name: 'Arial', ...font };
    cell.alignment = { wrapText: true, vertical: 'top' };
  });
  guide.getRow(lines.length).height = 250;
  wb.views = [{ x: 0, y: 0, width: 20000, height: 12000, firstSheet: 0, activeTab: 1, visibility: 'visible' }];
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const text = (v: ExcelJS.CellValue): string => {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  // ExcelJS drops a cached result of 0 and keeps only the formula; read that cell as empty, not «[object Object]».
  if (typeof v === 'object' && ('result' in v || 'formula' in v || 'sharedFormula' in v)) return text(v.result as ExcelJS.CellValue);
  if (typeof v === 'object' && 'richText' in v) return v.richText.map((t) => t.text).join('').trim();
  if (typeof v === 'object' && 'text' in v) return String(v.text).trim();
  return String(v).replace(/\s+/g, ' ').trim();
};
const header = (s: string) => s.replace(/\s*\*\s*$/, '').replace(/\s+/g, ' ').trim().toLowerCase();

export interface SheetRow { at: number; get: (h: string) => string }

/** The «Dữ liệu» sheet of a filled template; refuses a file whose headers were renamed or removed. */
export async function readTemplate(t: TemplateSpec, buffer: Buffer): Promise<SheetRow[]> {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(withoutComments(buffer) as unknown as ArrayBuffer); } catch { throw new TemplateError('Không đọc được tệp Excel.'); }
  const want = t.cols.map((c) => header(c.h));
  const ws = wb.getWorksheet(DATA_SHEET) ?? wb.worksheets.find((s) => want.every((h) => (s.getRow(1).values as ExcelJS.CellValue[]).some((v) => header(text(v)) === h)));
  if (!ws) throw new TemplateError(`Tệp không có sheet «${DATA_SHEET}». Hãy dùng mẫu «${t.key} ${t.title}».`);
  const head = (ws.getRow(1).values as ExcelJS.CellValue[]).map((v) => header(text(v)));
  // A column renamed to one of its known other names is read under its own name.
  for (const c of t.cols) for (const a of c.alt ?? []) { const i = head.indexOf(header(a)); if (i >= 0 && !head.includes(header(c.h))) head[i] = header(c.h); }
  const missing = t.cols.filter((c) => !head.includes(header(c.h))).map((c) => c.h);
  if (missing.length) throw new TemplateError(`Tệp thiếu cột: ${missing.join(', ')}. Có thể đây không phải mẫu «${t.key} ${t.title}», hoặc tiêu đề đã bị sửa.`);
  const rows: SheetRow[] = [];
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const values = new Map<string, string>();
    (row.values as ExcelJS.CellValue[]).forEach((v, i) => { if (head[i]) values.set(head[i]!, text(v)); });
    // The grey example row carries its mark in the last column, which on short templates has no header.
    if (![...values.values()].some(Boolean) || (row.values as ExcelJS.CellValue[]).some((v) => text(v) === EXAMPLE_NOTE)) return;
    // On the shortest templates the mark did not fit (16, 17 sent on 19/11): know the example by its values.
    if (t.example && t.example.every((v, i) => (values.get(header(t.cols[i]!.h)) ?? '') === (v === null ? '' : String(v)))) return;
    rows.push({ at: n, get: (h) => values.get(header(h)) ?? '' });
  });
  return rows;
}

export class TemplateError extends Error {}

/**
 * exceljs crashes on the header notes openpyxl writes (the files sent on 19/11 have them), and reading needs no
 * notes: drop each sheet's link to its comments before loading.
 */
function withoutComments(buffer: Buffer): Buffer {
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(new Uint8Array(buffer)); } catch { return buffer; }
  for (const [name, data] of Object.entries(files)) {
    if (/^xl\/worksheets\/_rels\/.+\.rels$/.test(name)) files[name] = strToU8(strFromU8(data).replace(/<Relationship [^>]*Type="[^"]*\/(comments|vmlDrawing)"[^>]*\/>/g, ''));
    else if (/^xl\/worksheets\/[^/]+\.xml$/.test(name)) files[name] = strToU8(strFromU8(data).replace(/<legacyDrawing [^>]*\/>/g, ''));
    else if (/^xl\/(comments|drawings\/vmlDrawing)/.test(name)) delete files[name];
  }
  return Buffer.from(zipSync(files));
}

/** «10%», «0,1», 0.1 and «10» all mean ten percent; returns the percent, or null when blank, NaN when unreadable. */
export function percentOf(s: string): number | null {
  if (!s) return null;
  const n = Number(s.replace('%', '').replace(',', '.').trim());
  if (!Number.isFinite(n) || n < 0) return NaN;
  return s.includes('%') ? n : n <= 1 ? Math.round(n * 100_000) / 1000 : n;
}
export const moneyOf = (s: string) => (s ? amountOf(s) : null);
export const dayOf = (s: string) => (s ? dateOf(s) : null);
/** «XD – Xây lắp» → XD; a value typed as the bare code is accepted too. */
export const codeOf = (s: string) => s.split(/\s+[–-]\s+/)[0]!.trim();
