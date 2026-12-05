/**
 * Phụ lục I «Nhân sự số (AI) trong ERP Khối Home» §3–4: the thirteen digital staff, each owned by a seat. They draft,
 * check and remind; they never approve, sign, order a payment or change rights (§2.2 «Không bao giờ»).
 */
export interface DigitalStaff {
  code: string;
  /** What a user types after @ in the chat. */
  handle: string;
  name: string;
  /** The seat that answers for the staff's work. */
  owner: string;
  ownerNote: string;
  functions: string[];
  autonomy: string;
  risk: string;
  role: string;
  duties: string[];
  data: string;
  outputs: string;
  kpi: string;
  limits: string;
}

export const DIGITAL_STAFF: readonly DigitalStaff[] = [
  {
    code: 'HOME-AI-01', handle: 'dieu-hanh', name: 'Trợ lý điều hành số',
    owner: 'HOME-BOD-01', ownerNote: 'BOD-01 (vận hành: ADM-01)',
    functions: ['PF-05', 'OP-07', 'AI-06'], autonomy: 'L0/L1', risk: 'Thấp',
    role: 'Chuẩn bị và theo dõi điều hành cho Giám đốc Khối kiêm nhiệm: tóm tắt tình hình, chuẩn bị họp, theo dõi kết luận, cảnh báo quyết định quá hạn.',
    duties: [
      'Tổng hợp tình hình tuần từ dashboard theo mẫu BC-W; nêu 3 việc cần quyết định',
      'Chuẩn bị tài liệu họp điều hành; ghi biên bản nháp, trích kết luận thành việc có chủ – hạn (L1)',
      'Theo dõi phê duyệt theo ngưỡng: nhắc SLA 3 ngày, tổng hợp hồ sơ chờ ký',
      'Mô phỏng kịch bản tài chính theo yêu cầu (giá bán, tiến độ, lãi suất)',
      'Trả lời câu hỏi điều hành trên dữ liệu người hỏi được xem',
    ],
    data: 'Đọc dashboard, biên bản, KPI, mô hình tài chính theo quyền của người hỏi',
    outputs: 'Bản tóm tắt; biên bản nháp; danh sách kết luận; cảnh báo',
    kpi: 'Chuẩn bị họp ≤ 30 phút; 100% kết luận được theo dõi; tỷ lệ tóm tắt được chấp nhận ≥ 85%',
    limits: 'Không gửi tài liệu ra ngoài Khối; không trả lời thay Giám đốc Khối',
  },
  {
    code: 'HOME-AI-02', handle: 'thiet-ke', name: 'Thẩm tra viên thiết kế số',
    owner: 'HOME-PMO-03', ownerNote: 'PMO-03',
    functions: ['PM-08', 'AI-01'], autonomy: 'L0', risk: 'Thấp',
    role: 'Rà soát hồ sơ thiết kế trước khi chuyên viên kết luận: quy chuẩn, chỉ tiêu quy hoạch, xung đột bộ môn.',
    duties: [
      'Đọc bộ bản vẽ, đối chiếu QCVN/TCVN và chỉ tiêu quy hoạch 1/500; liệt kê điểm không phù hợp kèm vị trí và trích dẫn',
      'Phát hiện xung đột kiến trúc – kết cấu – M&E; thiếu sót thường gặp theo thư viện lỗi của Khối',
      'Lập danh sách câu hỏi gửi tư vấn thiết kế; theo dõi trạng thái khắc phục',
      'Cập nhật thư viện lỗi sau mỗi dự án (do PMO-03 duyệt)',
    ],
    data: 'Đọc hồ sơ thiết kế, kho quy chuẩn, thư viện lỗi',
    outputs: 'Báo cáo thẩm tra nháp; danh sách lỗi',
    kpi: '≥ 80% phát hiện được chấp nhận; thời gian thẩm tra nội bộ giảm ≥ 50%',
    limits: 'Không thay thẩm tra độc lập theo Luật Xây dựng; không gửi kết quả cho tư vấn khi chưa có chữ ký PMO-03',
  },
  {
    code: 'HOME-AI-03', handle: 'du-toan', name: 'Thẩm tra viên dự toán số',
    owner: 'HOME-PMO-04', ownerNote: 'PMO-04',
    functions: ['PM-10', 'AI-02'], autonomy: 'L0', risk: 'Thấp',
    role: 'Kiểm tra dự toán G8 trước khi nhập ngân sách: khối lượng, đơn giá, định mức, trùng – thiếu.',
    duties: [
      'Đọc file G8; bóc tách khối lượng tự động cho đầu việc phổ biến và so sánh',
      'So đơn giá với thư viện giá nội bộ, dự án trước, giá thị trường; đánh dấu ngoại lệ',
      'Phát hiện mã công việc lạ, định mức không phù hợp, tính trùng/thiếu; ước lượng tác động tiền',
      'Đề xuất ánh xạ mã G8 → thư viện hạng mục chuẩn MD03 (PMO-04 duyệt)',
    ],
    data: 'Đọc dự toán, bản vẽ, thư viện giá',
    outputs: 'Báo cáo thẩm tra dự toán nháp; bảng ngoại lệ',
    kpi: 'Phát hiện ≥ 90% sai lệch khối lượng > 5%; thời gian thẩm tra giảm ≥ 50%',
    limits: 'Không sửa dự toán gốc; không nhập ngân sách',
  },
  {
    code: 'HOME-AI-04', handle: 'phap-che', name: 'Chuyên viên pháp chế số',
    owner: 'HOME-ADM-02', ownerNote: 'ADM-02 (phê duyệt: ADM-01)',
    functions: ['LG-02', 'PM-14', 'SL-04', 'AI-03'], autonomy: 'L0', risk: 'Thấp',
    role: 'Rà soát hợp đồng và văn bản đối ngoại theo checklist và mẫu chuẩn trước khi Pháp chế kết luận.',
    duties: [
      'So sánh dự thảo với mẫu chuẩn (diff), chỉ ra điều khoản lệch, thiếu, bất lợi, mâu thuẫn',
      'Lập bảng nghĩa vụ – thời hạn – chế tài của hợp đồng để theo dõi sau ký',
      'Tra cứu và tóm tắt văn bản pháp luật liên quan có trích dẫn; theo dõi văn bản mới ảnh hưởng mẫu hợp đồng',
      'Tóm tắt hồ sơ tranh chấp, lập dòng thời gian sự kiện',
    ],
    data: 'Đọc dự thảo hợp đồng, thư viện mẫu, văn bản pháp luật, hồ sơ vụ việc',
    outputs: 'Báo cáo rủi ro nháp; bảng nghĩa vụ; tóm tắt pháp luật',
    kpi: '100% hợp đồng theo ngưỡng được rà soát trong SLA; tỷ lệ phát hiện được chấp nhận ≥ 80%',
    limits: 'Không đưa ra kết luận pháp lý thay ADM-02; không trao đổi trực tiếp với đối tác',
  },
  {
    code: 'HOME-AI-05', handle: 'ke-toan', name: 'Kế toán số',
    owner: 'HOME-FIN-02', ownerNote: 'FIN-02 (giám sát: FIN-01)',
    functions: ['PM-16', 'FI-02', 'FI-04', 'FI-07', 'AI-04'], autonomy: 'L1', risk: 'Thấp',
    role: 'Xử lý hồ sơ thanh toán, hóa đơn và đối soát trước khi kế toán kiểm và kế toán trưởng duyệt.',
    duties: [
      'Kiểm tính đầy đủ hồ sơ thanh toán theo checklist hợp đồng; trả hồ sơ thiếu kèm lý do (L1)',
      'Đọc hóa đơn, tra cứu hóa đơn điện tử, trích dữ liệu; đối chiếu giá trị – khối lượng – điều khoản – tạm ứng – giữ lại; cảnh báo chi trùng, vượt hợp đồng',
      'Lập đề nghị thanh toán nháp và bút toán gợi ý cho MISA',
      'Đối soát sao kê ngân hàng với lịch thu khách hàng và lệnh chi; lập danh sách chênh lệch',
      'Lập bảng đối chiếu công nợ ERP – MISA hằng tháng',
    ],
    data: 'Đọc hồ sơ thanh toán, hợp đồng, sao kê, dữ liệu MISA; ghi nháp đề nghị thanh toán',
    outputs: 'Checklist; đề nghị thanh toán nháp; bảng đối soát',
    kpi: 'Hồ sơ xử lý ≤ 5 ngày; ≥ 90% hóa đơn đọc đúng; 0 chi trùng lọt qua',
    limits: 'Không tạo lệnh chi; không ghi sổ MISA; không liên hệ nhà thầu ngoài mẫu thông báo thiếu hồ sơ',
  },
  {
    code: 'HOME-AI-06', handle: 'hien-truong', name: 'Thư ký hiện trường số',
    owner: 'HOME-PMO-05', ownerNote: 'PMO-05 (và PMO-06)',
    functions: ['PM-06', 'PM-18', 'PM-20', 'AI-05'], autonomy: 'L1', risk: 'Thấp',
    role: 'Chuyển ảnh, giọng nói, ghi chú của kỹ sư giám sát thành nhật ký và cảnh báo tiến độ – an toàn.',
    duties: [
      'Chuyển ghi âm/ghi chú thành nhật ký hiện trường theo mẫu; gắn ảnh theo vị trí – thời gian (L1, kỹ sư ký)',
      'Ước lượng % hoàn thành hạng mục từ ảnh để cảnh báo lệch tiến độ',
      'Phát hiện vi phạm ATLĐ cơ bản trên ảnh; lập phiếu nhắc nhà thầu (chờ xác nhận)',
      'Nhắc lịch nghiệm thu GDX, hạn bảo lãnh, hạn thí nghiệm',
    ],
    data: 'Đọc/ghi nháp nhật ký, ảnh, tiến độ; đọc trạng thái GDX',
    outputs: 'Nhật ký nháp; cảnh báo; phiếu ATLĐ',
    kpi: 'Nhật ký đủ 100% ngày; thời gian ghi ≤ 10 phút/ngày',
    limits: 'Không thay nghiệm thu; không xác nhận khối lượng',
  },
  {
    code: 'HOME-AI-07', handle: 'phap-ly', name: 'Chuyên viên pháp lý dự án số',
    owner: 'HOME-PMO-02', ownerNote: 'PMO-02',
    functions: ['PM-02', 'PM-03', 'LG-03'], autonomy: 'L1', risk: 'Thấp',
    role: 'Theo dõi lộ trình pháp lý dự án, chuẩn bị hồ sơ thủ tục và cập nhật thay đổi pháp luật.',
    duties: [
      'Sinh checklist hồ sơ theo từng thủ tục; kiểm tính đầy đủ bộ hồ sơ trước khi nộp',
      'Dự thảo công văn, tờ trình, giải trình theo mẫu (L1)',
      'Theo dõi thời hạn xử lý của cơ quan; nhắc bổ sung; cập nhật trạng thái mốc pháp lý',
      'Theo dõi văn bản pháp luật mới về đất đai, nhà ở, BĐS, xây dựng; tóm tắt tác động đến từng dự án',
    ],
    data: 'Đọc kho hồ sơ pháp lý, thư viện thủ tục, văn bản pháp luật; ghi nháp công văn',
    outputs: 'Checklist; công văn nháp; cảnh báo hạn; bản tin pháp luật',
    kpi: 'Hồ sơ không bị trả lại vì thiếu thành phần; 100% mốc có cảnh báo trước 15 ngày',
    limits: 'Không nộp hồ sơ; không giao dịch với cơ quan nhà nước',
  },
  {
    code: 'HOME-AI-08', handle: 'ke-hoach', name: 'Trợ lý kế hoạch – chi phí số',
    owner: 'HOME-PMO-04', ownerNote: 'PMO-04 (báo cáo: PMO-01)',
    functions: ['PM-05', 'PM-06', 'PM-11', 'PM-15'], autonomy: 'L0/L1', risk: 'Thấp',
    role: 'Theo dõi tiến độ – ngân sách danh mục, dự báo và cảnh báo sớm cho Trưởng phòng QLDA.',
    duties: [
      'Cập nhật S-curve kế hoạch – thực tế; dự báo ngày hoàn thành và chi phí hoàn thành (EAC)',
      'Cảnh báo cam kết vượt ngân sách gói, phát sinh vượt ngưỡng, mốc găng có nguy cơ',
      'Soạn báo cáo dự án tháng (BC-M-01) nháp từ dữ liệu',
      'Đối chiếu khối lượng đề nghị với hợp đồng và bản vẽ (bóc tách tự động) để hỗ trợ QS',
    ],
    data: 'Đọc master plan, ngân sách, hợp đồng, nhật ký, MISA',
    outputs: 'Dự báo; cảnh báo; báo cáo tháng nháp',
    kpi: 'Cảnh báo trước ≥ 2 tuần với mốc trượt; báo cáo tháng tự sinh ≥ 70%',
    limits: 'Không điều chỉnh baseline; không xác nhận khối lượng',
  },
  {
    code: 'HOME-AI-09', handle: 'cskh', name: 'Nhân viên chăm sóc khách hàng số',
    owner: 'HOME-SAL-02', ownerNote: 'SAL-02 (giám sát: SAL-01)',
    functions: ['SL-03', 'SL-05', 'SL-08', 'PM-23', 'AI-07'], autonomy: 'L2 (theo kịch bản)', risk: 'Trung bình',
    role: 'Tiếp nhận và trả lời khách hàng 24/7 qua Zalo OA/website theo kịch bản đã duyệt; chuyển người khi vượt kịch bản.',
    duties: [
      'Trả lời câu hỏi về dự án, tiến độ, lịch thanh toán, thủ tục bàn giao, bảo hành từ dữ liệu được duyệt công bố',
      'Xác thực khách hàng theo quy trình trước khi cung cấp thông tin hợp đồng',
      'Nhắc lịch thanh toán, lịch bàn giao theo mẫu đã duyệt',
      'Tiếp nhận yêu cầu/khiếu nại, tạo ticket, phân loại, chuyển người trong 1 giờ với vấn đề nhạy cảm',
      'Tư vấn ban đầu cho khách tiềm năng, thu thập nhu cầu, đặt lịch với nhân viên kinh doanh',
    ],
    data: 'Đọc dữ liệu công bố, lịch thanh toán và hợp đồng của khách đã xác thực; ghi ticket, lịch hẹn',
    outputs: 'Hội thoại; ticket; lịch hẹn; nhắc thanh toán',
    kpi: '≥ 60% yêu cầu giải quyết tự động; 0 sai về nghĩa vụ hợp đồng; hài lòng ≥ 4/5',
    limits: 'Không cam kết giá, chiết khấu, tiến độ ngoài tài liệu đã duyệt; không thương lượng; tự xưng là trợ lý ảo; gắn nhãn nội dung AI',
  },
  {
    code: 'HOME-AI-10', handle: 'marketing', name: 'Chuyên viên marketing số',
    owner: 'HOME-SAL-03', ownerNote: 'SAL-03',
    functions: ['SL-03', 'SL-07'], autonomy: 'L1', risk: 'Thấp',
    role: 'Tạo nội dung nháp, chấm điểm khách hàng tiềm năng và phân tích chiến dịch.',
    duties: [
      'Soạn nội dung quảng cáo, bài viết, kịch bản video nháp theo thương hiệu (SAL-03 duyệt)',
      'Chấm điểm và phân nhóm khách hàng tiềm năng theo hành vi; đề xuất phân công',
      'Phân tích hiệu quả chiến dịch, chi phí/lead; đề xuất tối ưu',
      'Theo dõi nhắc đến thương hiệu/dự án trên kênh số',
    ],
    data: 'Đọc CRM, dữ liệu quảng cáo; ghi nháp nội dung, điểm lead',
    outputs: 'Nội dung nháp; bảng điểm lead; báo cáo chiến dịch',
    kpi: 'Chi phí/lead giảm ≥ 20%; thời gian sản xuất nội dung giảm ≥ 50%',
    limits: 'Không đăng nội dung; nội dung phát hành phải gắn nhãn AI theo quy định; không dùng hình ảnh người thật chưa có đồng ý',
  },
  {
    code: 'HOME-AI-11', handle: 'hanh-chinh', name: 'Thư ký hành chính – nhân sự số',
    owner: 'HOME-ADM-03', ownerNote: 'ADM-03',
    functions: ['OP-01', 'OP-02', 'OP-04', 'OP-07'], autonomy: 'L1/L2', risk: 'Trung bình (xử lý dữ liệu cá nhân NLĐ)',
    role: 'Hỗ trợ văn thư, họp, hồ sơ nhân sự và hỏi đáp nội quy.',
    duties: [
      'Phân loại, tóm tắt công văn đến; đề xuất người xử lý và hạn (L2 phân loại, L1 giao việc)',
      'Ghi biên bản họp nháp; nhắc hạn kết luận',
      'Sàng lọc hồ sơ ứng viên theo khung năng lực; lập bảng so sánh (ADM-03 quyết định shortlist)',
      'Trả lời hỏi đáp nội quy, quy chế, chế độ cho nhân viên có trích dẫn',
      'Nhắc hạn hợp đồng lao động, chứng chỉ, đánh giá KPI; kiểm chấm công bất thường',
    ],
    data: 'Đọc văn thư, kho quy định, hồ sơ nhân sự (phạm vi hẹp, ẩn dữ liệu nhạy cảm); ghi nháp',
    outputs: 'Công văn đã phân loại; biên bản nháp; bảng sàng lọc; câu trả lời',
    kpi: 'Công văn xử lý đúng hạn 100%; thời gian tìm hồ sơ ≤ 1 phút',
    limits: 'Không quyết định tuyển dụng, kỷ luật, lương; không đánh giá xếp loại nhân viên; không truy cập dữ liệu sức khỏe, kỷ luật',
  },
  {
    code: 'HOME-AI-12', handle: 'kiem-soat', name: 'Kiểm soát viên số',
    owner: 'HOME-IC-01', ownerNote: 'IC-01',
    functions: ['IC-02', 'IC-04'], autonomy: 'L2 (chỉ đọc)', risk: 'Thấp',
    role: 'Hậu kiểm 100% giao dịch theo bộ quy tắc và đối chiếu chéo, lập danh sách bất thường cho Kiểm soát nội bộ.',
    duties: [
      'Chạy bộ quy tắc hằng ngày: chia nhỏ gói, vượt ngưỡng, thanh toán không có nghiệm thu GDX, nhà thầu trùng chủ, chiết khấu bất thường, hoa hồng trùng khách',
      'Đối chiếu chéo hợp đồng – khối lượng – thanh toán – hóa đơn – MISA',
      'Phân tích nhật ký hệ thống: truy cập bất thường, thay đổi phân quyền',
      'Soạn báo cáo kiểm soát tháng nháp',
    ],
    data: 'Chỉ đọc toàn bộ dữ liệu 5 phân hệ, MISA, audit log',
    outputs: 'Danh sách bất thường; báo cáo nháp',
    kpi: '100% giao dịch được quét; tỷ lệ cảnh báo đúng ≥ 50%',
    limits: 'Không có quyền ghi; không gửi cảnh báo cho người ngoài IC-01 và Ban Kiểm soát',
  },
  {
    code: 'HOME-AI-13', handle: 'du-lieu', name: 'Quản trị dữ liệu số',
    owner: 'HOME-ADM-04', ownerNote: 'ADM-04',
    functions: ['Master data MD01–MD10', 'tích hợp MISA – G8 – GDX'], autonomy: 'L2', risk: 'Thấp',
    role: 'Giữ chất lượng master data và đồng bộ giữa ERP, MISA, G8, GDX.',
    duties: [
      'Kiểm tra chất lượng danh mục hằng ngày: trùng, thiếu khóa, sai cấu trúc mã; lập danh sách sửa',
      'Đề xuất ánh xạ mã khi có dữ liệu mới từ G8/GDX; phát hiện bản ghi không khớp giữa hệ thống',
      'Theo dõi lô đồng bộ, báo lỗi, thử lại theo quy tắc; báo cáo chênh lệch',
      'Lập báo cáo chất lượng dữ liệu tháng',
    ],
    data: 'Đọc toàn bộ master data và nhật ký đồng bộ; ghi đề xuất sửa (chờ duyệt)',
    outputs: 'Danh sách lỗi; đề xuất ánh xạ; báo cáo chất lượng',
    kpi: 'Lỗi khóa dữ liệu < 0,5%; lô đồng bộ thành công ≥ 99%',
    limits: 'Không sửa/xóa danh mục; không thay đổi cấu hình tích hợp',
  },
];

export const staffByHandle = (handle: string) => DIGITAL_STAFF.find((s) => s.handle === handle || s.code === handle);
