/**
 * The customer's folder tree for one project's records (Cây thư mục hồ sơ dự án, phương án 3, 13/11/2026, with 07 added 14/11).
 * A folder with `adds` takes folders people add (a building, a lot, a consultancy contract, a land parcel),
 * each laid out by REPEAT. Files go only in folders with nothing below them (the customer's rule 4).
 */
export type Adds = 'work' | 'lot' | 'job' | 'parcel';
export interface TreeNode { code?: string; name: string; adds?: Adds; children?: TreeNode[] }

/** The fixed sub-folders of a lot or a contract, numbered 01, 02… so their order never changes. */
const numbered = (...names: string[]): TreeNode[] => names.map((name, i) => ({ code: String(i + 1).padStart(2, '0'), name }));
const leaves = (...items: [string, string][]): TreeNode[] => items.map(([code, name]) => ({ code, name }));

export const REPEAT: Record<Adds, { label: string; children: TreeNode[] }> = {
  work: { label: 'công trình', children: [{ name: 'Chi phí xây dựng', adds: 'lot' }, { name: 'Chi phí thiết bị', adds: 'lot' }] },
  lot: {
    label: 'gói thầu',
    children: numbered('Pháp lý nội bộ', 'Dự toán', 'Hồ sơ yêu cầu', 'Hồ sơ đề xuất', 'Hợp đồng và phụ lục', 'Quản lý chất lượng', 'Thanh quyết toán', 'Chi thanh toán', 'Bản vẽ hoàn công'),
  },
  job: { label: 'hợp đồng', children: numbered('Pháp lý nội bộ', 'Hồ sơ năng lực', 'Hợp đồng và phụ lục', 'Sản phẩm, nghiệm thu', 'Thanh quyết toán', 'Chi thanh toán') },
  parcel: { label: 'thửa', children: [] },
};

/** Households' papers and the money paid to them (rule 11), and bank statements (spec 18.7): open only to people given the right. */
export const PRIVATE_CODES = ['03.3', '03.4', '07.3'];
/** Not records the project must have: new papers waiting to be filed, and superseded ones. */
export const INBOX = '00';
export const RETIRED = '90';
/** Papers the reader could not place anywhere in the tree; a person restores what was wrongly put here. */
export const TRASH = '99';

