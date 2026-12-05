import { DHP_SOURCES, seedSources } from '../src/catalog/sources.controller';
import { readFileSync } from 'node:fs';
import { seedTemplates } from '../src/schedule/template';
import { seedChecklistTemplates } from '../src/control/plans.controller';
import { seedDeptPlans } from '../src/ops/seed-dept-plans';
import { seedKpis } from '../src/ops/seed-kpis';
import { searchText } from '@home/server-kit';
import * as bcrypt from 'bcryptjs';
import { pathToFileURL } from 'node:url';
import { newPrisma } from '../src/db';
import type { PrismaClient } from '../src/generated/prisma/client';
import { COST_GROUPS } from '../src/catalog/codes';
import { seedVouchers } from '../src/contracts/vouchers';
import { DEPARTMENTS, OUTSIDE_BLOCK, POSITIONS, SEED_APPROVAL_ROLES, SEED_PERMISSIONS } from '../src/positions/catalog';
import { menuRightsOf } from '../src/positions/qlda-roles';

/** First install only: once seats exist they are the Khối's to edit, and a deleted one must stay deleted. */
export async function seedPositions(prisma: PrismaClient): Promise<void> {
  if (await prisma.position.count()) return;
  await prisma.department.createMany({ data: DEPARTMENTS.map(([code, name], sortOrder) => ({ code, name, sortOrder, inBlock: !OUTSIDE_BLOCK.includes(code), search: searchText(code, name) })), skipDuplicates: true });
  await prisma.position.createMany({
    data: POSITIONS.map((p, sortOrder) => ({
      ...p, sortOrder, permissions: [...(SEED_PERMISSIONS[p.code] ?? []), ...menuRightsOf(p.code)], approvalRole: SEED_APPROVAL_ROLES[p.code] ?? 'APPROVE', search: searchText(p.code, p.title),
    })),
  });
}

/** Search text for rows the migration moved in; it cannot fold accents in SQL. */
export async function fillPositionSearch(prisma: PrismaClient): Promise<void> {
  for (const d of await prisma.department.findMany({ where: { search: '' } })) await prisma.department.update({ where: { code: d.code }, data: { search: searchText(d.code, d.name) } });
  for (const p of await prisma.position.findMany({ where: { search: '' } })) await prisma.position.update({ where: { code: p.code }, data: { search: searchText(p.code, p.title) } });
}

/** The eight cost groups of Phụ lục H MD06; edited names are kept. */
export async function seedCostGroups(prisma: PrismaClient): Promise<void> {
  await prisma.costGroup.createMany({ data: COST_GROUPS.map(([code, name], sortOrder) => ({ code, name, sortOrder })), skipDuplicates: true });
}

const M = 1_000_000;
const B = 1_000_000_000;
type Seed = [code: string, name: string, percentBase: string | null, tiers: [max: number | null, pct: number | null, either: boolean, steps: string[]][]];

/**
 * Quy chế tài chính Điều 4, the lines that go through the ERP. The document calls the amounts
 * proposals; these are the starting values HOME-ADM-04 edits once the matrix is signed.
 */
