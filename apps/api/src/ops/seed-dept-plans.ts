import type { PrismaClient } from '../generated/prisma/client';

interface Source { dept: string; mission: string; resources: string; coordination: string; risks: string; outputs: string; kpis: string[]; quarters: string[][]; monthly: string[] }

/** Phụ lục L mục 4 as issued: the five department plans, read from the customer's document. */
const PLANS: Source[] = [
  {
    "dept": "PMO",
    "mission": "Năm của hạ tầng và đóng dự án: khởi công và giải ngân đúng kế hoạch hai dự án mới, quyết toán sạch hai dự án đang thi công, không tai nạn, trong ngân sách.",
    "resources": "7 người (PMO-01…07) + 5 nhân sự số (AI-02, 03, 06, 07, 08); ngân sách hạ tầng 130 tỷ; tư vấn thiết kế – thẩm tra – LAS; kỹ sư hợp đồng dự án khi ≥ 3 công trường",
    "coordination": "FIN (dòng tiền, thanh toán, giá vốn); ADM-02 (hợp đồng, pháp lý); SAL (điều kiện bán, bàn giao); IC-01 (hậu kiểm); nhà thầu hạ tầng, Xây Lắp Cát Tường",
    "risks": "GPMB ĐHP chậm → khởi công theo phần; nhà thầu thiếu hồ sơ quyết toán → giữ lại, chốt công nợ định kỳ; 7 người quá tải Q2–Q3 → kỹ sư hợp đồng dự án, tư vấn QLDA trọn gói nếu ≥ 3 dự án",
    "outputs": "Lộ trình pháp lý 3 dự án; master plan; ngân sách gói thầu; hợp đồng hạ tầng; biên bản quyết toán 432 hợp đồng; hồ sơ quyết toán 2 dự án; báo cáo tháng dự án",
    "kpis": [
      "F3.1 ĐHP 100 tỷ (10/35/70/100)",
      "F3.2 TNN 30 tỷ (0/5/15/30)",
      "F3.3 sai lệch ngân sách ≤ 5%",
      "F4.1 TNS quyết toán: HĐ 70% Q1 → xong Q2, hồ sơ dự án Q2",
      "F4.2 CTS: HĐ 50% Q1 → 80% Q2 → xong Q3, hồ sơ Q3",
      "P1.1 100% mốc pháp lý; P1.3 GPMB ĐHP 60/85/100",
      "P2.1, P2.2 lệch tiến độ ≤ 5%; P2.3 nghiệm thu lần 1 ≥ 95%; P2.4 hồ sơ thanh toán ≤ 7 ngày",
      "P3.1 0 LTI; P3.2 100% kiểm tra; P3.3 0 phản ánh quá hạn",
      "P4.1 TNS 50/100%; P4.2 CTS 30/60/100%; P4.4 hồ sơ hoàn công",
      "C3.1 bàn giao đúng hạn 100%; C3.2 sổ ≤ 6 tháng",
      "L1 100% thành thạo AI (AI-02, 03, 06, 07, 08)"
    ],
    "quarters": [
      [
        "Nghiệm thu khối lượng còn lại và hồ sơ hoàn công TNS, CTS (hoàn thành 2/2027, bàn giao 3/2027); quyết toán hợp đồng TNS 70%, CTS 50% theo kế hoạch 432 hợp đồng đã lập trước 1/4",
        "ĐHP: lộ trình pháp lý tháng; GPMB 60%; thiết kế hạ tầng duyệt; dự toán G8 lập và thẩm tra bằng AI-03; master plan",
        "TNN: lộ trình pháp lý; thiết kế hạ tầng giai đoạn 1",
        "Nạp master data, ngân sách gói thầu lên ERP; nhật ký số từ tháng 1; chứng chỉ giám sát",
        "Đóng hồ sơ 5 dự án cũ: bảo hành, sổ đỏ, hoàn công"
      ],
      [
        "ĐHP: kế hoạch LCNT; mời thầu – chọn nhà thầu; hợp đồng (rà soát AI-04); kế hoạch ATLĐ – môi trường; họp dân cư; khởi công tháng 5; giải ngân lũy kế 35",
        "TNS: quyết toán 100% hợp đồng; hồ sơ hoàn công GDX; giải phóng bảo lãnh",
        "TNN: GPXD hạ tầng; chọn nhà thầu",
        "CTS: quyết toán 60%; nghiệm thu còn lại",
        "Thí điểm AI-02 thẩm tra thiết kế trên ĐHP"
      ],
      [
        "ĐHP: thi công hạ tầng, giải ngân lũy kế 70; GPMB 100%; kiểm soát phát sinh ≤ 5%",
        "TNN: khởi công tháng 7; giải ngân 15",
        "TNS: hồ sơ quyết toán dự án, giá vốn (với FIN-01)",
        "CTS: quyết toán 100% hợp đồng",
        "Tiến Đạt: phương án đầu tư; 1–2 cơ hội mới (PM-01)"
      ],
      [
        "ĐHP 100 tỷ; TNN 30 tỷ; nghiệm thu giai đoạn; bàn giao hạ tầng từng phần",
        "CTS: hồ sơ quyết toán dự án",
        "Đóng 5 dự án cũ; tổng kết bài học; kế hoạch 2028; đánh giá nhà thầu"
      ]
    ],
    "monthly": [
      "Giao ban hiện trường hằng ngày 15 phút; nhật ký số 100%",
      "Họp dự án tháng (90 phút/dự án) ngày 3–5; báo cáo BC-M-01 (AI-08 nháp)",
      "Kiểm tra ATLĐ thứ Sáu hằng tuần",
      "Cập nhật master plan và S-curve thứ Hai",
      "Nghiệm thu khối lượng – hồ sơ thanh toán theo kỳ hợp đồng (SLA 7 ngày)"
    ]
  },
  {
    "dept": "SAL",
    "mission": "Bán hết tồn kho với giá đúng chính sách, giữ khách thuê, giữ lời hứa bàn giao – làm sổ, xây thương hiệu Đại Hưng Phát.",
    "resources": "3 người + AI-09, AI-10; marketing + hoa hồng ≤ 12,5 tỷ; sàn liên kết; CRM – Zalo OA",
    "coordination": "ADM-02 (điều kiện bán, HĐMB); FIN-02 (thu tiền, hóa đơn); PMO-05 (bàn giao); PMO-02 (sổ đỏ); ADM-04 (CRM, chatbot)",
    "risks": "Hấp thụ chậm → kịch bản 70%, đổi cơ cấu sản phẩm/chính sách trong ngưỡng, không hạ giá ngoài CS; tồn kho pháp lý chưa đủ → ưu tiên hoàn thiện pháp lý, không bán trước; phụ thuộc sàn → đội trực tiếp ≥ 40% giao dịch",
    "outputs": "Danh mục tồn kho – giá; chính sách 3 đợt; hợp đồng sàn; 500 tỷ HĐMB; hợp đồng thuê; báo cáo bán hàng tuần/tháng; kế hoạch năm tài chính 2028",
    "kpis": [
      "F1.1 HĐMB 500 tỷ (80/200/340/500); F1.2 thu 350 tỷ",
      "F2.1 cho thuê 30 tỷ (6,5/14/22/30)",
      "C1.1 hấp thụ 70%; C1.2 chuyển đổi 4%; C1.3 0 chiết khấu ngoài CS; C1.4 chi phí ≤ 2,5%; C1.5 6.000 khách tiềm năng",
      "C2.1 lấp đầy 90%; C2.2 gia hạn 85%",
      "C3.3 hài lòng 4,2; C3.4 khiếu nại trong SLA 95%",
      "C4.1 0 giao dịch chưa đủ điều kiện; C4.3 0 sự vụ truyền thông quá hạn",
      "L1 thành thạo AI (AI-09, AI-10)"
    ],
    "quarters": [
      [
        "Mở bán đợt 1 ngay sau bàn giao TNS, CTS (kiểm kê – định giá đã làm tháng 3); thu công nợ bàn giao 150 tỷ lũy kế theo lịch bàn giao từng tòa/lô, AI-09 nhắc nợ; danh mục giỏ hàng trên ERP",
        "Chính sách bán hàng đợt 1 và chính sách thuê trình duyệt; ký 2–3 sàn liên kết; đào tạo sàn",
        "Mở bán đợt 1 (tháng 1): 80 tỷ; lấp đầy thuê 80%",
        "CRM, Zalo OA, lịch thu tiền tự động; kịch bản AI-09"
      ],
      [
        "Mở bán đợt 2 (tháng 4): lũy kế 200 tỷ; chiến dịch marketing số 2.800 khách tiềm năng",
        "Gia hạn sớm hợp đồng thuê đến hạn; lấp đầy 85%",
        "Bàn giao – làm sổ TNS, CTS theo lịch; khảo sát hài lòng",
        "Chuẩn bị thương hiệu ĐHP (với PMO-02 về điều kiện)"
      ],
      [
        "Lũy kế 340 tỷ; ra mắt thương hiệu ĐHP (tháng 9) khi đủ điều kiện pháp lý",
        "Chatbot AI-09 vận hành; CSKH 24/7",
        "Đối soát hoa hồng, đánh giá sàn; điều chỉnh kênh"
      ],
      [
        "Mở bán đợt 3, chính sách cuối năm: 500 tỷ HĐMB, 350 tỷ thu; thuê 30 tỷ, lấp đầy 90%",
        "Kế hoạch bán hàng 2028 (ĐHP, TNN); dự báo tồn kho còn lại"
      ]
    ],
    "monthly": [
      "Họp bán hàng thứ Ba 30 phút; dashboard bán hàng – thu tiền thời gian thực",
      "Báo cáo tuần bán hàng (T3), tháng BC-M-02 (ngày 5)",
      "Nhắc thu tiền tự động; đối soát ngân hàng hằng ngày với FIN-02",
      "Xác nhận điều kiện mở bán với ADM-02 trước mỗi đợt",
      "Khảo sát hài lòng sau giao dịch/bàn giao"
    ]
  },
  {
    "dept": "FIN",
    "mission": "Giữ dòng tiền an toàn trong năm có giải ngân lớn và quyết toán hai dự án; sổ sách sạch, báo cáo đúng hạn, mọi khoản chi qua một luồng trên ERP.",
    "resources": "2 người + AI-05; MISA; ngân hàng; kế toán Tập đoàn soát xét quý; dịch vụ kế toán thanh toán khi ≥ 2 dự án mở bán",
    "coordination": "PMO-04 (ngân sách, thanh toán, quyết toán); SAL-02 (thu tiền); ADM-04 (tích hợp MISA); IC-01 (hậu kiểm); Tập đoàn (vốn, hợp nhất)",
    "risks": "Dòng tiền căng Q1–Q2 (quyết toán TNS, CTS sau hoàn thành 2/2027 + giải ngân ĐHP) → giải ngân có điều kiện G2, hạn mức dự phòng; SoD 2 người → kiểm soát bù (Đề án mục 9); MISA không có API → file chuẩn + đối soát",
    "outputs": "Kế hoạch dòng tiền 12 tháng; ngân sách năm; BCTC kiểm toán; giá vốn 2 dự án; báo cáo tài chính quản trị tháng/quý; hồ sơ vay – bảo lãnh",
    "kpis": [
      "F5.1 số dư/nghĩa vụ 30 ngày ≥ 1,2; F5.2 0 tháng âm ngoài KH; F5.3 ≥ 60% vốn tự tạo",
      "F6.1 chi phí quản lý ≤ 3%; F6.2 biên gộp ≥ thẩm định",
      "F1.3 thu đúng hạn 95%; F2.2 thuê 97%",
      "P2.4 hồ sơ thanh toán ≤ 7 ngày; P4.3 0 nợ nhà thầu quá hạn",
      "P5.2 100% chi qua ERP (80% Q1)",
      "Khóa sổ ≤ 5 ngày; thuế đúng hạn 100%; BCTC kiểm toán 31/3",
      "L1 thành thạo AI (AI-05)"
    ],
    "quarters": [
      [
        "Vận hành kế hoạch dòng tiền 12 tháng (Phụ lục N) với số dư đầu kỳ 1/4/2027; thu công nợ bàn giao 150; thanh toán nghiệm thu TNS, CTS theo khả năng; cảnh báo 60 ngày",
        "Hạn mức vay dự phòng, bảo lãnh Tập đoàn; tài khoản dự án ĐHP, TNN",
        "Ngân sách năm theo phòng/dự án lên ERP; luồng FI-02 80% → 100%",
        "Số dư đầu kỳ 432 hợp đồng khớp MISA; đối chiếu công nợ TNS",
        "BCTC 2026 kiểm toán 31/3; thuế quý"
      ],
      [
        "Thanh toán hạ tầng ĐHP theo nghiệm thu GDX; giải ngân vay theo điều kiện",
        "Quyết toán tài chính hợp đồng TNS; giá vốn sơ bộ",
        "AI-05 hồ sơ thanh toán, đối soát ngân hàng tự động; 100% chi qua ERP",
        "Rà soát giữa năm dòng tiền (tháng 6–7)"
      ],
      [
        "Giá vốn TNS; hồ sơ quyết toán dự án TNS (tài chính)",
        "Quyết toán hợp đồng CTS; dự báo quý 4",
        "Kiểm toán nội bộ/Tập đoàn soát xét SoD 2 người"
      ],
      [
        "Giá vốn CTS; quyết toán ngân sách năm; dự thảo ngân sách 2028",
        "Đánh giá hiệu quả dự án (IRR thực tế) TNS, CTS",
        "Khóa sổ năm; chuẩn bị kiểm toán 2027"
      ]
    ],
    "monthly": [
      "Báo cáo ngân hàng 9:00 hằng ngày; đối soát tự động",
      "Báo cáo dòng tiền tuần; BC-M-03 tháng (ngày 5); BC-Q tài chính quý",
      "Khóa sổ ngày 5; thuế theo lịch; đối chiếu công nợ ERP – MISA cuối tháng",
      "Duyệt đề nghị chi theo SLA; chữ ký ngân hàng 2 lớp"
    ]
  },
  {
    "dept": "ADM",
    "mission": "Bộ máy 17 người và 13 nhân sự số đủ năng lực, đúng pháp luật; ERP – AI vận hành; mọi hợp đồng an toàn pháp lý; văn hóa Cho đi – Hiểu và thương sống trong công việc hằng ngày.",
    "resources": "4 người (ADM-01…04) + AI-01, 04, 11, 13; ngân sách ERP – AI 0,43–0,74 tỷ; đào tạo theo Phụ lục B; luật sư ngoài theo vụ việc; đội phát triển Tập đoàn",
    "coordination": "Tất cả phòng (nhân sự, KPI, ERP); PMO-02 (pháp lý dự án); SAL (điều kiện bán, HĐMB); FIN (lương, tích hợp MISA); IC-01 (phân quyền, DLCN); Tập đoàn (IT, pháp chế, nhân sự)",
    "risks": "Tuyển không kịp vị trí luật/giám sát → thuê ngoài tạm, điều chỉnh lương; ERP trễ → ưu tiên Must, lùi Nên có; pháp chế bị lấn át → KPI pháp chế tách riêng, ADM-02 chuyên trách",
    "outputs": "17 hợp đồng – KPI; bộ văn bản ban hành; hồ sơ tuân thủ DLCN – AI; bộ mẫu hợp đồng; 3 biên bản go-live ERP; 13 hồ sơ nhân sự số; 2 khảo sát gắn kết; kế hoạch năm tài chính 2028",
    "kpis": [
      "L1.1 100% chứng nhận AI mức 2; L1.2 100% vị trí ≥ 2 quy trình AI; L1.3 ≥ 500 giờ/tháng",
      "L2.1 17 vị trí đạt khung; L2.2 nghỉ việc ≤ 10%; L2.3 5 kế nhiệm; L2.4 40 giờ đào tạo",
      "L3.1 gắn kết ≥ 4,2; L3.2 48 câu chuyện; L3.3 kết luận họp 90%; L3.4 20 sáng kiến",
      "L4.1 dữ liệu lỗi ≤ 0,5%; L4.2 đồng bộ ≥ 99%",
      "P5.1 3 giai đoạn ERP; P5.3 13 nhân sự số; P5.4 báo cáo tự sinh",
      "P6.2 100% hợp đồng theo ngưỡng rà soát; C4.1 0 bán chưa đủ điều kiện; C4.2 0 kiện tụng; P6.4 0 sự cố DLCN"
    ],
    "quarters": [
      [
        "Tuyển đủ vị trí thiếu ≤ 45 ngày (cơ cấu 17 vị trí hiệu lực từ 1/1, cam kết KPI ký tháng 3); đánh giá năng lực",
        "Phổ biến bộ văn bản quản trị đã ban hành; đăng ký NQLĐ; hồ sơ DLCN; thông báo khách hàng/NLĐ về AI",
        "Bộ mẫu hợp đồng cập nhật; lộ trình pháp lý phối hợp PMO-02; rà soát hợp đồng hạ tầng ĐHP (chuẩn bị)",
        "ERP giai đoạn 1 go-live; master data; 3 nhân sự số; AI mức 1 cho 17 người; QC-14 đào tạo chủ quản",
        "Văn hóa: chủ đề tháng 1–3; kênh câu chuyện; lịch họp năm"
      ],
      [
        "ERP giai đoạn 2; tool AI-02/03/04; 8 nhân sự số; AI mức 2 cho 75%",
        "Rà soát hợp đồng nhà thầu hạ tầng ĐHP, hợp đồng sàn, HĐMB đợt 2; điều kiện mở bán đợt 2",
        "Kế hoạch phát triển cá nhân; khảo sát gắn kết 1 (tháng 6); kiểm kê tài sản",
        "Phân loại rủi ro AI đợt 2; hợp đồng nền tảng AI"
      ],
      [
        "ERP giai đoạn 3 (ký số, cổng, chatbot); 13 nhân sự số; AI 100% mức 2, mức 3 trưởng phòng",
        "Kế nhiệm 4/5; đào tạo chuyên môn; hoạt động cộng đồng",
        "Rà soát pháp luật mới (đất đai, nhà ở, AI, dữ liệu) và cập nhật quy chế; điều kiện bán đợt 3"
      ],
      [
        "Đánh giá năng lực cuối năm; khảo sát gắn kết 2; kế hoạch nhân sự – đào tạo 2028",
        "Rà soát hệ thống văn bản (QT-QT-02); báo cáo năm nhân sự số; đo giờ công tiết kiệm",
        "Tổng kết năm 15/12; kế hoạch 2028 cấp Khối"
      ]
    ],
    "monthly": [
      "Thư ký họp điều hành tuần (AI-01 chuẩn bị); theo dõi kết luận",
      "BC-M-04 nhân sự – HC, BC-M-05 pháp chế, BC-M-07 công nghệ – AI (ngày 5)",
      "Rà soát hợp đồng theo SLA 3/7 ngày; văn thư hằng ngày",
      "Bảng điểm nhân sự số tháng; chất lượng dữ liệu tháng",
      "Chủ đề văn hóa tháng; câu chuyện tuần"
    ]
  },
  {
    "dept": "IC",
    "mission": "Bảo đảm mọi giao dịch của năm tăng trưởng nằm trong khuôn khổ: phân quyền đúng, ngưỡng đúng, hồ sơ đủ, rủi ro được nhìn thấy sớm.",
    "resources": "1 người + AI-12; quyền đọc toàn bộ ERP, MISA, audit log; Ban Kiểm soát Tập đoàn hỗ trợ",
    "coordination": "Tất cả phòng (cung cấp hồ sơ); ADM-04 (nhật ký, phân quyền); FIN-01 (chứng từ); Ban Kiểm soát Tập đoàn",
    "risks": "1 người không đủ phủ khi khối lượng tăng → AI-12 + kiểm theo rủi ro; độc lập bị ảnh hưởng → lương thưởng do Tập đoàn quyết, báo cáo kép",
    "outputs": "Kế hoạch kiểm soát năm; 4 báo cáo kiểm quý; sổ rủi ro; biên bản kiểm thử SoD; xác nhận guardrails 4 quý; báo cáo năm",
    "kpis": [
      "P6.1 0 vi phạm trọng yếu; P6.3 kiến nghị đóng ≥ 90%",
      "100% giao dịch hậu kiểm bằng AI-12 từ Q2; kiểm mẫu theo rủi ro",
      "Sổ rủi ro cập nhật quý; rủi ro ≥ 16 điểm báo Tập đoàn",
      "Kiểm thử độc lập phân quyền – SoD tại 3 lần nghiệm thu ERP",
      "Guardrails G1–G6 được kiểm và xác nhận trước mỗi kỳ xét thưởng"
    ],
    "quarters": [
      [
        "Kế hoạch kiểm soát năm tài chính trình Ban Kiểm soát; sổ rủi ro",
        "Kiểm SoD – phân quyền ERP giai đoạn 1; số dư đầu kỳ 432 hợp đồng",
        "Kiểm chính sách bán hàng đợt 1 và điều kiện mở bán"
      ],
      [
        "AI-12 vận hành hậu kiểm 100%; kiểm bán hàng – hoa hồng – chiết khấu",
        "Kiểm lựa chọn nhà thầu hạ tầng ĐHP (chia nhỏ gói, năng lực)",
        "Xác nhận guardrails quý 1 trước xét thưởng"
      ],
      [
        "Kiểm hợp đồng – phát sinh – thanh toán hạ tầng ĐHP, TNN; kiểm ATLĐ",
        "Kiểm thử phân quyền ERP giai đoạn 3; dữ liệu cá nhân – nhân sự số"
      ],
      [
        "Kiểm quyết toán TNS, CTS; kiểm đóng dự án cũ",
        "Báo cáo KSNB năm (15/1); đánh giá hiệu lực kiểm soát; kế hoạch năm tài chính 2028"
      ]
    ],
    "monthly": [
      "Danh sách bất thường AI-12 hằng ngày (từ Q2); kiểm mẫu tuần",
      "BC-M-06 KSNB (ngày 10); báo cáo quý Ban Kiểm soát",
      "Theo dõi khắc phục kiến nghị tháng",
      "Họp rủi ro quý (QC-02)"
    ]
  }
];

/** Lays down each department's year plan from Phụ lục L once; a plan already there is the department's own and is kept. */
export async function seedDeptPlans(prisma: PrismaClient, year: number): Promise<void> {
  for (const p of PLANS) {
    if (await prisma.deptPlan.findUnique({ where: { departmentCode_year: { departmentCode: p.dept, year } } })) continue;
    let n = 0;
    await prisma.deptPlan.create({
      data: {
        departmentCode: p.dept, year, mission: p.mission, resources: p.resources, coordination: p.coordination, risks: p.risks, outputs: p.outputs, targets: p.kpis,
        actions: {
          create: [
            ...p.quarters.flatMap((tasks, q) => tasks.map((title) => ({ title, quarter: q + 1, sortOrder: n++ }))),
            ...p.monthly.map((title) => ({ title, quarter: null, sortOrder: n++ })),
          ],
        },
      },
    });
  }
}