export const DOSSIER_TREE: TreeNode[] = [
  { code: INBOX, name: 'Hộp nạp' },
  {
    code: '01', name: 'Pháp lý dự án',
    children: [
      {
        code: '01.1', name: 'Chuẩn bị đầu tư',
        children: leaves(
          ['01.1.01', 'Giới thiệu, khảo sát địa điểm'], ['01.1.02', 'Lựa chọn nhà đầu tư'], ['01.1.03', 'Hợp đồng dự án, phụ lục, bảo lãnh'],
          ['01.1.04', 'Quy hoạch'], ['01.1.05', 'Khảo sát địa hình'], ['01.1.06', 'Khảo sát địa chất'], ['01.1.07', 'Đánh giá tác động môi trường'],
          ['01.1.08', 'Thiết kế cơ sở - thẩm tra, thẩm định'], ['01.1.09', 'Phê duyệt dự án, tổng mức đầu tư'], ['01.1.10', 'Đất đai - thu hồi, giao đất, tiền sử dụng đất'],
        ),
      },
      {
        code: '01.2', name: 'Thực hiện đầu tư',
        children: leaves(
          ['01.2.01', 'Phòng cháy chữa cháy'], ['01.2.02', 'Thẩm tra, thẩm định thiết kế BVTC và dự toán'], ['01.2.03', 'Đấu nối hạ tầng'],
          ['01.2.04', 'Giấy phép xây dựng'], ['01.2.05', 'Điều kiện khởi công'], ['01.2.06', 'Hồ sơ bán nhà'], ['01.2.07', 'Quan trắc lún, kiểm định'],
          ['01.2.08', 'Kiểm tra của cơ quan nhà nước'],
        ),
      },
      {
        code: '01.3', name: 'Kết thúc đầu tư',
        children: leaves(['01.3.01', 'Hồ sơ hoàn thành công trình'], ['01.3.02', 'Bàn giao hạ tầng, bàn giao ban quản trị'], ['01.3.03', 'Quyết toán dự án, kiểm toán'], ['01.3.04', 'Giấy chứng nhận (sổ đỏ)']),
      },
    ],
  },
  {
    code: '02', name: 'Thiết kế và quy hoạch',
    children: leaves(['02.1', 'Quy hoạch 1-500'], ['02.2', 'Báo cáo khảo sát địa hình, địa chất'], ['02.3', 'Thiết kế cơ sở'], ['02.4', 'Thiết kế bản vẽ thi công'], ['02.5', 'Thiết kế nội thất, cảnh quan'], ['02.6', 'Thay đổi thiết kế']),
  },
  {
    code: '03', name: 'Bồi thường, hỗ trợ, tái định cư',
    children: [
      { code: '03.1', name: 'Văn bản hội đồng, thông báo, niêm yết' },
      { code: '03.2', name: 'Phương án được duyệt, bảng áp giá' },
      { code: '03.3', name: 'Hồ sơ từng thửa', adds: 'parcel' },
      { code: '03.4', name: 'Chứng từ chi' },
      { code: '03.5', name: 'Đất mua ngoài, thuê ruộng' },
      { code: '03.6', name: 'Bàn giao mặt bằng' },
      { code: '03.7', name: 'Bảng tổng hợp, đối chiếu' },
    ],
  },
  { code: '04', name: 'Xây dựng', adds: 'work' },
  {
    code: '05', name: 'Tư vấn, quản lý dự án, chi phí khác',
    children: [
      { code: '05.1', name: 'Chi phí tư vấn', adds: 'job' },
      { code: '05.2', name: 'Chi phí quản lý dự án', adds: 'job' },
      { code: '05.3', name: 'Chi phí khác' },
      { code: '05.4', name: 'Chi phí dự phòng' },
      { code: '05.5', name: 'Lãi vay, tín dụng' },
    ],
  },
  { code: '06', name: 'Văn bản đi đến, báo cáo', children: leaves(['06.1', 'Văn bản đến'], ['06.2', 'Văn bản đi'], ['06.3', 'Báo cáo định kỳ, biên bản họp']) },
  // Added by the customer on 14/11/2026 for the accounting papers that had nowhere to go.
  {
    code: '07', name: 'Tài chính kế toán',
    children: leaves(['07.1', 'Hóa đơn mua vào'], ['07.2', 'Hóa đơn bán ra'], ['07.3', 'Hồ sơ tiền gửi, sao kê ngân hàng'], ['07.4', 'Hợp đồng mua bán, giao khoán (bản lưu kế toán)'], ['07.5', 'Báo cáo tài chính, thuế, cân đối tài khoản']),
  },
  { code: RETIRED, name: 'Hết hiệu lực' },
  { code: TRASH, name: 'Rác' },
];

/**
 * What belongs in each folder, in the Khối's words: the reader files by these, and the records screen shows them.
 * Keyed by folder code, or by the name of a numbered sub-folder of a lot («lot:Hợp đồng và phụ lục»).
 */
