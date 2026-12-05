import type { KpiDirection, KpiLevel, Perspective, PrismaClient } from '../generated/prisma/client';

type P = Perspective;
/** [perspective, name, unit, direction, target, weight, metric, qualitative] */
type Row = [P, string, string, KpiDirection, number, number, string?, boolean?];

const F: P = 'FINANCE';
const C: P = 'CUSTOMER';
const I: P = 'PROCESS';
const L: P = 'LEARNING';

/** QC-06 Điều 1: the Khối BSC in four perspectives, from Phụ lục B 5.1 (Giám đốc Khối) and Đề án 6.1. */
const BLOCK: Row[] = [
  [F, 'IRR danh mục so với kế hoạch', '%', 'UP', 100, 20],
  [F, 'Sai lệch ngân sách', '%', 'DOWN', 5, 15],
  [F, 'Dòng tiền âm ngoài kế hoạch', 'lần', 'DOWN', 0, 10],
  [C, 'Doanh số, thu tiền so với kế hoạch', '%', 'UP', 100, 15],
  [I, 'Mốc pháp lý đúng hạn', '%', 'UP', 90, 10, 'legal.ontime'],
  [I, 'Việc kế hoạch xong đúng hạn', '%', 'UP', 90, 10, 'plan.ontime'],
  [I, 'Ngày xử lý một bước phê duyệt', 'ngày', 'DOWN', 3, 5, 'approval.days'],
  [I, 'Vi phạm tuân thủ', 'vụ', 'DOWN', 0, 5],
  [L, 'Giờ công AI tiết kiệm mỗi tháng', 'giờ', 'UP', 100, 5],
  [L, 'Quy trình được tự động hóa', 'quy trình', 'UP', 5, 5],
];

/** A department's KPIs are its head's «KPI đề xuất» in Đề án §6. */
const DEPARTMENT: Record<string, Row[]> = {
  PMO: [
    [I, 'Việc kế hoạch xong đúng hạn', '%', 'UP', 95, 35, 'plan.ontime'],
    [F, 'Phát sinh trên giá trị hợp đồng', '%', 'DOWN', 3, 25, 'variation.rate'],
    [I, 'Sự cố an toàn nghiêm trọng', 'vụ', 'DOWN', 0, 20],
    [I, 'Biên bản nghiệm thu ký trong 5 ngày', '%', 'UP', 100, 20, 'inspection.signed5'],
  ],
  FIN: [
    [I, 'Báo cáo đúng hạn', '%', 'UP', 100, 30],
    [F, 'Phạt thuế', 'lần', 'DOWN', 0, 25],
    [F, 'Độ chính xác dự báo dòng tiền 90 ngày', '%', 'UP', 90, 30],
    [I, 'Ngày từ đề nghị chi đến lúc chi', 'ngày', 'DOWN', 5, 15, 'spend.days'],
  ],
  ADM: [
    [I, 'Hợp đồng theo ngưỡng được rà soát trước khi ký', '%', 'UP', 100, 25],
    [I, 'Tranh chấp gây thiệt hại trọng yếu', 'vụ', 'DOWN', 0, 15],
    [L, 'Thời gian tuyển một vị trí', 'ngày', 'DOWN', 45, 15],
    [L, 'Nghỉ việc ngoài kế hoạch trong năm', '%', 'DOWN', 10, 15],
    [I, 'Vi phạm lao động', 'vụ', 'DOWN', 0, 10],
    [I, 'Kết luận họp điều hành được theo dõi', '%', 'UP', 100, 20],
  ],
  SAL: [
    [C, 'Doanh số và thu tiền so với kế hoạch', '%', 'UP', 100, 40],
    [F, 'Chi phí bán hàng trên ngân sách', '%', 'DOWN', 100, 20],
    [C, 'Tỷ lệ chuyển đổi', '%', 'UP', 10, 20],
    [C, 'Tỷ lệ hủy cọc', '%', 'DOWN', 5, 20],
  ],
  IC: [
    [I, 'Kiến nghị được khắc phục đúng hạn', '%', 'UP', 90, 40],
    [F, 'Giá trị sai lệch phát hiện', 'triệu đ', 'UP', 500, 30],
    [I, 'Rủi ro trọng yếu bỏ sót', 'rủi ro', 'DOWN', 0, 30],
  ],
};