export const APPROVAL_RULES: Seed[] = [
  ['CONTRACT_IN_BUDGET', 'Hợp đồng thi công, tư vấn, mua sắm trong ngân sách dự án', null, [
    [50 * M, null, false, ['HOME-PMO-01']],
    [3 * B, null, false, ['HOME-PMO-01', 'HOME-BOD-01']],
    [30 * B, null, false, ['HOME-PMO-01', 'HOME-BOD-01', 'GROUP_CEO']],
    [null, null, false, ['HOME-PMO-01', 'HOME-BOD-01', 'GROUP_CEO', 'GROUP_BOARD']],
  ]],
  ['OVER_BUDGET', 'Hợp đồng, chi phí ngoài ngân sách hoặc vượt ngân sách hạng mục', 'ngân sách hạng mục', [
    [300 * M, 5, false, ['HOME-BOD-01']],
    [2 * B, 10, true, ['HOME-BOD-01', 'GROUP_CEO']],
    [null, null, false, ['HOME-BOD-01', 'GROUP_CEO', 'GROUP_BOARD']],
  ]],
  ['VARIATION', 'Phát sinh, điều chỉnh giá hợp đồng xây dựng', 'giá trị hợp đồng', [
    [500 * M, 5, false, ['HOME-PMO-01', 'HOME-BOD-01']],
    [null, 10, false, ['HOME-PMO-01', 'HOME-BOD-01', 'GROUP_CEO']],
    [null, null, false, ['HOME-PMO-01', 'HOME-BOD-01', 'GROUP_CEO', 'GROUP_BOARD']],
  ]],
  ['PAYMENT', 'Thanh toán theo hợp đồng đã ký, đã nghiệm thu, trong ngân sách', null, [
    [3 * B, null, false, ['CHECK:HOME-PMO-04', 'CHECK:HOME-FIN-01', 'HOME-BOD-01']],
    [null, null, false, ['CHECK:HOME-PMO-04', 'CHECK:HOME-FIN-01', 'GROUP_CEO']],
  ]],
  // SCR-T3-05/06 flow «Nháp → Gửi → Kiểm tra → Duyệt»: KTDA checks, GĐDA approves; bigger advances go up to the Khối's director.
  ['CONTRACT_ADVANCE', 'Tạm ứng theo hợp đồng', null, [
    [3 * B, null, false, ['CHECK:HOME-FIN-01', 'HOME-PMO-01']],
    [null, null, false, ['CHECK:HOME-FIN-01', 'HOME-PMO-01', 'HOME-BOD-01']],
  ]],
  ['CONTRACT_ACCEPTANCE', 'Biên bản nghiệm thu kỳ theo hợp đồng', null, [
    [null, null, false, ['CHECK:HOME-PMO-05', 'HOME-PMO-01']],
  ]],
  ['CONTRACT_INVOICE', 'Hóa đơn của nhà thầu theo hợp đồng', null, [
    [null, null, false, ['CHECK:HOME-FIN-02', 'HOME-FIN-01']],
  ]],
  // T3_TMDT: KTKH prepares; GĐDA, KTDA and Pháp chế check; the Khối's director approves.
  ['TMDT_VERSION', 'Tổng mức đầu tư (phiên bản)', null, [
    [null, null, false, ['CHECK:HOME-PMO-01', 'CHECK:HOME-FIN-01', 'CHECK:HOME-ADM-02', 'HOME-BOD-01']],
  ]],
  // T3_DUTOAN_GOI: QLCL, then Pháp chế check before the project director and the Khối's director.
  ['PACKAGE_ESTIMATE', 'Dự toán gói thầu', null, [
    [3 * B, null, false, ['CHECK:HOME-PMO-03', 'CHECK:HOME-ADM-02', 'CHECK:HOME-PMO-01', 'HOME-BOD-01']],
    [null, null, false, ['CHECK:HOME-PMO-03', 'CHECK:HOME-ADM-02', 'CHECK:HOME-PMO-01', 'HOME-BOD-01', 'GROUP_CEO']],
  ]],
  // T3_BO_GIA: Pháp chế checks the basis and validity, the project director approves.
  ['PRICE_BOOK', 'Bộ định mức, đơn giá, hệ số', null, [[null, null, false, ['CHECK:HOME-ADM-02', 'HOME-PMO-01']]]],
  // T3_QUY_TAC_GHEP and T3_DUTOAN_CT: QLCL checks quantities and rules, the project director approves.
  ['MAPPING_RULE_SET', 'Bộ quy tắc ghép khối lượng', null, [[null, null, false, ['CHECK:HOME-PMO-03', 'HOME-PMO-01']]]],
  ['DETAIL_ESTIMATE', 'Dự toán chi tiết', null, [[null, null, false, ['CHECK:HOME-PMO-03', 'HOME-PMO-01']]]],
  ['PROCUREMENT_PLAN', 'Kế hoạch lựa chọn nhà thầu', null, [
    [null, null, false, ['CHECK:HOME-PMO-01', 'CHECK:HOME-ADM-02', 'HOME-BOD-01']],
  ]],
  ['RFP_TEMPLATE', 'Mẫu hồ sơ yêu cầu', null, [
    [null, null, false, ['CHECK:HOME-ADM-02', 'HOME-PMO-01']],
  ]],
  ['RFP', 'Hồ sơ yêu cầu của gói thầu', null, [
    [null, null, false, ['CHECK:HOME-ADM-02', 'HOME-PMO-01']],
  ]],
  ['SELECTION_RESULT', 'Kết quả lựa chọn nhà thầu', null, [
    [3 * B, null, false, ['CHECK:HOME-PMO-01', 'CHECK:HOME-ADM-02', 'HOME-BOD-01']],
    [null, null, false, ['CHECK:HOME-PMO-01', 'CHECK:HOME-ADM-02', 'HOME-BOD-01', 'GROUP_CEO']],
  ]],
  // BR-333b: the server picks the line; any amount on CP1.10 «chi vượt phương án» needs the Khối's director.
  ['COMPENSATION_IN_PLAN', 'Chi trả bồi thường, hỗ trợ trong phương án đã duyệt', null, [
    [null, null, false, ['CHECK:HOME-FIN-01', 'HOME-PMO-01']],
  ]],
  ['COMPENSATION_OVER_PLAN', 'Chi trả bồi thường, hỗ trợ vượt phương án', null, [
    [null, null, false, ['CHECK:HOME-FIN-01', 'HOME-PMO-01', 'HOME-BOD-01']],
  ]],
  // As in HTQT, where 732 of the Khối's 742 spend requests passed the internal-control step before the approver.
  ['ADVANCE', 'Tạm ứng cho cá nhân, nhà thầu (ngoài tạm ứng hợp đồng)', null, [
    [20 * M, null, false, ['CHECK:HOME-FIN-02', 'CHECK:HOME-IC-01', 'MANAGER']],
    [300 * M, null, false, ['CHECK:HOME-FIN-02', 'CHECK:HOME-IC-01', 'HOME-BOD-01']],
    [null, null, false, ['CHECK:HOME-FIN-02', 'CHECK:HOME-IC-01', 'GROUP_CEO']],
  ]],
  ['ADMIN_EXPENSE', 'Chi phí hành chính, văn phòng, công tác phí, tiếp khách', null, [
    [10 * M, null, false, ['CHECK:HOME-FIN-02', 'CHECK:HOME-IC-01', 'MANAGER']],
    [30 * M, null, false, ['CHECK:HOME-FIN-02', 'CHECK:HOME-IC-01', 'HOME-ADM-01']],
    [100 * M, null, false, ['CHECK:HOME-FIN-02', 'CHECK:HOME-IC-01', 'HOME-BOD-01']],
    [null, null, false, ['CHECK:HOME-FIN-02', 'CHECK:HOME-IC-01', 'GROUP_CEO']],
  ]],
  ['MARKETING', 'Chi marketing, sự kiện bán hàng', null, [
    [30 * M, null, false, ['CHECK:HOME-FIN-02', 'CHECK:HOME-IC-01', 'HOME-SAL-01']],
    [500 * M, null, false, ['CHECK:HOME-FIN-02', 'HOME-SAL-01', 'CHECK:HOME-IC-01', 'HOME-BOD-01']],
    [null, null, false, ['CHECK:HOME-FIN-02', 'HOME-SAL-01', 'CHECK:HOME-IC-01', 'GROUP_CEO']],
  ]],
  // Spec 8.1: no amount, one approver.
  ['START_OVERRIDE', 'Phát lệnh khởi công khi chưa đủ điều kiện', null, [[null, null, false, ['HOME-BOD-01']]]],
  ['INSPECTION_OVERRIDE', 'Gửi yêu cầu nghiệm thu khi cổng nghiệm thu đang chặn', null, [[null, null, false, ['HOME-PMO-01']]]],
  ['BUDGET_CHANGE', 'Lập, điều chỉnh ngân sách dự án và ngân sách hoạt động', null, [[null, null, false, ['CHECK:HOME-FIN-01', 'HOME-BOD-01']]]],
  // FIN-03 / FIN-05: the monthly cash plan is controlled by the chief accountant, then approved, as the Khối's app does.
  ['CASH_PLAN', 'Kế hoạch thu, chi tháng', null, [[null, null, false, ['CHECK:HOME-FIN-01', 'HOME-BOD-01']]]],
  ['ANNUAL_PLAN', 'Kế hoạch tài chính năm của pháp nhân', null, [[null, null, false, ['CHECK:HOME-FIN-01', 'HOME-BOD-01']]]],
  ['PLAN_T1', 'Đổi ngày bắt đầu kế hoạch dự án', null, [[null, null, false, ['HOME-BOD-01']]]],
  // Spec NV-08: whoever gave the work approves moving its deadline; a line a milestone waits on needs PMO-01.
  ['TASK_EXTEND', 'Xin lùi hạn nhiệm vụ', null, [[null, null, false, ['MANAGER']]]],
  ['TASK_EXTEND_MILESTONE', 'Xin lùi hạn nhiệm vụ gắn mốc', null, [[null, null, false, ['HOME-PMO-01']]]],
  // DA-04: a project's own figures for a Khối library entry are approved by the library's owner.
  ['LIBRARY_OVERRIDE', 'Ghi đè thư viện cấp khối cho một dự án', null, [[null, null, false, ['HOME-PMO-01']]]],
  // QT-NS-03 step 3: ADM-01 calibrates, the Giám đốc Khối decides the final grades.
  ['KPI_RATING', 'Xếp loại KPI quý sau hiệu chuẩn', null, [[null, null, false, ['HOME-BOD-01']]]],
  ['ASSET', 'Mua sắm, thanh lý tài sản cố định, công cụ dụng cụ', null, [
    [20 * M, null, false, ['CHECK:HOME-FIN-02', 'HOME-ADM-01']],
    [500 * M, null, false, ['CHECK:HOME-FIN-02', 'HOME-BOD-01']],
    [null, null, false, ['CHECK:HOME-FIN-02', 'GROUP_CEO']],
  ]],
  // TT-07 / TT-08 / PL-07: the final accounts and the hand-over of infrastructure to the local authority.
  ['CONTRACT_SETTLEMENT', 'Quyết toán hợp đồng xây dựng', null, [
    [3 * B, null, false, ['CHECK:HOME-PMO-04', 'CHECK:HOME-FIN-01', 'HOME-BOD-01']],
    [null, null, false, ['CHECK:HOME-PMO-04', 'CHECK:HOME-FIN-01', 'GROUP_CEO']],
  ]],
  ['PROJECT_SETTLEMENT', 'Quyết toán vốn đầu tư dự án', null, [[null, null, false, ['CHECK:HOME-FIN-01', 'HOME-BOD-01', 'GROUP_CEO']]]],
  ['INFRA_HANDOVER', 'Bàn giao hạ tầng kỹ thuật cho địa phương', null, [[null, null, false, ['HOME-PMO-01', 'HOME-BOD-01']]]],
  // QT-TC-02 step 4: the bank order is signed in two layers, the chief accountant then the account holder.
  ['BANK_TRANSFER', 'Ký lệnh chuyển tiền ngân hàng (2 lớp)', null, [
    [3 * B, null, false, ['HOME-FIN-01', 'HOME-BOD-01']],
    [null, null, false, ['HOME-FIN-01', 'GROUP_CEO']],
  ]],
  // QT-TC-01 step 5: up to 10% of the line moved between lines is BOD-01's; more goes to the group.
  ['BUDGET_TRANSFER', 'Điều chuyển ngân sách giữa các dòng', 'dòng ngân sách chuyển đi', [
    [null, 10, false, ['CHECK:HOME-FIN-01', 'HOME-BOD-01']],
    [null, null, false, ['CHECK:HOME-FIN-01', 'HOME-BOD-01', 'GROUP_CEO']],
  ]],
  // TK-04: the amount is the cost impact either way, a saving included.
  ['DESIGN_CHANGE', 'Thay đổi thiết kế trong nội dung đã thẩm định', null, [
    [500 * M, null, false, ['HOME-PMO-01']],
    [null, null, false, ['HOME-PMO-01', 'HOME-BOD-01']],
  ]],
  // NQ-01 Điều 4–5: leave, trips and overtime are approved by the head before they happen.
  ['ATTENDANCE', 'Nghỉ phép, công tác, làm thêm giờ, quên chấm công', null, [[null, null, false, ['MANAGER']]]],
  // QT-NS-02 step 3: FIN-01 checks, BOD-01 approves.
  ['PAYROLL', 'Bảng lương tháng', null, [[null, null, false, ['CHECK:HOME-FIN-01', 'HOME-BOD-01']]]],
  // Phụ lục A §7.2 step 3: ADM-01 calibrates, the Giám đốc Khối decides.
  ['COMPETENCY', 'Kết quả đánh giá năng lực năm', null, [[null, null, false, ['HOME-BOD-01']]]],
  // QT-NS-01: the head asks, ADM-01 checks, BOD-01 approves; BOD-01 also signs off the offer and the probation outcome.
  ['HIRING', 'Đề nghị tuyển dụng', null, [[null, null, false, ['CHECK:HOME-ADM-01', 'HOME-BOD-01']]]],
  ['OFFER', 'Thư mời nhận việc', null, [[null, null, false, ['HOME-BOD-01']]]],
  ['PROBATION', 'Kết quả thử việc', null, [[null, null, false, ['HOME-BOD-01']]]],
  // QT-NS-04: the year's plan and budget, and a training contract from 10 million, both by BOD-01.
  ['TRAINING_PLAN', 'Kế hoạch đào tạo năm', null, [[null, null, false, ['HOME-BOD-01']]]],
  ['TRAINING_CONTRACT', 'Hợp đồng đào tạo từ 10 triệu', null, [[null, null, false, ['HOME-BOD-01']]]],
  // QT-NS-05: the decision and handover plan by BOD-01; the settlement checked by FIN-01, approved by BOD-01.
  ['LEAVING', 'Nghỉ việc và kế hoạch bàn giao', null, [[null, null, false, ['HOME-BOD-01']]]],
  ['SETTLEMENT', 'Quyết toán nghỉ việc', null, [[null, null, false, ['CHECK:HOME-FIN-01', 'HOME-BOD-01']]]],
  // QC-10 Điều 2: the writer's head checks, Pháp chế reviews legal and external letters, BOD-01 signs.
  ['LETTER_OUT', 'Văn bản đi', null, [[null, null, false, ['CHECK:MANAGER', 'HOME-BOD-01']]]],
  ['LETTER_OUT_LEGAL', 'Văn bản đi cần rà soát pháp lý', null, [[null, null, false, ['CHECK:MANAGER', 'CHECK:HOME-ADM-02', 'HOME-BOD-01']]]],
  // QT-HC-02 step 1: the requester's head approves the need; quotes and the order are approved in CTG-PROCURE.
  ['PURCHASE', 'Đề nghị mua sắm hành chính', null, [[null, null, false, ['MANAGER']]]],
  // The Khối's HCNS app: the head approves a department's stationery order; the HR head an asset request or an event;
  // a staff decision is checked by the HR head and signed by the Giám đốc Khối.
  ['OPS_STATIONERY', 'Đơn đặt văn phòng phẩm tháng', null, [[null, null, false, ['MANAGER']]]],
  ['OPS_ASSET_REQUEST', 'Đơn xin cấp tài sản', null, [[null, null, false, ['HOME-ADM-01']]]],
  ['OPS_EVENT', 'Phiếu tạo sự kiện', null, [[null, null, false, ['HOME-ADM-01']]]],
  ['OPS_DECISION', 'Quyết định nhân sự', null, [[null, null, false, ['CHECK:HOME-ADM-01', 'HOME-BOD-01']]]],
  // Phụ lục L 5.1: the head approves a seat's monthly plan.
  ['WORK_PLAN', 'Kế hoạch tháng cá nhân', null, [[null, null, false, ['MANAGER']]]],
  // QT-HC-03 step 4: ADM-01 checks the year-end count, BOD-01 approves it.
  ['ASSET_COUNT', 'Kiểm kê tài sản cuối năm', null, [[null, null, false, ['CHECK:HOME-ADM-01', 'HOME-BOD-01']]]],
  // QC-10 Điều 4: records past their term are destroyed by a council, on BOD-01's approval.
  ['RECORD_DESTROY', 'Huỷ hồ sơ hết hạn lưu trữ', null, [[null, null, false, ['CHECK:HOME-ADM-01', 'HOME-BOD-01']]]],
  ['DESIGN_CHANGE_BEYOND', 'Thay đổi thiết kế vượt nội dung đã thẩm định', null, [[null, null, false, ['HOME-BOD-01']]]],
  // Quy chế tài chính Điều 4 and 12: the price frame and policies of a project go up to the group board after FIN-01 and ADM-02.
  ['SALE_PRICE', 'Khung giá bán, chính sách bán hàng của dự án', null, [[null, null, false, ['CHECK:HOME-FIN-01', 'CHECK:HOME-ADM-02', 'HOME-BOD-01', 'GROUP_BOARD']]]],
  ['SALE_DISCOUNT', 'Chiết khấu bổ sung ngoài chính sách cho một giao dịch', 'giá bán', [
    [null, 3, false, ['CHECK:HOME-SAL-01', 'HOME-BOD-01']],
    [null, 7, false, ['CHECK:HOME-SAL-01', 'HOME-BOD-01', 'GROUP_CEO']],
    [null, null, false, ['CHECK:HOME-SAL-01', 'HOME-BOD-01', 'GROUP_CEO', 'GROUP_BOARD']],
  ]],
  // Điều 14: SAL-01 drafts, FIN-02 reconciles, FIN-01 checks, the Giám đốc Khối approves.
  ['SALE_COMMISSION', 'Bảng hoa hồng tháng', null, [[null, null, false, ['CHECK:HOME-FIN-02', 'CHECK:HOME-FIN-01', 'HOME-BOD-01']]]],
  ['SALE_LIQUIDATION', 'Thanh lý hợp đồng mua bán, hoàn tiền theo hợp đồng', null, [[null, null, false, ['CHECK:HOME-ADM-02', 'CHECK:HOME-FIN-01', 'HOME-BOD-01']]]],
  ['SALE_LIQUIDATION_OFF', 'Thanh lý hợp đồng mua bán trái điều khoản', null, [[null, null, false, ['CHECK:HOME-ADM-02', 'CHECK:HOME-FIN-01', 'HOME-BOD-01', 'GROUP_CEO']]]],
  ['SALE_WAIVER', 'Miễn giảm phạt chậm thanh toán', null, [
    [20 * M, null, false, ['CHECK:HOME-ADM-02', 'CHECK:HOME-FIN-01', 'HOME-BOD-01']],
    [null, null, false, ['CHECK:HOME-ADM-02', 'CHECK:HOME-FIN-01', 'HOME-BOD-01', 'GROUP_CEO']],
  ]],
  ['SALE_TRANSFER', 'Chuyển nhượng hợp đồng mua bán', null, [[null, null, false, ['CHECK:HOME-ADM-02', 'HOME-BOD-01']]]],
  // dac-ta KD §12.2: the head of sales decides in the department; a head's own document goes up to the Giám đốc Khối.
  ['SALE_NOTICE', 'Thông báo mở bán, cho thuê căn hộ', null, [[null, null, false, ['HOME-SAL-01']]]],
  ['SALE_COLLECT_PLAN', 'Kế hoạch thu tháng', null, [[null, null, false, ['HOME-SAL-01']]]],
  ['SALE_CUSTOMER_NOTICE', 'Thông báo khách hàng', null, [[null, null, false, ['HOME-SAL-01']]]],
  ['SALE_CONTRACT_SIGN', 'Duyệt và chuyển hợp đồng mua bán sang Đã ký', null, [[null, null, false, ['HOME-SAL-01']]]],
  // FR-KD-34: the maker picks the appendix's approval level.
  ['SALE_APPENDIX', 'Phụ lục hợp đồng mua bán (Trưởng phòng Kinh doanh duyệt)', null, [[null, null, false, ['HOME-SAL-01']]]],
  ['SALE_HANDOVER_NOTICE', 'Thông báo bàn giao căn hộ, bàn giao Giấy chứng nhận', null, [[null, null, false, ['HOME-SAL-01']]]],
  ['SALE_REFUND', 'Đề xuất hoàn tiền – đối trừ công nợ', null, [[null, null, false, ['HOME-SAL-01']]]],
  ['SALE_TERMINATION', 'Hủy giao dịch – đổi căn – đổi khách – thanh lý hợp đồng (dự án Khối)', null, [[null, null, false, ['HOME-SAL-01']]]],
  ['SALE_APPENDIX_BOD', 'Phụ lục hợp đồng mua bán (Giám đốc Khối duyệt)', null, [[null, null, false, ['HOME-BOD-01']]]],
  ['SALE_APPENDIX_BOARD', 'Phụ lục hợp đồng mua bán (Chủ tịch HĐQT duyệt)', null, [[null, null, false, ['HOME-BOD-01', 'GROUP_BOARD']]]],
  // Ban Dự án Kinh doanh 2027, ma trận thẩm quyền: the group CEO is the last word; the Giám đốc Khối is not a step.
  // Kế toán Ban checks cost, the Giám đốc Ban submits (Điều 25.2: no board step).
  ['SALE_PRICE_BAN', 'Bảng giá, giá sàn của dự án do Ban Dự án Kinh doanh phụ trách', null, [[null, null, false, ['CHECK:HOME-BKD-04', 'GROUP_CEO']]]],
  ['SALE_DISCOUNT_BAN', 'Chiết khấu trong khung của Giám đốc Ban', 'giá bán', [[null, null, false, ['HOME-BKD-01']]]],
  ['SALE_DISCOUNT_BAN_OVER', 'Chiết khấu vượt khung hoặc dưới giá sàn (Ban Dự án Kinh doanh)', 'giá bán', [[null, null, false, ['CHECK:HOME-BKD-01', 'GROUP_CEO']]]],
  ['SALE_HOLD_EXTEND_BAN', 'Gia hạn giữ chỗ (Ban Dự án Kinh doanh)', null, [[null, null, false, ['HOME-BKD-01']]]],
  ['SALE_SIGN_EXTEND_BAN', 'Gia hạn ký hợp đồng mua bán cho khách vay ngân hàng (Ban Dự án Kinh doanh)', null, [[null, null, false, ['HOME-BKD-01']]]],
  // Pháp chế and Kế toán Ban give their opinion on the sheet before the Giám đốc Ban submits.
  ['SALE_CANCEL_BAN', 'Hủy cọc, hoàn cọc, miễn giảm phạt (Ban Dự án Kinh doanh)', null, [[null, null, false, ['GROUP_CEO']]]],
  ['SALE_WAIVER_BAN', 'Miễn giảm phạt chậm thanh toán (Ban Dự án Kinh doanh)', null, [[null, null, false, ['CHECK:HOME-ADM-02', 'CHECK:HOME-BKD-04', 'GROUP_CEO']]]],
  ['SALE_LIQUIDATION_BAN', 'Thanh lý hợp đồng mua bán, hoàn tiền, miễn giảm phạt (Ban Dự án Kinh doanh)', null, [[null, null, false, ['GROUP_CEO']]]],
  // Leasing and maintenance: the lease manager proposes, Kế toán Ban checks, the Giám đốc Ban decides within the matrix.
  ['SALE_LEASE_PRICE_BAN', 'Bảng giá thuê theo quý (Ban Dự án Kinh doanh)', null, [[null, null, false, ['CHECK:HOME-BKD-04', 'HOME-BKD-01']]]],
  // Kế toán Ban has confirmed the deposit and first period on the lease before it is sent.
  ['SALE_LEASE_BAN', 'Hợp đồng thuê theo mẫu, phụ lục gia hạn (Ban Dự án Kinh doanh)', null, [[null, null, false, ['HOME-BKD-01']]]],
  ['SALE_LEASE_BAN_OFF', 'Hợp đồng thuê khác mẫu (Ban Dự án Kinh doanh)', null, [[null, null, false, ['CHECK:HOME-ADM-02', 'GROUP_CEO']]]],
  ['SALE_LEASE_END_BAN', 'Thanh lý hợp đồng thuê, hoàn tiền cọc thuê (Ban Dự án Kinh doanh)', null, [[null, null, false, ['CHECK:HOME-BKD-04', 'HOME-BKD-01']]]],
  ['SALE_REPAIR_BAN', 'Chi phí bảo trì, sửa chữa sản phẩm (Ban Dự án Kinh doanh)', null, [
    [20 * M, null, false, ['CHECK:HOME-BKD-04', 'HOME-BKD-01']],
    [null, null, false, ['CHECK:HOME-BKD-01', 'CHECK:HOME-BKD-04', 'CHECK:HOME-FIN-01', 'GROUP_CEO']],
  ]],
  // QT-03, QT-05, QT-11, QT-12 of the Ban (ma trận thẩm quyền): the Giám đốc Ban decides within the matrix, the CEO above it.
  ['SALE_LEAD_SOURCE_BAN', 'Sửa nguồn khách hàng tiềm năng (Ban Dự án Kinh doanh)', null, [[null, null, false, ['HOME-BKD-01']]]],
  ['SALE_MKT_PLAN_BAN', 'Kế hoạch marketing tháng (Ban Dự án Kinh doanh)', null, [[null, null, false, ['HOME-BKD-01']]]],
  ['SALE_AGENT_BAN', 'Đại lý và mức phí trong khung (Ban Dự án Kinh doanh)', null, [[null, null, false, ['HOME-BKD-01']]]],
  ['SALE_AGENT_BAN_OVER', 'Mức phí đại lý ngoài khung (Ban Dự án Kinh doanh)', null, [[null, null, false, ['CHECK:HOME-BKD-01', 'GROUP_CEO']]]],
  ['SALE_AGENT_END_BAN', 'Chấm dứt hợp đồng đại lý (Ban Dự án Kinh doanh)', null, [[null, null, false, ['HOME-BKD-01']]]],
  // The Giám đốc Ban proposes with Pháp chế's opinion; the CEO decides (sale contracts past 30 days, rent past the lease's debt days).
  ['SALE_DEBT_BAN', 'Biện pháp xử lý nợ quá hạn trên 30 ngày (Ban Dự án Kinh doanh)', null, [[null, null, false, ['CHECK:HOME-ADM-02', 'GROUP_CEO']]]],
  ['SALE_REFUND_BAN', 'Hoàn tiền khách chuyển thừa, chuyển nhầm (Ban Dự án Kinh doanh)', null, [[null, null, false, ['HOME-BKD-01']]]],
  // Chương IV Điều 20.5: Kế toán Ban prepares, the Giám đốc Ban approves the staff part, the CEO the Giám đốc Ban's own part.
  ['SALE_COMMISSION_BAN', 'Bảng hoa hồng, thưởng tháng (Ban Dự án Kinh doanh)', null, [[null, null, false, ['HOME-BKD-01']]]],
  ['SALE_COMMISSION_HEAD_BAN', 'Hoa hồng, thưởng của Giám đốc Ban', null, [[null, null, false, ['GROUP_CEO']]]],
  // QT-13 of the Ban: its own budget goes to the CEO; spending within it up to 20 million is the Giám đốc Ban's, above or outside it the CEO's.
  ['BUDGET_BAN', 'Ngân sách năm, quý của Ban Dự án Kinh doanh', null, [[null, null, false, ['CHECK:HOME-BKD-04', 'GROUP_CEO']]]],
  ['BUDGET_TRANSFER_BAN', 'Điều chuyển giữa các khoản mục ngân sách của Ban', 'khoản mục nhận', [
    [null, 10, false, ['HOME-BKD-01']],
    [null, null, false, ['CHECK:HOME-BKD-01', 'GROUP_CEO']],
  ]],
  ['SPEND_BAN', 'Chi phí trong ngân sách của Ban Dự án Kinh doanh', null, [
    [20 * M, null, false, ['CHECK:HOME-BKD-04', 'HOME-BKD-01']],
    [null, null, false, ['CHECK:HOME-BKD-01', 'CHECK:HOME-BKD-04', 'CHECK:HOME-FIN-01', 'GROUP_CEO']],
  ]],
  ['SPEND_BAN_OVER', 'Chi phí ngoài ngân sách của Ban Dự án Kinh doanh', null, [[null, null, false, ['CHECK:HOME-BKD-01', 'CHECK:HOME-BKD-04', 'CHECK:HOME-FIN-01', 'GROUP_CEO']]]],
  // QT-18 steps 2 and 5: the year plan is the CEO's, the month's KPI results the Giám đốc Ban's.
  ['SALE_PLAN_BAN', 'Kế hoạch năm của Ban Dự án Kinh doanh', null, [[null, null, false, ['GROUP_CEO']]]],
  ['SALE_KPI_BAN', 'Kết quả KPI tháng của Ban Dự án Kinh doanh', null, [[null, null, false, ['HOME-BKD-01']]]],
  // QT-20 (a) and its control point, QT-02 (a).
  ['SALE_UNLOCK_BAN', 'Sửa số liệu kỳ đã chốt (Ban Dự án Kinh doanh)', null, [[null, null, false, ['HOME-BKD-01']]]],
  ['SALE_EXPORT_BAN', 'Xuất dữ liệu khách hàng khỏi hệ thống (Ban Dự án Kinh doanh)', null, [[null, null, false, ['CHECK:HOME-BKD-04', 'HOME-BKD-01']]]],
  ['SALE_BULK_BAN', 'Giá riêng khi một khách mua nhiều sản phẩm (Ban Dự án Kinh doanh)', null, [[null, null, false, ['CHECK:HOME-BKD-04', 'GROUP_CEO']]]],
  // Phụ lục H LG-01: ADM-01 runs Pháp chế and issues the templates ADM-02 drafts.
  ['LEGAL_TEMPLATE', 'Ban hành mẫu hợp đồng, điều khoản chuẩn', null, [[null, null, false, ['HOME-ADM-01']]]],
  // QC-05 Điều 3 / QT-PC-01: legal (ADM-02 concludes, ADM-01 approves) and financial (FIN-01) review; material contracts end with BOD-01.
  ['LEGAL_OPINION', 'Ý kiến pháp lý trước ký hợp đồng', null, [
    [5 * B, null, false, ['CHECK:HOME-FIN-01', 'HOME-ADM-01']],
    [null, null, false, ['CHECK:HOME-FIN-01', 'HOME-ADM-01', 'HOME-BOD-01']],
  ]],
  ['LEGAL_OPINION_MATERIAL', 'Ý kiến pháp lý – hợp đồng trọng yếu', null, [[null, null, false, ['CHECK:HOME-FIN-01', 'HOME-ADM-01', 'HOME-BOD-01']]]],
  ['LEGAL_OPINION_DOC', 'Ý kiến pháp lý văn bản đối ngoại', null, [[null, null, false, ['HOME-ADM-01']]]],
  // Spec v3 §3.3: the specialist drafts the advice letter, the head of Pháp chế approves it before it reaches the requester.
  ['LEGAL_ADVICE_LETTER', 'Thư tư vấn pháp lý', null, [[null, null, false, ['HOME-ADM-01']]]],
  // Spec v3 §1.5: Pháp chế compiles the newsletter, the head approves it before every account is told.
  ['LEGAL_BULLETIN', 'Phát hành bản tin pháp luật', null, [[null, null, false, ['HOME-ADM-01']]]],
  // Đặc tả 04 §VI: the executive report reaches the leadership once the head of Pháp chế approves it.
  ['LEGAL_REPORT', 'Báo cáo điều hành pháp chế', null, [[null, null, false, ['HOME-ADM-01']]]],
  // Spec v3 §5.3: the head of Pháp chế confirms a change before it reaches the official entity record.
  ['LEGAL_ENTITY_CHANGE', 'Cập nhật thông tin pháp nhân', null, [[null, null, false, ['HOME-ADM-01']]]],
  // QT-PC-02 step 2: BOD-01 decides the plan, the group CEO for a material case; step 4 closes with BOD-01 after FIN-01.
  ['DISPUTE_PLAN', 'Phương án xử lý tranh chấp', null, [
    [1 * B, null, false, ['HOME-BOD-01']],
    [null, null, false, ['HOME-BOD-01', 'GROUP_CEO']],
  ]],
  ['DISPUTE_PLAN_MATERIAL', 'Phương án xử lý tranh chấp trọng yếu', null, [[null, null, false, ['HOME-BOD-01', 'GROUP_CEO']]]],
  ['DISPUTE_CLOSE', 'Kết thúc vụ việc: thỏa thuận, thi hành bản án', null, [[null, null, false, ['CHECK:HOME-FIN-01', 'HOME-BOD-01']]]],
  // Phụ lục H IC-04: a change to a seat's rights waits for the Khối director.
  ['ACCESS_CHANGE', 'Thay đổi phân quyền vị trí', null, [[null, null, false, ['HOME-BOD-01']]]],
  // SCR-CM-23, SCR-CM-18, SCR-CM-17: the Khối's own flows CM_MD13, CM_LUONG and CM_LO_NHAP (Pháp chế checks, then the owner decides).
  ['FORM_TEMPLATE', 'Đề nghị thêm mẫu pháp lý vào Kho mẫu biểu', null, [[null, null, false, ['CHECK:HOME-ADM-02', 'HOME-PMO-01']]]],
  ['RECORD_FLOW', 'Thay đổi luồng duyệt theo loại hồ sơ', null, [[null, null, false, ['CHECK:HOME-ADM-02', 'HOME-BOD-01']]]],
  ['IMPORT_BATCH', 'Lô nhập dữ liệu từ Excel', null, [[null, null, false, ['HOME-PMO-01']]]],
  // SCR-T5-15 flow T5_HD_BAO_DAM: Kế toán dự án checks, the project director approves a bond's next version.
  ['BOND_VERSION', 'Gia hạn, điều chỉnh bảo lãnh hợp đồng', null, [[null, null, false, ['CHECK:HOME-FIN-02', 'HOME-PMO-01']]]],
  // SCR-AI-02 flow AI_BO_CHUAN: QLCL prepares the benchmark version, the project director approves it (BR-920).
  ['AI_BENCHMARK', 'Phiên bản bộ câu hỏi chuẩn Trợ lý AI', null, [[null, null, false, ['HOME-PMO-01']]]],
];

