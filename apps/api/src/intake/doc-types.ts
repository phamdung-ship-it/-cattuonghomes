import type { Permission } from '../access/permissions';

/**
 * The kinds of paper the reader knows (spec 16.3). `mustConfirm`: money, contracts and legal papers always wait
 * for a person however sure the reader is (16.2, 16.8); `confirm` is the right that person needs on top of
 * `pm.intake`; `steps` the lot life-cycle steps the paper can close; `folders` where it usually goes.
 */
export interface DocType { label: string; mustConfirm: boolean; confirm: Permission; owner: string; fields: FieldKey[]; steps: string[]; folders: string[]; hint: string }

export const FIELDS = {
  authority: 'Cơ quan ban hành',
  approves: 'Nội dung chấp thuận',
  validUntil: 'Thời hạn hiệu lực',
  conditions: 'Điều kiện kèm theo',
  landLots: 'Lô, ký hiệu, diện tích',
  lotPrice: 'Giá gói thầu',
  method: 'Hình thức lựa chọn nhà thầu',
  selectionStart: 'Thời gian bắt đầu lựa chọn nhà thầu',
  contractTime: 'Thời gian thực hiện hợp đồng',
  contractType: 'Loại hợp đồng',
  bidders: 'Nhà thầu tham dự, giá dự thầu',
  ranking: 'Xếp hạng, đề xuất',
  contractor: 'Nhà thầu, đơn vị',
  awardPrice: 'Giá trúng thầu',
  contractNumber: 'Số hợp đồng liên quan',
  value: 'Giá trị (đồng)',
  isAppendix: 'Là phụ lục (có/không)',
  priceType: 'Loại giá hợp đồng',
  advanceRate: 'Tỷ lệ tạm ứng (%)',
  retentionRate: 'Tỷ lệ giữ lại (%)',
  paymentTerms: 'Kỳ thanh toán',
  startsOn: 'Ngày bắt đầu',
  endsOn: 'Ngày kết thúc',
  latePenalty: 'Phạt chậm tiến độ',
  warranty: 'Bảo hành',
  bondKind: 'Loại bảo lãnh, bảo hiểm',
  amount: 'Số tiền (đồng)',
  expiresOn: 'Ngày hết hạn',
  discipline: 'Bộ môn',
  revision: 'Phiên bản',
  period: 'Đợt thanh toán',
  invoiceNo: 'Số hóa đơn',
  paidOn: 'Ngày chi',
  settledValue: 'Giá trị quyết toán (đồng)',
  debt: 'Công nợ còn lại (đồng)',
  sender: 'Nơi gửi',
  recipient: 'Nơi nhận',
  replyBy: 'Hạn trả lời, hạn việc',
  attendees: 'Thành phần',
  conclusions: 'Kết luận, người nhận việc',
} as const;
export type FieldKey = keyof typeof FIELDS;

const t = (label: string, mustConfirm: boolean, confirm: Permission, owner: string, fields: FieldKey[], steps: string[], folders: string[], hint: string): DocType => ({ label, mustConfirm, confirm, owner, fields, steps, folders, hint });

