/**
 * A lot's life as the Khối runs it (customer call 17/11/2026): from the decision approving the lot to the decision
 * approving its final account. Each step is closed by one kind of paper; payment repeats once per claim.
 */
export interface LifeStep { code: string; name: string; closedBy: string }
export interface LifeStage { no: number; name: string; repeats?: string; steps: LifeStep[] }

const s = (code: string, name: string, closedBy: string): LifeStep => ({ code, name, closedBy });

export const LOT_LIFE: LifeStage[] = [
  { no: 1, name: 'Lựa chọn nhà thầu', steps: [
    s('1.1', 'Quyết định phê duyệt gói thầu', 'Quyết định phê duyệt kế hoạch lựa chọn nhà thầu'),
    s('1.2', 'Lập hồ sơ mời thầu', 'Hồ sơ mời thầu và quyết định phê duyệt'),
    s('1.3', 'Tổ chức đấu thầu', 'Biên bản mở thầu, báo cáo đánh giá hồ sơ dự thầu'),
    s('1.4', 'Quyết định trúng thầu', 'Quyết định phê duyệt kết quả lựa chọn nhà thầu'),
  ] },
  { no: 2, name: 'Hợp đồng', steps: [
    s('2.1', 'Ký hợp đồng', 'Hợp đồng thi công xây dựng'),
    s('2.2', 'Bảo lãnh thực hiện hợp đồng', 'Thư bảo lãnh thực hiện hợp đồng'),
  ] },
  { no: 3, name: 'Tạm ứng hợp đồng', steps: [
    s('3.1', 'Bảo lãnh tạm ứng', 'Thư bảo lãnh tiền tạm ứng'),
    s('3.2', 'Thủ tục tạm ứng', 'Giấy đề nghị tạm ứng, ủy nhiệm chi'),
  ] },
  { no: 4, name: 'Thanh toán', repeats: 'lặp theo đợt', steps: [
    s('4.1', 'Thủ tục thanh toán', 'Biên bản nghiệm thu khối lượng hoàn thành của đợt'),
    s('4.2', 'Hồ sơ thanh toán', 'Bảng xác định giá trị khối lượng hoàn thành, đề nghị thanh toán, ủy nhiệm chi'),
  ] },
  { no: 5, name: 'Quyết toán hợp đồng', steps: [
    s('5.1', 'Hồ sơ quyết toán', 'Biên bản nghiệm thu hoàn thành, bảng quyết toán hợp đồng'),
  ] },
  { no: 6, name: 'Bảo hành', steps: [
    s('6.1', 'Xác định thời gian bảo hành', 'Biên bản xác định thời gian bảo hành'),
    s('6.2', 'Nghiệm thu sau bảo hành', 'Biên bản kiểm tra, yêu cầu bảo hành nếu có'),
    s('6.3', 'Biên bản nghiệm thu sau bảo hành', 'Biên bản nghiệm thu hoàn thành bảo hành'),
  ] },
  { no: 7, name: 'Phê duyệt quyết toán', steps: [
    s('7.1', 'Quyết định phê duyệt quyết toán', 'Quyết định phê duyệt quyết toán hợp đồng'),
  ] },
];

export const LIFE_STEPS = LOT_LIFE.flatMap((st) => st.steps);
export const isStep = (code: string) => LIFE_STEPS.some((x) => x.code === code);