/** Adds missing lines only: once ADM-04 has edited a line, the edit stays. */
export async function seedApprovalRules(prisma: PrismaClient): Promise<void> {
  for (const [code, name, percentBase, tiers] of APPROVAL_RULES) {
    if (await prisma.approvalRule.findUnique({ where: { code } })) continue;
    await prisma.approvalRule.create({
      data: { code, name, percentBase, tiers: { create: tiers.map(([maxAmount, maxPercent, eitherLimit, steps], sortOrder) => ({ sortOrder, maxAmount, maxPercent, eitherLimit, steps })) } },
    });
  }
}

/** QC-02 Điều 2: the standing meetings of the Khối; the site briefing is NK-07, kept per project. First install only. */
const MEETING_SERIES = [
  { kind: 'EXECUTIVE', title: 'Họp điều hành tuần', cadence: 'WEEKLY', weekday: 1, startsAt: '08:30', durationMin: 45, chairSeat: 'HOME-BOD-01', attendees: 'Ban Giám đốc, trưởng các phòng', agenda: 'Số liệu trên bảng điều khiển\nQuyết định cần đưa ra\nGiao dịch đã làm theo ủy quyền' },
  { kind: 'PROJECT', title: 'Họp dự án tháng', cadence: 'MONTHLY', weekday: 2, startsAt: '14:00', durationMin: 90, chairSeat: 'HOME-BOD-01', attendees: 'Ban Giám đốc, phòng Quản lý dự án, Kế toán – Tài chính', agenda: 'Tiến độ và chi phí so với kế hoạch\nĐiều chỉnh kế hoạch\nPhát sinh trong thẩm quyền' },
  { kind: 'BSC', title: 'Họp BSC quý', cadence: 'QUARTERLY', weekday: 3, startsAt: '14:00', durationMin: 90, chairSeat: 'HOME-BOD-01', attendees: 'Ban Giám đốc, trưởng các phòng', agenda: 'Kết quả BSC quý\nXếp loại\nKế hoạch quý sau' },
  { kind: 'OTHER', title: 'Họp rủi ro – tuân thủ', cadence: 'QUARTERLY', weekday: 4, startsAt: '14:00', durationMin: 60, chairSeat: 'HOME-IC-01', attendees: 'Kiểm soát nội bộ, Pháp chế, trưởng các phòng', agenda: 'Rủi ro mới và rủi ro tăng mức\nKế hoạch khắc phục' },
  // Ban QT-19: the first Monday always falls before the 7th; the quarter's review is the CEO's.
  { kind: 'OTHER', title: 'Họp tháng Ban Dự án Kinh doanh', cadence: 'MONTHLY', weekday: 1, startsAt: '08:30', durationMin: 120, chairSeat: 'HOME-BKD-01', attendees: 'Cả Ban Dự án Kinh doanh', agenda: 'Kết quả KPI, hoa hồng, đối soát, tốc độ bán theo nhóm, đề xuất điều chỉnh giá, kế hoạch tháng sau' },
  { kind: 'OTHER', title: 'Họp quý Ban Dự án Kinh doanh (Tổng giám đốc chủ trì)', cadence: 'QUARTERLY', weekday: 2, startsAt: '08:30', durationMin: 180, chairSeat: 'HOME-BOD-01', attendees: 'Tổng giám đốc, Giám đốc Ban, Kế toán Ban', agenda: 'Đánh giá tồn kho, phân nhóm lại sản phẩm, hiệu quả chính sách, đề xuất điều chỉnh' },
] as const;