export const DOC_TYPES = {
  STATE_DOC: t('Quyết định, văn bản cơ quan nhà nước', true, 'pm.legal', 'HOME-PMO-02', ['authority', 'approves', 'validUntil', 'conditions'], [], ['01'],
    'Quyết định, giấy phép, chấp thuận, thông báo của UBND, sở, cơ quan nhà nước; quyết định phê duyệt dự án của chủ đầu tư.'),
  PLANNING: t('Quyết định phê duyệt quy hoạch, cơ cấu sử dụng đất', true, 'pm.landuse', 'HOME-PMO-03', ['authority', 'landLots'], [], ['01.1.04', '02.1'],
    'Quyết định phê duyệt quy hoạch, đồ án 1/500, bảng cơ cấu sử dụng đất.'),
  ESTIMATE: t('Quyết định phê duyệt dự toán', true, 'pm.contracts', 'HOME-PMO-04', ['lotPrice'], [], ['02'], 'Quyết định phê duyệt dự toán gói thầu hoặc tổng dự toán.'),
  SELECTION_PLAN: t('Quyết định phê duyệt kế hoạch lựa chọn nhà thầu', true, 'pm.contracts', 'HOME-PMO-04', ['lotPrice', 'method', 'selectionStart', 'contractTime', 'contractType'], ['1.1'], ['01', '05.2'],
    'Quyết định phê duyệt kế hoạch lựa chọn nhà thầu (kế hoạch đấu thầu, giao thầu) chia gói, giá gói, hình thức, thời gian.'),
  TENDER: t('Hồ sơ mời thầu, biên bản mở thầu, báo cáo đánh giá, thương thảo', false, 'pm.contracts', 'HOME-PMO-04', ['bidders', 'ranking'], ['1.2', '1.3'], ['03', '04'],
    'Hồ sơ mời thầu, hồ sơ yêu cầu, hồ sơ dự thầu, biên bản mở thầu, báo cáo đánh giá, biên bản thương thảo.'),
  AWARD: t('Quyết định phê duyệt kết quả lựa chọn nhà thầu', true, 'pm.contracts', 'HOME-PMO-04', ['contractor', 'awardPrice', 'contractTime'], ['1.4'], ['01'], 'Quyết định phê duyệt kết quả lựa chọn nhà thầu, nhà thầu trúng, giá trúng.'),
  CONTRACT: t('Hợp đồng, phụ lục hợp đồng', true, 'pm.contracts', 'HOME-PMO-04',
    ['contractor', 'value', 'isAppendix', 'contractNumber', 'priceType', 'advanceRate', 'retentionRate', 'paymentTerms', 'startsOn', 'endsOn', 'latePenalty', 'warranty'], ['2.1'], ['05', '03'],
    'Hợp đồng thi công, tư vấn, mua bán và phụ lục hợp đồng. Với phụ lục, «contractNumber» là số hợp đồng gốc.'),
  BOQ: t('Bảng khối lượng hợp đồng', true, 'pm.contracts', 'HOME-PMO-04', ['contractNumber'], [], ['05'], 'Bảng khối lượng, phụ lục khối lượng kèm hợp đồng.'),
  BOND: t('Thư bảo lãnh, đơn bảo hiểm', true, 'pm.contracts', 'HOME-PMO-04', ['bondKind', 'amount', 'contractor', 'expiresOn', 'contractNumber'], ['2.2', '3.1'], ['05', '01.1.03'],
    'Thư bảo lãnh thực hiện hợp đồng, bảo lãnh tạm ứng, bảo hành, đơn bảo hiểm công trình, thư gia hạn.'),
  DRAWING: t('Bản vẽ, danh mục bản vẽ', false, 'pm.dossier', 'HOME-PMO-03', ['discipline', 'revision'], [], ['02'], 'Bản vẽ thiết kế cơ sở, bản vẽ thi công, danh mục bản vẽ, thay đổi thiết kế.'),
  SITE_PREP: t('Hồ sơ chuẩn bị khởi công', false, 'pm.dossier', 'HOME-PMO-05', ['startsOn'], [], ['06', '01.2.05'],
    'Biên bản bàn giao mặt bằng, quyết định ban chỉ huy, biện pháp thi công, tiến độ chi tiết, thông báo và lệnh khởi công.'),
  MATERIAL: t('Chứng chỉ vật liệu, kết quả thí nghiệm', false, 'pm.dossier', 'HOME-PMO-05', [], [], ['06'], 'Chứng chỉ xuất xưởng, kết quả thí nghiệm, nghiệm thu vật liệu đầu vào.'),
  SITE_DIARY: t('Nhật ký thi công, báo cáo của nhà thầu', false, 'pm.dossier', 'HOME-PMO-05', [], [], ['06'], 'Nhật ký thi công, báo cáo ngày, tuần, tháng của nhà thầu.'),
  ACCEPTANCE: t('Biên bản nghiệm thu', false, 'pm.dossier', 'HOME-PMO-05', ['conclusions', 'period'], ['4.1'], ['06'], 'Biên bản nghiệm thu công việc, giai đoạn, khối lượng hoàn thành của một đợt; phiếu không phù hợp. Biên bản nghiệm thu hoàn thành gói đi kèm hồ sơ quyết toán.'),
  PAYMENT: t('Hồ sơ thanh toán, hóa đơn, ủy nhiệm chi', true, 'pm.contracts', 'HOME-PMO-04', ['contractNumber', 'period', 'value', 'invoiceNo', 'amount', 'paidOn'], ['3.2', '4.2'], ['07', '08'],
    'Đề nghị thanh toán, tạm ứng, bảng xác nhận khối lượng, hóa đơn, ủy nhiệm chi, phiếu chi. «amount» và «paidOn» chỉ khi giấy là chứng từ đã chi tiền.'),
  CLOSE_OUT: t('Biên bản bàn giao, quyết toán, thanh lý', true, 'pm.contracts', 'HOME-PMO-04', ['contractNumber', 'settledValue', 'debt'], ['5.1'], ['07'], 'Hồ sơ quyết toán hợp đồng: biên bản nghiệm thu hoàn thành, bảng quyết toán, biên bản bàn giao, thanh lý hợp đồng.'),
  AS_BUILT: t('Bản vẽ hoàn công, hồ sơ quản lý chất lượng', false, 'pm.dossier', 'HOME-PMO-03', [], [], ['09', '01.3.01'], 'Bản vẽ hoàn công, hồ sơ quản lý chất lượng công trình.'),
  LETTER: t('Công văn đến, công văn đi', false, 'pm.dossier', 'HOME-ADM-02', ['sender', 'recipient', 'replyBy'], [], ['06.1', '06.2'], 'Công văn, tờ trình, giấy mời, thư từ trao đổi với cơ quan, đối tác.'),
  MINUTES: t('Biên bản họp, báo cáo định kỳ', false, 'pm.dossier', 'HOME-PMO-01', ['attendees', 'conclusions', 'replyBy'], [], ['06.3'], 'Biên bản họp, báo cáo tuần, tháng, báo cáo tình hình thực hiện dự án.'),
  CLEARANCE: t('Hồ sơ bồi thường, giải phóng mặt bằng', true, 'pm.dossier.private', 'HOME-PMO-02', ['amount'], [], ['03'], 'Phương án bồi thường, hồ sơ từng thửa, chứng từ chi bồi thường, biên bản bàn giao đất.'),
  ACCOUNTING: t('Chứng từ kế toán', true, 'pm.dossier', 'HOME-FIN-01', ['invoiceNo', 'amount'], [], ['07'], 'Hóa đơn mua vào, bán ra, sao kê ngân hàng, báo cáo tài chính, thuế, bảng cân đối tài khoản.'),
  WARRANTY: t('Biên bản bảo hành', false, 'pm.dossier', 'HOME-PMO-05', ['contractNumber', 'startsOn', 'endsOn', 'conclusions'], ['6.1', '6.2', '6.3'], ['06'],
    'Biên bản xác định thời gian bảo hành, biên bản kiểm tra và yêu cầu bảo hành, biên bản nghiệm thu hoàn thành bảo hành (xác nhận hết bảo hành).'),
  SETTLEMENT: t('Quyết định phê duyệt quyết toán', true, 'pm.contracts', 'HOME-PMO-04', ['contractNumber', 'settledValue', 'debt'], ['7.1'], ['07'],
    'Quyết định của chủ đầu tư phê duyệt quyết toán hợp đồng hoặc gói thầu, sau khi hết bảo hành.'),
  SALE_PRICE_FILE: t('Hồ sơ xây dựng giá bán nhà ở xã hội', true, 'pm.legal', 'HOME-PMO-02', ['value', 'conditions'], [], ['01.2.06'],
    'Đơn đề nghị thẩm định giá bán (Phụ lục I Nghị định 100/2024), phương án, hồ sơ xây dựng giá bán, giá thuê mua nhà ở xã hội.'),
  SALE_PRICE_REVIEW: t('Kết quả thẩm tra, thẩm định giá bán', true, 'pm.legal', 'HOME-PMO-02', ['authority', 'value', 'conditions'], [], ['01.2.06'],
    'Kết quả thẩm tra giá bán của đơn vị tư vấn, hoặc văn bản thông báo kết quả thẩm định giá bán của Sở Xây dựng.'),
  SALE_PRICE_DECISION: t('Quyết định giá bán, văn bản công bố giá', true, 'pm.legal', 'HOME-PMO-02', ['value', 'startsOn'], [], ['01.2.06'],
    'Quyết định giá bán, giá thuê mua nhà ở xã hội của chủ đầu tư; văn bản gửi Sở Xây dựng để công bố giá.'),
  PROJECT_ACCOUNT: t('Kiểm toán, quyết toán dự án', true, 'pm.dossier', 'HOME-FIN-01', ['settledValue'], [], ['01.3.03'],
    'Báo cáo kiểm toán độc lập, quyết định phê duyệt quyết toán vốn đầu tư dự án hoàn thành.'),
  SALE_PRICE_SETTLED: t('Quyết toán giá bán nhà ở xã hội', true, 'pm.legal', 'HOME-PMO-02', ['authority', 'value', 'conditions'], [], ['01.3.03', '01.2.06'],
    'Hồ sơ xác định lại giá bán sau kiểm toán, quyết toán gửi Sở Xây dựng; văn bản ý kiến của Sở Xây dựng về giá bán sau quyết toán.'),
  SURVEY: t('Hồ sơ khảo sát, báo cáo, thuyết minh', false, 'pm.dossier', 'HOME-PMO-03', [], [], ['01.1', '02.2'], 'Báo cáo khảo sát địa hình, địa chất, đánh giá tác động môi trường, thuyết minh, hồ sơ năng lực.'),
} satisfies Record<string, DocType>;

export type DocTypeKey = keyof typeof DOC_TYPES;
export const DOC_TYPE_KEYS = Object.keys(DOC_TYPES) as DocTypeKey[];
export const isDocType = (k: string | null | undefined): k is DocTypeKey => !!k && Object.hasOwn(DOC_TYPES, k);

/** Papers that only count once signed and stamped; unsigned they are kept as drafts and close nothing. */
export const needsSignature = (k: DocTypeKey) => DOC_TYPES[k].mustConfirm && k !== 'ACCOUNTING' && k !== 'CLEARANCE';
