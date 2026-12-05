import type { DocTypeKey } from '../intake/doc-types';
import { LIFE_STEPS } from '../intake/lifecycle';

/**
 * Spec 16.1: «thiếu tài liệu là việc phải làm; nộp tài liệu là hoàn thành việc». What closes each plan line:
 * - `steps`: the lot's life steps (closed by the papers filed for that lot),
 * - `docTypes`: project papers of these kinds filed in the records,
 * - `startOrder`: the lot's start order,
 * - `acceptance`: signed acceptance valued at contract price (site work: never done by hand),
 * - none of these: the output file attached to the line.
 * `recurring` lines run for the lot's whole window and close at its end.
 */
export interface Paper {
  label: string;
  steps?: string[];
  docTypes?: DocTypeKey[];
  startOrder?: boolean;
  acceptance?: boolean;
  recurring?: boolean;
}

export interface Line { code: string | null; name: string; track: string; lotCode: string | null; milestone: boolean; condition: string | null }

const step = (code: string) => LIFE_STEPS.find((s) => s.code === code)!.closedBy;
const steps = (...codes: string[]): Paper => ({ label: codes.map(step).join('; '), steps: codes });

/** Lines of a lot, matched on the customer's wording in «Công việc theo gói». First match wins. */
const LOT_RULES: [RegExp, Paper][] = [
  [/^Lập hồ sơ mời thầu, lựa chọn nhà thầu/i, steps('1.1', '1.2', '1.3', '1.4')],
  [/^Thương thảo, trình ký hợp đồng/i, steps('2.1', '2.2')],
  [/^Xác nhận khối lượng, kiểm tra hồ sơ thanh toán/i, { label: 'Biên bản nghiệm thu khối lượng và hồ sơ thanh toán từng đợt', recurring: true }],
  [/^Quyết toán hợp đồng/i, steps('5.1', '7.1')],
  [/^Bảo hành/i, steps('6.1', '6.2', '6.3')],
  [/^Kiểm tra điều kiện khởi công/i, { label: 'Lệnh khởi công', startOrder: true }],
  [/^(Đợt \d+: )?giám sát/i, { label: 'Biên bản nghiệm thu công việc đã ký', acceptance: true }],
  [/^Nhật ký hiện trường/i, { label: 'Nhật ký công trường hằng ngày, báo cáo tuần của gói', recurring: true }],
  [/^Kiểm tra an toàn/i, { label: 'Biên bản kiểm tra an toàn, vệ sinh môi trường', recurring: true }],
  [/^Cập nhật tiến độ gói/i, { label: 'Báo cáo tiến độ gói', recurring: true }],
  [/^Chấp thuận vật liệu/i, { label: 'Phiếu chấp thuận vật liệu, kết quả thí nghiệm', recurring: true }],
  [/^Kiểm soát phát sinh/i, { label: 'Phiếu thay đổi thiết kế đã duyệt', recurring: true }],
  [/^Thông báo khởi công/i, { label: 'Thông báo khởi công gửi cơ quan quản lý' }],
  [/^Rà soát, phát hành bản vẽ/i, { label: 'Bản vẽ thi công đã phát hành' }],
  [/^Lập đề cương giám sát/i, { label: 'Đề cương giám sát đã duyệt' }],
  [/^Duyệt tiến độ chi tiết/i, { label: 'Tiến độ chi tiết và biện pháp thi công đã duyệt' }],
  [/^Tập hợp hồ sơ chất lượng/i, { label: 'Hồ sơ chất lượng, bản vẽ hoàn công' }],
  [/^Theo dõi mua sắm/i, { label: 'Biên bản kiểm tra xuất xưởng thiết bị' }],
  [/PCCC/i, { label: 'Văn bản nghiệm thu phòng cháy chữa cháy của cơ quan' }],
  [/^Nghiệm thu móng, xác nhận mốc/i, { label: 'Biên bản nghiệm thu móng, văn bản xác nhận đủ điều kiện mở bán' }],
  [/nghiệm thu|bàn giao|hoàn công/i, { label: 'Biên bản nghiệm thu hoàn thành, bàn giao' }],
];