export async function seedMeetingSeries(prisma: PrismaClient): Promise<void> {
  if (await prisma.meetingSeries.count()) return;
  await prisma.meetingSeries.createMany({ data: MEETING_SERIES.map((m, sortOrder) => ({ ...m, sortOrder })) });
}

/** Phụ lục B §3, in triệu: P1 by grade and step. First install only; the Khối edits it on screen. */
const SALARY_SCALE: Record<string, number[]> = { N1: [24, 26, 28, 30, 33], N2: [18, 19.5, 21.5, 23.5, 25.5], N3: [12.5, 13.5, 14.5, 15.5, 17], N4: [9.5, 10.5, 11.5, 12.5, 13.5], N5: [7, 7.5, 8, 8.5, 9] };

export async function seedSalaryScale(prisma: PrismaClient): Promise<void> {
  if (await prisma.salaryScale.count()) return;
  await prisma.salaryScale.createMany({ data: Object.entries(SALARY_SCALE).flatMap(([grade, steps]) => steps.map((m, i) => ({ grade, step: i + 1, amount: Math.round(m * 1_000_000) }))) });
}

interface CompetencyFile {
  competencies: { code: string; name: string; group: 'CORE' | 'LEAD'; definition: string; levels: Record<string, string> }[];
  positions: Record<string, { required: Record<string, number>; specialist: { name: string; level: number; evidence: string }[]; jd: Record<string, string> }>;
}