/** Heads are measured mostly on their department (70 %); their own part is how they run it. */
const HEAD: Row[] = [
  [I, 'Việc kế hoạch của vị trí xong đúng hạn', '%', 'UP', 90, 30, 'plan.ontime'],
  [I, 'Ngày xử lý một bước phê duyệt', 'ngày', 'DOWN', 2, 30, 'approval.days'],
  [I, 'Báo cáo của phòng gửi đúng hạn', '%', 'UP', 100, 10],
  [I, 'Kết luận họp giao cho phòng xong đúng hạn', '%', 'UP', 100, 10],
  [L, 'Đánh giá, kèm cặp nhân sự trong phòng', '%', 'UP', 100, 20, undefined, true],
];

/** Đề án §6 «KPI đề xuất» per seat; targets the text leaves open are starting values the Khối sets. */
const POSITION: Record<string, Row[]> = {
  'HOME-PMO-01': HEAD,
  'HOME-FIN-01': HEAD,
  'HOME-ADM-01': HEAD,
  'HOME-SAL-01': HEAD,
  'HOME-IC-01': HEAD,
  'HOME-PMO-02': [
    [I, 'Mốc pháp lý đúng hạn', '%', 'UP', 90, 30, 'legal.ontime'],
    [I, 'Số lần hồ sơ bị trả lại', 'lần', 'DOWN', 2, 20],
    [F, 'Cơ hội đầu tư đủ điều kiện trình', 'cơ hội', 'UP', 1, 15],
    [F, 'Độ chính xác mô hình tài chính', '%', 'UP', 90, 15, undefined, true],
    [C, 'Thời gian cấp sổ cho khách hàng', 'ngày', 'DOWN', 30, 20],
  ],
  'HOME-PMO-03': [
    [I, 'Lỗi thiết kế phát sinh ở hiện trường', 'lỗi', 'DOWN', 2, 35],
    [F, 'Tiết kiệm từ tối ưu thiết kế', 'triệu đ', 'UP', 500, 25],
    [I, 'Thời gian xử lý yêu cầu kỹ thuật', 'ngày', 'DOWN', 3, 20],
    [I, 'Việc kế hoạch xong đúng hạn', '%', 'UP', 90, 20, 'plan.ontime'],
  ],
  'HOME-PMO-04': [
    [F, 'Chi phí thực tế trên ngân sách', '%', 'DOWN', 100, 25],
    [I, 'Ngày xử lý hồ sơ thanh toán', 'ngày', 'DOWN', 7, 30, 'payment.days'],
    [F, 'Tiết kiệm qua đấu thầu', '%', 'UP', 5, 20],
    [I, 'Báo cáo tuần gửi đúng hạn', '%', 'UP', 100, 25, 'report.ontime'],
  ],
  'HOME-PMO-05': [
    [I, 'Việc kế hoạch xong đúng hạn', '%', 'UP', 90, 30, 'plan.ontime'],
    [I, 'Lỗi chất lượng tái diễn', 'lỗi', 'DOWN', 0, 20],
    [I, 'Tai nạn lao động', 'vụ', 'DOWN', 0, 20],
    [I, 'Ngày thi công có nhật ký', '%', 'UP', 100, 30, 'sitelog.coverage'],
  ],
  'HOME-PMO-06': [
    [I, 'Ngày thi công có nhật ký', '%', 'UP', 100, 30, 'sitelog.coverage'],
    [I, 'Biên bản nghiệm thu ký trong 5 ngày', '%', 'UP', 100, 30, 'inspection.signed5'],
    [I, 'Tai nạn lao động', 'vụ', 'DOWN', 0, 20],
    [C, 'Lỗi bàn giao sản phẩm', 'lỗi', 'DOWN', 0, 20],
  ],
  'HOME-PMO-07': [
    [I, 'Hạ tầng xong đúng tiến độ', '%', 'UP', 90, 40, 'plan.ontime'],
    [I, 'Thỏa thuận đấu nối ký đúng hạn', '%', 'UP', 100, 30],
    [C, 'Lỗi hạ tầng trọng yếu sau bàn giao', 'lỗi', 'DOWN', 0, 30],
  ],
  'HOME-FIN-02': [
    [I, 'Thời gian khóa sổ tháng', 'ngày', 'DOWN', 5, 15],
    [I, 'Báo cáo thuế đúng hạn', '%', 'UP', 100, 15],
    [I, 'Ngày từ đề nghị chi đến lúc chi', 'ngày', 'DOWN', 5, 20, 'spend.days'],
    [F, 'Sai sót chi', 'lần', 'DOWN', 0, 20],
    [C, 'Thu đúng hạn từ khách hàng', '%', 'UP', 95, 15],
    [F, 'Đối soát ngân hàng khớp', '%', 'UP', 100, 15],
  ],
  'HOME-ADM-02': [
    [I, 'Hợp đồng theo ngưỡng được rà soát trước khi ký', '%', 'UP', 100, 35],
    [I, 'Thời gian rà soát một hợp đồng', 'ngày', 'DOWN', 3, 30],
    [I, 'Tranh chấp thành kiện tụng', 'vụ', 'DOWN', 0, 20],
    [F, 'Chi phí pháp lý thuê ngoài', 'triệu đ', 'DOWN', 100, 15],
  ],
  'HOME-ADM-03': [
    [I, 'Lương, BHXH đúng hạn', '%', 'UP', 100, 35],
    [I, 'Thời gian tìm một hồ sơ', 'phút', 'DOWN', 1, 20],
    [L, 'Văn bản được số hóa', '%', 'UP', 100, 25],
    [C, 'Đánh giá nội bộ về dịch vụ hành chính', 'điểm/5', 'UP', 4, 20, undefined, true],
  ],
  'HOME-ADM-04': [
    [I, 'Thời gian hệ thống hoạt động', '%', 'UP', 99, 30],
    [I, 'Dashboard cập nhật tự động hằng ngày', '%', 'UP', 100, 20],
    [L, 'Quy trình được tự động hóa', 'quy trình', 'UP', 5, 25],
    [L, 'Giờ công tiết kiệm mỗi tháng', 'giờ', 'UP', 100, 25],
  ],
  'HOME-SAL-02': [
    [C, 'Thời gian ra hợp đồng', 'ngày', 'DOWN', 3, 25],
    [C, 'Thu đúng hạn', '%', 'UP', 95, 25],
    [C, 'Điểm hài lòng khách hàng', 'điểm/5', 'UP', 4.5, 25],
    [C, 'Khiếu nại tồn quá 7 ngày', 'khiếu nại', 'DOWN', 0, 25],
  ],
  'HOME-SAL-03': [
    [F, 'Chi phí một khách hàng tiềm năng', 'triệu đ', 'DOWN', 0.5, 35],
    [C, 'Khách hàng đủ điều kiện mỗi tháng', 'khách', 'UP', 100, 35],
    [C, 'Chuyển đổi thành giao dịch', '%', 'UP', 5, 30],
  ],
};

function rows(year: number, level: KpiLevel, list: Row[], departmentCode: string | null, positionCode: string | null) {
  return list.map(([perspective, name, unit, direction, target, weight, metric, qualitative], sortOrder) => ({
    year, level, perspective, name, unit, direction, target, weight, metric: metric ?? null, qualitative: !!qualitative, departmentCode, positionCode, sortOrder,
  }));
}

/** The starting KPI set of a year, only while that year has none: after that the set is the Khối's. */
export async function seedKpis(prisma: Pick<PrismaClient, 'kpi'>, year = 2027): Promise<void> {
  if (await prisma.kpi.count({ where: { year } })) return;
  await prisma.kpi.createMany({
    data: [
      ...rows(year, 'BLOCK', BLOCK, null, null),
      ...Object.entries(DEPARTMENT).flatMap(([d, list]) => rows(year, 'DEPARTMENT', list, d, null)),
      ...Object.entries(POSITION).flatMap(([p, list]) => rows(year, 'POSITION', list, p.split('-')[1]!, p)),
    ],
  });
}