/** Lines of the whole project, by the customer's code («Sản phẩm đầu ra» of the task list). */
const BY_CODE: Record<string, Paper> = {
  'DA-01': { label: 'App có dữ liệu gốc: cây công việc, hợp đồng, bản vẽ, mẫu biểu' },
  'DA-02': { label: 'Kế hoạch thực hiện dự án được duyệt' },
  'DA-03': { label: 'Quy trình phối hợp, phân quyền phê duyệt, bộ mẫu biểu' },
  'DA-04': { label: 'Ma trận giao diện các gói, lịch chiếm dụng mặt bằng' },
  'DA-05': { label: 'Ngân sách theo gói, kế hoạch vốn theo quý' },
  'DA-06': { label: 'Quyết định phê duyệt kế hoạch lựa chọn nhà thầu', docTypes: ['SELECTION_PLAN'] },
  'DA-07': { label: 'Hợp đồng thí nghiệm, kiểm định, quan trắc' },
  'DA-08': { label: 'Hợp đồng thuê giám sát, an toàn viên' },
  'DA-09': { label: 'Quyết định giao nhiệm vụ giám sát' },
  'DA-10': { label: 'Quy định an toàn, vệ sinh môi trường công trường' },
  'DA-11': { label: 'Thỏa thuận đấu nối cấp nước, thoát nước, giao thông' },
  'DA-12': { label: 'Báo cáo tiến độ tổng thể, đường găng', recurring: true },
  'DA-13': { label: 'Biên bản họp điều phối hằng tuần', recurring: true },
  'DA-14': { label: 'Sổ theo dõi bảo lãnh, tạm ứng, bảo hiểm', recurring: true },
  'DA-15': { label: 'Báo cáo chi phí tháng', recurring: true },
  'DA-16': { label: 'Sổ rủi ro cập nhật', recurring: true },
  'DA-17': { label: 'Báo cáo tuần, tháng đã duyệt', recurring: true },
  'DA-18': { label: 'Biên bản rà soát tại mốc', recurring: true },
  'DA-19': { label: 'Quyết định giá bán nhà ở xã hội', docTypes: ['SALE_PRICE_DECISION'] },
  'DA-20': { label: 'Báo cáo giám sát tác giả', recurring: true },
  'DA-21': { label: 'Báo cáo quan trắc lún, nghiêng', recurring: true },
  'DA-22': { label: 'Báo cáo giám sát tháng', recurring: true },
  'DA-23': { label: 'Báo cáo sự cố, tai nạn (khi có)', recurring: true },
  'DA-24': { label: 'Biên bản bàn giao hạ tầng cho địa phương' },
  // The project's final account, then the settled sale price that rests on it (NĐ 100/2024 Điều 35).
  'DA-25': { label: 'Báo cáo quyết toán dự án; quyết toán giá bán nhà ở xã hội', docTypes: ['PROJECT_ACCOUNT', 'SALE_PRICE_SETTLED'] },
  'DA-26': { label: 'Biên bản bàn giao lưu trữ, báo cáo tổng kết' },
  'DA-27': { label: 'Báo cáo ngày 20 gửi Ban QLDA tỉnh và Sở Xây dựng', recurring: true },
  'DA-28': { label: 'Thư bảo lãnh thực hiện hợp đồng dự án còn hiệu lực', recurring: true },
  'DA-29': { label: 'Báo cáo giám sát môi trường', recurring: true },
  'DA-30': { label: 'Phụ lục hợp đồng dự án điều chỉnh tiến độ' },
};

export function paperOf(t: Line): Paper {
  // A lot's start milestone is reached by the start order itself.
  if (t.milestone && t.lotCode && /^Khởi công/i.test(t.name)) return { label: t.condition || 'Lệnh khởi công', startOrder: true };
  if (t.milestone) return { label: t.condition || 'Biên bản xác nhận đạt mốc' };
  if (t.code && BY_CODE[t.code]) return BY_CODE[t.code]!;
  if (t.lotCode) for (const [re, p] of LOT_RULES) if (re.test(t.name)) return p;
  // Concept steps (legal track) are named after the paper that closes them.
  return { label: t.name };
}

/** How far a line is from the papers it waits on: dates are when each one was filed, null while missing. */
export function closing(dates: (string | null)[]) {
  const got = dates.filter((d): d is string => !!d).sort();
  return {
    progress: dates.length ? Math.round((got.length / dates.length) * 100) : 0,
    startedOn: got[0] ?? null,
    finishedOn: got.length === dates.length && got.length ? got.at(-1)! : null,
  };
}