/** Phụ lục A and Đề án §6 (scripts/competency/extract.py). First install only; the Khối edits them on screen afterwards. */
export async function seedCompetencies(prisma: PrismaClient): Promise<void> {
  if (await prisma.competency.count()) return;
  const file = JSON.parse(readFileSync(new URL('./competency/competency.json', import.meta.url), 'utf8')) as CompetencyFile;
  const seats = new Set((await prisma.position.findMany({ select: { code: true } })).map((p) => p.code));
  await prisma.competency.createMany({ data: file.competencies.map((c, sortOrder) => ({ ...c, sortOrder })) });
  const shared = new Map((await prisma.competency.findMany({ select: { id: true, code: true } })).map((c) => [c.code, c.id]));
  for (const [seat, p] of Object.entries(file.positions)) {
    if (!seats.has(seat)) continue;
    const pro = p.specialist.map((s, i) => ({ code: `${seat}.${i + 1}`, name: s.name, group: 'PRO' as const, positionCode: seat, evidence: s.evidence, sortOrder: 100 + i }));
    await prisma.competency.createMany({ data: pro });
    const own = await prisma.competency.findMany({ where: { positionCode: seat }, select: { id: true, code: true } });
    await prisma.competencyRequirement.createMany({
      data: [
        ...Object.entries(p.required).map(([code, level]) => ({ positionCode: seat, competencyId: shared.get(code)!, level })),
        ...own.map((c) => ({ positionCode: seat, competencyId: c.id, level: p.specialist[Number(c.code.split('.').pop()) - 1]!.level })),
      ],
    });
    await prisma.position.update({ where: { code: seat }, data: { jd: p.jd } });
  }
}