export const FOLDER_RULES: Record<string, string> = {
  '01.1.01': 'Văn bản giới thiệu địa điểm, khảo sát, chấp thuận chủ trương ban đầu',
  '01.1.02': 'Hồ sơ lựa chọn nhà đầu tư, quyết định công nhận nhà đầu tư',
  '01.1.03': 'Hợp đồng dự án với cơ quan nhà nước, phụ lục, bảo lãnh thực hiện dự án',
  '01.1.04': 'Quyết định, văn bản về quy hoạch (1/2000, 1/500), chỉ giới, cơ cấu sử dụng đất',
  '01.1.05': 'Hợp đồng, báo cáo, nghiệm thu khảo sát địa hình',
  '01.1.06': 'Hợp đồng, báo cáo, nghiệm thu khảo sát địa chất',
  '01.1.07': 'Báo cáo đánh giá tác động môi trường, quyết định phê duyệt, giấy phép môi trường',
  '01.1.08': 'Thiết kế cơ sở, báo cáo thẩm tra, thông báo kết quả thẩm định',
  '01.1.09': 'Quyết định phê duyệt dự án, điều chỉnh dự án, tổng mức đầu tư',
  '01.1.10': 'Thu hồi đất, giao đất, cho thuê đất, tiền sử dụng đất',
  '01.2.01': 'Thẩm duyệt, nghiệm thu phòng cháy chữa cháy',
  '01.2.02': 'Thẩm tra, thẩm định thiết kế bản vẽ thi công và dự toán',
  '01.2.03': 'Thỏa thuận đấu nối điện, nước, thoát nước, giao thông',
  '01.2.04': 'Giấy phép xây dựng, điều chỉnh, gia hạn',
  '01.2.05': 'Thông báo khởi công gửi cơ quan nhà nước, bàn giao mốc giới',
  '01.2.06': 'Hồ sơ bán nhà: giá bán nhà ở xã hội, thẩm định giá, thông báo đủ điều kiện bán',
  '01.2.07': 'Quan trắc lún, kiểm định chất lượng',
  '01.2.08': 'Biên bản, kết luận kiểm tra của cơ quan nhà nước',
  '01.3.01': 'Hồ sơ hoàn thành công trình, chấp thuận kết quả nghiệm thu',
  '01.3.02': 'Bàn giao hạ tầng cho địa phương, bàn giao ban quản trị nhà chung cư',
  '01.3.03': 'Quyết toán vốn đầu tư dự án, báo cáo kiểm toán, quyết toán giá bán',
  '01.3.04': 'Giấy chứng nhận quyền sử dụng đất, sở hữu nhà',
  '02.1': 'Bản vẽ, thuyết minh quy hoạch chi tiết 1/500',
  '02.2': 'Báo cáo khảo sát địa hình, địa chất',
  '02.3': 'Hồ sơ thiết kế cơ sở',
  '02.4': 'Bản vẽ thi công, danh mục bản vẽ phát hành',
  '02.5': 'Thiết kế nội thất, cảnh quan',
  '02.6': 'Thay đổi thiết kế, phiếu yêu cầu thay đổi',
  '03.1': 'Quyết định thành lập hội đồng bồi thường, thông báo thu hồi, niêm yết',
  '03.2': 'Phương án bồi thường được duyệt, bảng áp giá',
  '03.4': 'Chứng từ chi tiền bồi thường, hỗ trợ',
  '03.5': 'Hợp đồng mua đất ngoài, thuê ruộng',
  '03.6': 'Biên bản bàn giao mặt bằng đã giải phóng',
  '03.7': 'Bảng tổng hợp, đối chiếu bồi thường',
  '05.3': 'Chi phí khác của dự án không thuộc gói thầu, hợp đồng tư vấn',
  '05.4': 'Chi phí dự phòng',
  '05.5': 'Hợp đồng tín dụng, khế ước vay, lãi vay',
  '06.1': 'Công văn đến từ cơ quan, đối tác',
  '06.2': 'Công văn, tờ trình do chủ đầu tư gửi đi',
  '06.3': 'Báo cáo tuần, tháng, biên bản họp giao ban',
  '07.1': 'Hóa đơn mua vào',
  '07.2': 'Hóa đơn bán ra',
  '07.3': 'Sao kê, hồ sơ tiền gửi ngân hàng',
  '07.4': 'Bản lưu kế toán của hợp đồng mua bán, giao khoán',
  '07.5': 'Báo cáo tài chính, tờ khai thuế, cân đối tài khoản',
  [RETIRED]: 'Văn bản đã bị thay thế, hết hiệu lực',
  'lot:Pháp lý nội bộ': 'Quyết định phê duyệt gói thầu (kế hoạch lựa chọn nhà thầu), quyết định trúng thầu, tờ trình nội bộ của gói',
  'lot:Dự toán': 'Dự toán gói thầu và quyết định phê duyệt dự toán',
  'lot:Hồ sơ yêu cầu': 'Hồ sơ mời thầu, hồ sơ yêu cầu và quyết định phê duyệt',
  'lot:Hồ sơ đề xuất': 'Hồ sơ dự thầu, biên bản mở thầu, báo cáo đánh giá, biên bản thương thảo',
  'lot:Hợp đồng và phụ lục': 'Hợp đồng thi công, phụ lục, bảo lãnh thực hiện hợp đồng, bảo lãnh tạm ứng, bảo hiểm',
  'lot:Quản lý chất lượng': 'Nghiệm thu công việc, khối lượng; biên bản bảo hành, nghiệm thu sau bảo hành',
  'lot:Thanh quyết toán': 'Hồ sơ tạm ứng, hồ sơ thanh toán từng đợt, hồ sơ quyết toán, quyết định phê duyệt quyết toán',
  'lot:Chi thanh toán': 'Ủy nhiệm chi, chứng từ chi tiền cho nhà thầu',
  'lot:Bản vẽ hoàn công': 'Bản vẽ hoàn công đã xác nhận',
};

/** The rule of a folder, by its own code or, inside a lot, by its name. */
export const ruleOf = (f: { code: string | null; name: string }, inLot: boolean) => (inLot ? FOLDER_RULES[`lot:${f.name}`] : f.code ? FOLDER_RULES[f.code] : undefined);