/** The assistant's parameters (the customer's TS-AI-*); added when missing, the Khối's edits stay. */
export async function seedAiParameters(prisma: PrismaClient): Promise<void> {
  const rows: [code: string, name: string, valueType: string, value: string, unit: string, basis: string][] = [
    ['TS-AI-TRAN-CHI-PHI-THANG', 'Trần chi phí Trợ lý AI mỗi tháng', 'SO_TIEN', '5000000', 'đồng', 'BR-937'],
    ['TS-AI-LUOT-NGAY', 'Số lượt hỏi Trợ lý AI tối đa mỗi người mỗi ngày', 'SO_NGUYEN', '30', 'lượt', 'SCR-AI-01'],
    ['TS-AI-HAN-XEM-XET-NGAY', 'Hạn xem xét đề xuất AI', 'SO_NGUYEN', '3', 'ngày', 'SCR-CM-14'],
    ['TS-AI-SAP-HET-HAN-NGAY', 'Báo đề xuất AI sắp hết hạn xem xét trước', 'SO_NGUYEN', '1', 'ngày', 'SCR-CM-14'],
  ];
  await prisma.parameter.createMany({
    data: rows.map(([code, name, valueType, value, unit, brRefs]) => ({ code, name, module: 'AI', valueType, value, unit, brRefs, internal: true, search: searchText(code, name) })),
    skipDuplicates: true,
  });
}

async function main(): Promise<void> {
  const prisma = newPrisma();
  await seedPositions(prisma);
  await fillPositionSearch(prisma);
  await seedCostGroups(prisma);
  await seedVouchers(prisma);
  await seedApprovalRules(prisma);
  await seedAiParameters(prisma);
  await seedTemplates(prisma);
  await seedKpis(prisma);
  await seedDeptPlans(prisma, 2027);
  await seedMeetingSeries(prisma);
  await seedSalaryScale(prisma);
  await seedCompetencies(prisma);
  await seedChecklistTemplates(prisma);
  // BD-08: the spec's table of where the Đại Hưng Phát papers disagree, once the project is there.
  if (await prisma.project.findUnique({ where: { code: '08' } })) await seedSources(prisma, '08', DHP_SOURCES);
  const username = process.env.SEED_ADMIN_USERNAME;
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (username && password) {
    const exists = await prisma.user.findUnique({ where: { username } });
    if (!exists) {
      await prisma.user.create({
        data: { username, fullName: 'Quản trị hệ thống', search: searchText(username, 'Quản trị hệ thống'), systemAdmin: true, mustChangePassword: true, passwordHash: await bcrypt.hash(password, 10) },
      });
      console.log(`created admin ${username}`);
    }
  }
  console.log(`positions: ${await prisma.position.count()}`);
  await prisma.$disconnect();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
