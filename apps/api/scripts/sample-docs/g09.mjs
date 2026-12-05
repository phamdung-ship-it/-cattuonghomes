// The papers of lot G09 in «Dự án mẫu», from the decision approving the lot to the decision approving its final
// account, in the order the Khối files them. One list feeds both the PDFs (make-pdfs.mjs) and what the person
// confirms when filing them (sample-flow.mjs). Every party is fictitious; the amounts add up across the papers.

export const LOT = 'G09';
export const CONTRACT = '03/2023/HĐTC-G09';
const OWNER = 'CÔNG TY CỔ PHẦN ĐẦU TƯ DỰ ÁN MẪU';
const OWNER_SHORT = 'Chủ đầu tư Dự án mẫu';
const CONTRACTOR = 'Công ty CP Đầu tư Xây dựng Thăng Long Việt';
const BANK = 'Ngân hàng TMCP Minh Họa – Chi nhánh Thăng Long';
const SUPERVISOR = 'Công ty TNHH Tư vấn giám sát Sông Hồng';
const PROJECT = 'Dự án mẫu – Khu nhà ở xã hội và nhà liền kề';
const LOT_NAME = 'Gói thầu G09: Thi công xây dựng 92 căn nhà liền kề';

const money = (n) => Number(n).toLocaleString('vi-VN');
const vn = (iso) => { const [y, m, d] = iso.split('-'); return `ngày ${d} tháng ${m} năm ${y}`; };
const Vn = (iso) => `N${vn(iso).slice(1)}`;

/** Lump sums per claim: value of work done, advance recovered (15 %), retention (5 %), paid. */
export const CLAIMS = [
  { period: '1', done: 24_000_000_000, recovered: 3_600_000_000, kept: 1_200_000_000, on: '2024-03-25', accepted: '2024-03-15', scope: 'Móng, kết cấu tầng 1 dãy LK1, LK2 (40 căn)' },
  { period: '2', done: 26_500_000_000, recovered: 3_975_000_000, kept: 1_325_000_000, on: '2024-09-25', accepted: '2024-09-16', scope: 'Kết cấu thân tầng 2–4 dãy LK1, LK2; móng dãy LK3, LK4' },
  { period: '3', done: 27_000_000_000, recovered: 4_050_000_000, kept: 1_350_000_000, on: '2025-03-25', accepted: '2025-03-14', scope: 'Kết cấu thân dãy LK3, LK4; xây trát dãy LK1, LK2' },
  { period: '4', done: 18_920_000_000, recovered: 2_902_500_000, kept: 946_000_000, on: '2025-08-25', accepted: '2025-08-15', scope: 'Hoàn thiện mặt ngoài, điện nước, sân vườn toàn bộ 92 căn' },
].map((c) => ({ ...c, paid: c.done - c.recovered - c.kept }));
const ADVANCE = 14_527_500_000;
const VALUE = 96_850_000_000;
const SETTLED = CLAIMS.reduce((s, c) => s + c.done, 0);
const KEPT = CLAIMS.reduce((s, c) => s + c.kept, 0);

const sign = (...who) => `<table class="sig"><tr>${who.map(([role, name]) => `<td><b>${role}</b><i>(Ký, ghi rõ họ tên, đóng dấu)</i><span class="seal">Đã ký</span><b>${name}</b></td>`).join('')}</tr></table>`;
const decision = (number, on, about, bases, articles, signer = 'Tổng Giám đốc') => `
  <div class="head"><div><b>${OWNER}</b><br>Số: ${number}</div><div><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br><u>Độc lập – Tự do – Hạnh phúc</u><br><i>Hà Nội, ${vn(on)}</i></div></div>
  <h1>QUYẾT ĐỊNH</h1><h2>${about}</h2><p class="c"><b>TỔNG GIÁM ĐỐC ${OWNER}</b></p>
  ${bases.map((b) => `<p><i>Căn cứ ${b};</i></p>`).join('')}
  <p class="c"><b>QUYẾT ĐỊNH:</b></p>${articles.map((a, i) => `<p><b>Điều ${i + 1}.</b> ${a}</p>`).join('')}
  ${sign([signer, 'Trần Quang Minh'])}`;
const minutes = (title, on, place, parties, body, signers) => `
  <div class="head"><div><b>${PROJECT.toUpperCase()}</b><br>${LOT_NAME}</div><div><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br><u>Độc lập – Tự do – Hạnh phúc</u></div></div>
  <h1>${title}</h1><p>Hôm nay, ${vn(on)}, tại ${place}, chúng tôi gồm:</p>
  ${parties.map(([who, rep]) => `<p><b>${who}</b><br>Đại diện: ${rep}</p>`).join('')}${body}${sign(...signers)}`;
const LAW = ['Luật Xây dựng số 50/2014/QH13 được sửa đổi, bổ sung bởi Luật số 62/2020/QH14', 'Luật Đấu thầu số 22/2023/QH15 và Nghị định số 24/2024/NĐ-CP', 'Nghị định số 06/2021/NĐ-CP về quản lý chất lượng, thi công xây dựng và bảo trì công trình'];
const table = (head, rows) => `<table class="t"><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c, i) => `<td${i ? ' class="r"' : ''}>${c}</td>`).join('')}</tr>`).join('')}</table>`;
const PARTY_A = [`Bên giao thầu (Bên A): ${OWNER}`, 'Ông Trần Quang Minh – Tổng Giám đốc'];
const PARTY_B = [`Bên nhận thầu (Bên B): ${CONTRACTOR.toUpperCase()}`, 'Ông Lê Văn Hùng – Giám đốc'];
const PARTY_S = [`Tư vấn giám sát: ${SUPERVISOR.toUpperCase()}`, 'Ông Phạm Đức Long – Trưởng đoàn giám sát'];

/** docType, step, folder (sub-folder of the lot), and what the person confirms: number, date, issuer, fields. */
export const DOCS = [
  {
    file: '01_QD-phe-duyet-goi-thau-G09.pdf', docType: 'SELECTION_PLAN', step: '1.1', folder: 'Pháp lý nội bộ', number: '112/2023/QĐ-DAM', issuedOn: '2023-07-10', issuer: OWNER_SHORT,
    title: 'Quyết định phê duyệt kế hoạch lựa chọn nhà thầu gói G09',
    fields: { lotPrice: '98500000000', method: 'Đấu thầu rộng rãi trong nước, qua mạng', selectionStart: 'Tháng 7/2023', contractTime: '720 ngày', contractType: 'Hợp đồng theo đơn giá cố định' },
    html: decision('112/2023/QĐ-DAM', '2023-07-10', `Về việc phê duyệt kế hoạch lựa chọn nhà thầu ${LOT_NAME}`, [...LAW.slice(0, 2), 'Quyết định số 45/2023/QĐ-DAM phê duyệt dự toán gói thầu G09', 'Tờ trình số 88/TTr-QLDA ngày 03/7/2023 của Phòng Quản lý dự án'], [
      `Phê duyệt kế hoạch lựa chọn nhà thầu ${LOT_NAME} thuộc ${PROJECT}:` + table(['Nội dung', 'Phê duyệt'], [['Giá gói thầu', `${money(98_500_000_000)} đồng`], ['Nguồn vốn', 'Vốn chủ sở hữu và vốn vay thương mại'], ['Hình thức lựa chọn nhà thầu', 'Đấu thầu rộng rãi trong nước, qua mạng'], ['Phương thức', 'Một giai đoạn một túi hồ sơ'], ['Thời gian bắt đầu tổ chức lựa chọn nhà thầu', 'Tháng 7/2023'], ['Loại hợp đồng', 'Hợp đồng theo đơn giá cố định'], ['Thời gian thực hiện hợp đồng', '720 ngày']]),
      'Phòng Quản lý dự án tổ chức lựa chọn nhà thầu theo đúng kế hoạch được duyệt.', 'Quyết định có hiệu lực kể từ ngày ký.',
    ]),
  },
  {
    file: '02_HSMT-va-QD-phe-duyet-G09.pdf', docType: 'TENDER', step: '1.2', folder: 'Hồ sơ yêu cầu', number: '125/2023/QĐ-DAM', issuedOn: '2023-07-20', issuer: OWNER_SHORT,
    title: 'Quyết định phê duyệt hồ sơ mời thầu gói G09', fields: {},
    html: decision('125/2023/QĐ-DAM', '2023-07-20', `Về việc phê duyệt hồ sơ mời thầu ${LOT_NAME}`, [...LAW.slice(0, 2), 'Quyết định số 112/2023/QĐ-DAM ngày 10/7/2023 phê duyệt kế hoạch lựa chọn nhà thầu', 'Báo cáo thẩm định hồ sơ mời thầu ngày 18/7/2023'], [
      `Phê duyệt hồ sơ mời thầu ${LOT_NAME} gồm: Chương I Chỉ dẫn nhà thầu; Chương II Bảng dữ liệu đấu thầu; Chương III Tiêu chuẩn đánh giá (năng lực, kinh nghiệm đạt/không đạt; kỹ thuật chấm điểm, điểm tối thiểu 70/100; giá đánh giá thấp nhất); Chương IV Biểu mẫu dự thầu; Chương V Yêu cầu kỹ thuật và bản vẽ; Chương VI Điều kiện hợp đồng và biểu mẫu hợp đồng.`,
      'Thời điểm phát hành: 09 giờ 00 ngày 24/7/2023 trên Hệ thống mạng đấu thầu quốc gia. Thời điểm đóng thầu: 09 giờ 00 ngày 10/8/2023. Bảo đảm dự thầu: 1.000.000.000 đồng, hiệu lực 120 ngày.',
      'Quyết định có hiệu lực kể từ ngày ký.',
    ]),
  },
  {
    file: '03_BB-mo-thau-G09.pdf', docType: 'TENDER', step: '1.3', folder: 'Hồ sơ đề xuất', number: 'BB-MT-G09', issuedOn: '2023-08-10', issuer: 'Tổ chuyên gia đấu thầu',
    title: 'Biên bản mở thầu gói G09', fields: { bidders: `${CONTRACTOR}: 96.850.000.000; Công ty CP Xây lắp Bình Minh: 97.420.000.000; Công ty TNHH Xây dựng Phú Gia: 95.980.000.000` },
    html: minutes('BIÊN BẢN MỞ THẦU', '2023-08-10', 'Hệ thống mạng đấu thầu quốc gia, lúc 09 giờ 30', [['Bên mời thầu: ' + OWNER, 'Tổ chuyên gia đấu thầu (Quyết định số 120/2023/QĐ-DAM)']],
      `<p>Số nhà thầu nộp hồ sơ dự thầu trước thời điểm đóng thầu: 03.</p>` + table(['Nhà thầu', 'Giá dự thầu (đồng)', 'Giảm giá', 'Bảo đảm dự thầu', 'Hiệu lực HSDT'], [[CONTRACTOR, money(96_850_000_000), 'Không', '1.000.000.000', '120 ngày'], ['Công ty CP Xây lắp Bình Minh', money(97_420_000_000), 'Không', '1.000.000.000', '120 ngày'], ['Công ty TNHH Xây dựng Phú Gia', money(95_980_000_000), 'Không', '1.000.000.000', '90 ngày']]) + '<p>Biên bản mở thầu được đăng tải trên Hệ thống mạng đấu thầu quốc gia.</p>',
      [['Tổ trưởng tổ chuyên gia', 'Nguyễn Thành Nam'], ['Thành viên', 'Hoàng Minh Tuấn']]),
  },
  {
    file: '04_Bao-cao-danh-gia-HSDT-G09.pdf', docType: 'TENDER', step: '1.3', folder: 'Hồ sơ đề xuất', number: 'BC-ĐG-G09', issuedOn: '2023-08-20', issuer: 'Tổ chuyên gia đấu thầu',
    title: 'Báo cáo đánh giá hồ sơ dự thầu gói G09', fields: { ranking: `Xếp thứ nhất: ${CONTRACTOR}, giá đánh giá 96.850.000.000 đồng; Công ty TNHH Xây dựng Phú Gia không đáp ứng hiệu lực hồ sơ dự thầu` },
    html: minutes('BÁO CÁO ĐÁNH GIÁ HỒ SƠ DỰ THẦU', '2023-08-20', 'trụ sở Bên mời thầu', [['Tổ chuyên gia đấu thầu', 'Ông Nguyễn Thành Nam – Tổ trưởng']],
      table(['Nhà thầu', 'Tính hợp lệ', 'Năng lực, kinh nghiệm', 'Điểm kỹ thuật', 'Giá đánh giá (đồng)', 'Xếp hạng'], [[CONTRACTOR, 'Đáp ứng', 'Đạt', '86', money(96_850_000_000), '1'], ['Công ty CP Xây lắp Bình Minh', 'Đáp ứng', 'Đạt', '81', money(97_420_000_000), '2'], ['Công ty TNHH Xây dựng Phú Gia', 'Không đáp ứng (hiệu lực HSDT 90 ngày < 120 ngày)', '–', '–', '–', 'Loại']]) +
      `<p><b>Kiến nghị:</b> ${CONTRACTOR} trúng thầu với giá ${money(96_850_000_000)} đồng (đã gồm thuế GTGT), thời gian thực hiện 720 ngày.</p>`,
      [['Tổ trưởng tổ chuyên gia', 'Nguyễn Thành Nam']]),
  },
  {
    file: '05_QD-trung-thau-G09.pdf', docType: 'AWARD', step: '1.4', folder: 'Pháp lý nội bộ', number: '148/2023/QĐ-DAM', issuedOn: '2023-08-25', issuer: OWNER_SHORT,
    title: 'Quyết định phê duyệt kết quả lựa chọn nhà thầu gói G09', fields: { contractor: CONTRACTOR, awardPrice: String(VALUE), contractTime: '720 ngày' },
    html: decision('148/2023/QĐ-DAM', '2023-08-25', `Về việc phê duyệt kết quả lựa chọn nhà thầu ${LOT_NAME}`, [...LAW.slice(0, 2), 'Báo cáo đánh giá hồ sơ dự thầu ngày 20/8/2023 và Báo cáo thẩm định kết quả lựa chọn nhà thầu ngày 23/8/2023'], [
      `Phê duyệt kết quả lựa chọn nhà thầu ${LOT_NAME}: nhà thầu trúng thầu ${CONTRACTOR}; giá trúng thầu ${money(VALUE)} đồng (đã gồm thuế GTGT); loại hợp đồng: đơn giá cố định; thời gian thực hiện hợp đồng: 720 ngày.`,
      'Bên mời thầu đăng tải kết quả, thông báo cho các nhà thầu và hoàn thiện, ký kết hợp đồng với nhà thầu trúng thầu.', 'Quyết định có hiệu lực kể từ ngày ký.',
    ]),
  },
  {
    file: '06_Hop-dong-thi-cong-G09.pdf', docType: 'CONTRACT', step: '2.1', folder: 'Hợp đồng và phụ lục', number: CONTRACT, issuedOn: '2023-08-30', issuer: CONTRACTOR,
    title: 'Hợp đồng thi công xây dựng 92 căn nhà liền kề',
    fields: { contractor: CONTRACTOR, value: String(VALUE), isAppendix: 'không', priceType: 'Đơn giá cố định', advanceRate: '15', retentionRate: '5', paymentTerms: 'Thanh toán theo khối lượng nghiệm thu, tối đa 4 đợt; thu hồi tạm ứng 15 % mỗi đợt; giữ lại 5 % bảo hành', startsOn: '2023-09-05', endsOn: '2025-08-31', latePenalty: '0,1 % giá trị phần chậm mỗi ngày, tối đa 12 % giá trị hợp đồng', warranty: '12 tháng kể từ ngày nghiệm thu hoàn thành' },
    html: `<div class="head"><div></div><div><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br><u>Độc lập – Tự do – Hạnh phúc</u></div></div>
      <h1>HỢP ĐỒNG THI CÔNG XÂY DỰNG</h1><h2>Số: ${CONTRACT}<br>${LOT_NAME}</h2>
      ${[...LAW, 'Nghị định số 37/2015/NĐ-CP quy định chi tiết về hợp đồng xây dựng, được sửa đổi bởi Nghị định số 50/2021/NĐ-CP', 'Thông tư số 02/2023/TT-BXD hướng dẫn một số nội dung về hợp đồng xây dựng', 'Quyết định số 148/2023/QĐ-DAM ngày 25/8/2023 phê duyệt kết quả lựa chọn nhà thầu'].map((b) => `<p><i>Căn cứ ${b};</i></p>`).join('')}
      <p>Hôm nay, ${vn('2023-08-30')}, tại Hà Nội, chúng tôi gồm:</p><p><b>${PARTY_A[0]}</b><br>Đại diện: ${PARTY_A[1]}</p><p><b>${PARTY_B[0]}</b><br>Đại diện: ${PARTY_B[1]}</p>
      <p><b>Điều 1. Nội dung công việc:</b> Bên B thi công xây dựng 92 căn nhà liền kề (dãy LK1–LK4) theo hồ sơ thiết kế bản vẽ thi công được duyệt và bảng khối lượng kèm theo.</p>
      <p><b>Điều 2. Giá hợp đồng:</b> ${money(VALUE)} đồng (đã gồm thuế GTGT). Loại hợp đồng: đơn giá cố định.</p>
      <p><b>Điều 3. Thời gian thực hiện:</b> 720 ngày, từ ngày 05/9/2023 đến ngày 31/8/2025.</p>
      <p><b>Điều 4. Tạm ứng:</b> 15 % giá hợp đồng (${money(ADVANCE)} đồng) sau khi Bên B nộp bảo lãnh tạm ứng; thu hồi dần qua các đợt thanh toán.</p>
      <p><b>Điều 5. Thanh toán:</b> theo khối lượng hoàn thành được nghiệm thu, tối đa 4 đợt; mỗi đợt thu hồi 15 % giá trị thanh toán cho tạm ứng và giữ lại 5 % để bảo hành.</p>
      <p><b>Điều 6. Bảo đảm thực hiện hợp đồng:</b> 3 % giá hợp đồng (${money(2_905_500_000)} đồng), hiệu lực đến khi Bên B chuyển sang nghĩa vụ bảo hành.</p>
      <p><b>Điều 7. Bảo hành:</b> 12 tháng kể từ ngày nghiệm thu hoàn thành, theo Điều 28 Nghị định số 06/2021/NĐ-CP. Tiền bảo hành 5 % được hoàn trả sau khi có biên bản nghiệm thu hoàn thành bảo hành.</p>
      <p><b>Điều 8. Phạt vi phạm:</b> chậm tiến độ phạt 0,1 % giá trị phần chậm mỗi ngày, tổng mức phạt không quá 12 % giá trị hợp đồng.</p>
      ${sign(['ĐẠI DIỆN BÊN A', 'Trần Quang Minh'], ['ĐẠI DIỆN BÊN B', 'Lê Văn Hùng'])}`,
  },
  {
    file: '07_Bao-lanh-thuc-hien-HD-G09.pdf', docType: 'BOND', step: '2.2', folder: 'Hợp đồng và phụ lục', number: 'BL-0823-1155', issuedOn: '2023-09-01', issuer: BANK,
    title: 'Thư bảo lãnh thực hiện hợp đồng', fields: { bondKind: 'Bảo lãnh thực hiện hợp đồng', amount: '2905500000', contractor: BANK, expiresOn: '2025-09-30', contractNumber: CONTRACT },
    html: `<div class="head"><div><b>${BANK.toUpperCase()}</b><br>Số: BL-0823-1155</div><div><i>Hà Nội, ${vn('2023-09-01')}</i></div></div><h1>THƯ BẢO LÃNH THỰC HIỆN HỢP ĐỒNG</h1>
      <p>Kính gửi: ${OWNER}</p><p>Theo đề nghị của ${CONTRACTOR} (Bên nhận thầu) đã ký Hợp đồng số ${CONTRACT} ngày 30/8/2023 về ${LOT_NAME}, ${BANK} cam kết bảo lãnh không hủy ngang cho việc thực hiện hợp đồng của Bên nhận thầu với số tiền <b>${money(2_905_500_000)} đồng</b> (3 % giá hợp đồng).</p>
      <p>Chúng tôi cam kết thanh toán cho Quý Công ty trong vòng 05 ngày làm việc kể từ khi nhận được văn bản yêu cầu nêu rõ vi phạm của Bên nhận thầu.</p><p>Bảo lãnh có hiệu lực từ ngày phát hành đến hết ngày <b>30/9/2025</b>.</p>
      ${sign(['ĐẠI DIỆN NGÂN HÀNG', 'Đỗ Thị Thanh Hà'])}`,
  },
  {
    file: '08_Bao-lanh-tam-ung-G09.pdf', docType: 'BOND', step: '3.1', folder: 'Hợp đồng và phụ lục', number: 'BL-0923-0218', issuedOn: '2023-09-08', issuer: BANK,
    title: 'Thư bảo lãnh tiền tạm ứng', fields: { bondKind: 'Bảo lãnh tạm ứng', amount: String(ADVANCE), contractor: BANK, expiresOn: '2025-09-30', contractNumber: CONTRACT },
    html: `<div class="head"><div><b>${BANK.toUpperCase()}</b><br>Số: BL-0923-0218</div><div><i>Hà Nội, ${vn('2023-09-08')}</i></div></div><h1>THƯ BẢO LÃNH TIỀN TẠM ỨNG</h1>
      <p>Kính gửi: ${OWNER}</p><p>Theo Điều 4 Hợp đồng số ${CONTRACT}, Bên nhận thầu ${CONTRACTOR} được tạm ứng ${money(ADVANCE)} đồng với điều kiện nộp bảo lãnh tạm ứng. ${BANK} cam kết hoàn trả cho Quý Công ty số tiền tối đa <b>${money(ADVANCE)} đồng</b> nếu Bên nhận thầu không thực hiện đúng cam kết sử dụng tiền tạm ứng.</p>
      <p>Giá trị bảo lãnh giảm dần tương ứng với số tiền tạm ứng đã được thu hồi qua các đợt thanh toán. Bảo lãnh có hiệu lực đến khi Bên giao thầu thu hồi hết tiền tạm ứng, chậm nhất ngày <b>30/9/2025</b>.</p>
      ${sign(['ĐẠI DIỆN NGÂN HÀNG', 'Đỗ Thị Thanh Hà'])}`,
  },
  {
    file: '09_Ho-so-tam-ung-G09.pdf', docType: 'PAYMENT', step: '3.2', folder: 'Thanh quyết toán', number: 'ĐNTƯ-01/G09', issuedOn: '2023-09-12', issuer: CONTRACTOR,
    title: 'Giấy đề nghị tạm ứng hợp đồng và ủy nhiệm chi', fields: { contractNumber: CONTRACT, period: 'Tạm ứng', value: String(ADVANCE), amount: String(ADVANCE), paidOn: '2023-09-15' },
    html: `<div class="head"><div><b>${CONTRACTOR.toUpperCase()}</b><br>Số: ĐNTƯ-01/G09</div><div><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br><u>Độc lập – Tự do – Hạnh phúc</u><br><i>Hà Nội, ${vn('2023-09-12')}</i></div></div>
      <h1>GIẤY ĐỀ NGHỊ TẠM ỨNG</h1><p>Kính gửi: ${OWNER}</p><p>Căn cứ Điều 4 Hợp đồng số ${CONTRACT} và Thư bảo lãnh tiền tạm ứng số BL-0923-0218 ngày 08/9/2023, ${CONTRACTOR} đề nghị tạm ứng:</p>
      ${table(['Nội dung', 'Số tiền (đồng)'], [['Giá hợp đồng', money(VALUE)], ['Tỷ lệ tạm ứng', '15 %'], ['Số tiền đề nghị tạm ứng', money(ADVANCE)]])}
      <p>Tài khoản nhận: 0021 0000 9999 tại ${BANK}.</p>${sign(['GIÁM ĐỐC', 'Lê Văn Hùng'])}
      <div class="page"></div><h1>ỦY NHIỆM CHI</h1><p>${Vn('2023-09-15')}. Đơn vị trả tiền: ${OWNER}. Đơn vị nhận: ${CONTRACTOR}.</p><p>Số tiền: <b>${money(ADVANCE)} đồng</b>. Nội dung: Tạm ứng Hợp đồng ${CONTRACT}.</p>${sign(['KẾ TOÁN TRƯỞNG', 'Vũ Thị Lan'], ['CHỦ TÀI KHOẢN', 'Trần Quang Minh'])}`,
  },
  ...CLAIMS.map((c, i) => ({
    file: `${10 + i}_BB-nghiem-thu-KL-dot-${c.period}-G09.pdf`, docType: 'ACCEPTANCE', step: '4.1', folder: 'Quản lý chất lượng', number: `BBNT-KL-0${c.period}/G09`, issuedOn: c.accepted, issuer: SUPERVISOR,
    title: `Biên bản nghiệm thu khối lượng hoàn thành đợt ${c.period}`, fields: { period: c.period, conclusions: `Đồng ý nghiệm thu khối lượng đợt ${c.period}: ${c.scope}; giá trị ${money(c.done)} đồng` },
    html: minutes(`BIÊN BẢN NGHIỆM THU KHỐI LƯỢNG HOÀN THÀNH<br>ĐỢT ${c.period}`, c.accepted, 'công trường gói thầu G09', [PARTY_A, PARTY_S, PARTY_B],
      `<p><b>1. Đối tượng nghiệm thu:</b> ${c.scope}.</p><p><b>2. Căn cứ:</b> Hợp đồng số ${CONTRACT}; bản vẽ thi công được duyệt; các biên bản nghiệm thu công việc xây dựng của đợt; nhật ký thi công.</p>
       <p><b>3. Đánh giá:</b> công việc thi công đúng thiết kế, đạt yêu cầu chất lượng theo tiêu chuẩn áp dụng; khối lượng thực hiện khớp bảng tính kèm theo.</p>
       ${table(['Nội dung', 'Giá trị (đồng)'], [['Giá trị khối lượng hoàn thành đợt này', money(c.done)]])}<p><b>4. Kết luận:</b> chấp thuận nghiệm thu, đủ điều kiện lập hồ sơ thanh toán đợt ${c.period}.</p>`,
      [['ĐẠI DIỆN CHỦ ĐẦU TƯ', 'Nguyễn Thành Nam'], ['TƯ VẤN GIÁM SÁT', 'Phạm Đức Long'], ['NHÀ THẦU', 'Lê Văn Hùng']]),
  })),
  ...CLAIMS.map((c, i) => ({
    file: `${14 + i}_Ho-so-thanh-toan-dot-${c.period}-G09.pdf`, docType: 'PAYMENT', step: '4.2', folder: 'Thanh quyết toán', number: `ĐNTT-0${c.period}/G09`, issuedOn: c.on, issuer: CONTRACTOR,
    title: `Hồ sơ thanh toán đợt ${c.period}`, fields: { contractNumber: CONTRACT, period: c.period, value: String(c.done), amount: String(c.paid), paidOn: c.on },
    html: `<div class="head"><div><b>${OWNER}</b></div><div>Mẫu số 03.a/TT<br><i>(Phụ lục III, Nghị định số 99/2021/NĐ-CP)</i></div></div>
      <h1>BẢNG XÁC ĐỊNH GIÁ TRỊ KHỐI LƯỢNG CÔNG VIỆC HOÀN THÀNH</h1><h2>Đợt ${c.period} – Hợp đồng số ${CONTRACT}</h2>
      <p>Căn cứ Biên bản nghiệm thu khối lượng hoàn thành số BBNT-KL-0${c.period}/G09 ngày ${c.accepted.split('-').reverse().join('/')}.</p>
      ${table(['Nội dung', 'Giá trị (đồng)'], [['Giá trị khối lượng hoàn thành đợt này', money(c.done)], ['Thu hồi tạm ứng (15 %)', money(c.recovered)], ['Giữ lại bảo hành (5 %)', money(c.kept)], ['Giá trị đề nghị thanh toán đợt này', money(c.paid)]])}
      ${sign(['ĐẠI DIỆN CHỦ ĐẦU TƯ', 'Nguyễn Thành Nam'], ['ĐẠI DIỆN NHÀ THẦU', 'Lê Văn Hùng'])}
      <div class="page"></div><div class="head"><div><b>${OWNER}</b></div><div>Mẫu số 04.a/TT</div></div><h1>GIẤY ĐỀ NGHỊ THANH TOÁN</h1>
      <p>Đề nghị thanh toán cho ${CONTRACTOR} số tiền <b>${money(c.paid)} đồng</b> theo Bảng xác định giá trị khối lượng công việc hoàn thành đợt ${c.period}.</p>${sign(['KẾ TOÁN TRƯỞNG', 'Vũ Thị Lan'], ['TỔNG GIÁM ĐỐC', 'Trần Quang Minh'])}
      <div class="page"></div><h1>ỦY NHIỆM CHI</h1><p>${Vn(c.on)}. Đơn vị nhận: ${CONTRACTOR}. Số tiền: <b>${money(c.paid)} đồng</b>. Nội dung: Thanh toán đợt ${c.period} Hợp đồng ${CONTRACT}.</p>${sign(['KẾ TOÁN TRƯỞNG', 'Vũ Thị Lan'], ['CHỦ TÀI KHOẢN', 'Trần Quang Minh'])}`,
  })),
  {
    file: '18_Ho-so-quyet-toan-G09.pdf', docType: 'CLOSE_OUT', step: '5.1', folder: 'Thanh quyết toán', number: 'QTHĐ-G09', issuedOn: '2025-10-20', issuer: OWNER_SHORT,
    title: 'Hồ sơ quyết toán hợp đồng thi công gói G09', fields: { contractNumber: CONTRACT, settledValue: String(SETTLED), debt: String(KEPT) },
    html: minutes('BIÊN BẢN NGHIỆM THU HOÀN THÀNH VÀ QUYẾT TOÁN HỢP ĐỒNG', '2025-10-20', 'trụ sở Chủ đầu tư', [PARTY_A, PARTY_S, PARTY_B],
      `<p><b>1. Nghiệm thu hoàn thành:</b> 92 căn nhà liền kề đã thi công xong, nghiệm thu hoàn thành ngày 29/8/2025, đưa vào sử dụng từ ngày 01/9/2025.</p>
       ${table(['Nội dung', 'Giá trị (đồng)'], [['Giá trị hợp đồng', money(VALUE)], ['Giá trị quyết toán hợp đồng', money(SETTLED)], ['Đã tạm ứng', money(ADVANCE)], ['Đã thanh toán 4 đợt', money(CLAIMS.reduce((s, c) => s + c.paid, 0))], ['Còn phải thanh toán (tiền giữ lại bảo hành)', money(KEPT)]])}
       <p><b>2. Kết luận:</b> hai bên thống nhất giá trị quyết toán hợp đồng ${money(SETTLED)} đồng. Tiền giữ lại ${money(KEPT)} đồng được thanh toán sau khi nghiệm thu hoàn thành bảo hành.</p>`,
      [['ĐẠI DIỆN CHỦ ĐẦU TƯ', 'Trần Quang Minh'], ['NHÀ THẦU', 'Lê Văn Hùng']]),
  },
  {
    file: '19_BB-xac-dinh-thoi-gian-bao-hanh-G09.pdf', docType: 'WARRANTY', step: '6.1', folder: 'Quản lý chất lượng', number: 'BB-BH-01/G09', issuedOn: '2025-10-25', issuer: OWNER_SHORT,
    title: 'Biên bản xác định thời gian bảo hành', fields: { contractNumber: CONTRACT, startsOn: '2025-09-01', endsOn: '2026-09-01', conclusions: 'Bảo hành 12 tháng từ 01/9/2025 đến 01/9/2026; bảo đảm bảo hành bằng tiền giữ lại 5 %' },
    html: minutes('BIÊN BẢN XÁC ĐỊNH THỜI GIAN BẢO HÀNH', '2025-10-25', 'trụ sở Chủ đầu tư', [PARTY_A, PARTY_B],
      `<p>Căn cứ Điều 28 Nghị định số 06/2021/NĐ-CP và Điều 7 Hợp đồng số ${CONTRACT}, hai bên thống nhất:</p>
       ${table(['Nội dung', 'Thống nhất'], [['Ngày nghiệm thu hoàn thành', '29/8/2025'], ['Thời gian bảo hành', '12 tháng'], ['Bắt đầu', '01/9/2025'], ['Kết thúc', '01/9/2026'], ['Bảo đảm bảo hành', `Giữ lại ${money(KEPT)} đồng (5 %)`]])}
       <p>Trong thời gian bảo hành, Bên B có trách nhiệm khắc phục hư hỏng trong vòng 15 ngày kể từ khi nhận được yêu cầu.</p>`,
      [['ĐẠI DIỆN CHỦ ĐẦU TƯ', 'Nguyễn Thành Nam'], ['NHÀ THẦU', 'Lê Văn Hùng']]),
  },
  {
    file: '20_BB-kiem-tra-yeu-cau-bao-hanh-G09.pdf', docType: 'WARRANTY', step: '6.2', folder: 'Quản lý chất lượng', number: 'BB-BH-02/G09', issuedOn: '2026-03-12', issuer: OWNER_SHORT,
    title: 'Biên bản kiểm tra và yêu cầu bảo hành', fields: { contractNumber: CONTRACT, conclusions: 'Thấm trần vệ sinh tầng 3 tại 3 căn LK1-04, LK2-07, LK3-11; yêu cầu khắc phục trước 15/4/2026' },
    html: minutes('BIÊN BẢN KIỂM TRA ĐỊNH KỲ VÀ YÊU CẦU BẢO HÀNH', '2026-03-12', 'khu nhà liền kề LK1–LK4', [PARTY_A, PARTY_B],
      table(['Vị trí', 'Hiện trạng', 'Yêu cầu'], [['Căn LK1-04', 'Thấm trần vệ sinh tầng 3', 'Chống thấm lại sàn vệ sinh'], ['Căn LK2-07', 'Thấm trần vệ sinh tầng 3', 'Chống thấm lại sàn vệ sinh'], ['Căn LK3-11', 'Nứt chân tường ban công', 'Xử lý vết nứt, sơn lại']]) +
      '<p><b>Kết luận:</b> Bên B khắc phục xong trước ngày 15/4/2026 và báo Bên A kiểm tra.</p>', [['ĐẠI DIỆN CHỦ ĐẦU TƯ', 'Nguyễn Thành Nam'], ['NHÀ THẦU', 'Lê Văn Hùng']]),
  },
  {
    file: '21_BB-nghiem-thu-sau-bao-hanh-G09.pdf', docType: 'WARRANTY', step: '6.3', folder: 'Quản lý chất lượng', number: 'BB-BH-03/G09', issuedOn: '2026-09-08', issuer: OWNER_SHORT,
    title: 'Biên bản nghiệm thu hoàn thành bảo hành', fields: { contractNumber: CONTRACT, endsOn: '2026-09-01', conclusions: 'Đã khắc phục xong các hư hỏng; hết thời gian bảo hành; đồng ý hoàn trả tiền giữ lại' },
    html: minutes('BIÊN BẢN NGHIỆM THU HOÀN THÀNH BẢO HÀNH', '2026-09-08', 'khu nhà liền kề LK1–LK4', [PARTY_A, PARTY_S, PARTY_B],
      `<p>Các hư hỏng nêu tại Biên bản số BB-BH-02/G09 ngày 12/3/2026 đã được khắc phục xong ngày 10/4/2026. Kiểm tra lần cuối không phát hiện hư hỏng mới.</p>
       <p><b>Kết luận:</b> xác nhận Bên B hoàn thành nghĩa vụ bảo hành, thời gian bảo hành kết thúc ngày 01/9/2026. Đồng ý hoàn trả tiền giữ lại ${money(KEPT)} đồng.</p>`,
      [['ĐẠI DIỆN CHỦ ĐẦU TƯ', 'Nguyễn Thành Nam'], ['TƯ VẤN GIÁM SÁT', 'Phạm Đức Long'], ['NHÀ THẦU', 'Lê Văn Hùng']]),
  },
  {
    file: '22_QD-phe-duyet-quyet-toan-G09.pdf', docType: 'SETTLEMENT', step: '7.1', folder: 'Thanh quyết toán', number: '205/2026/QĐ-DAM', issuedOn: '2026-10-06', issuer: OWNER_SHORT,
    title: 'Quyết định phê duyệt quyết toán hợp đồng gói G09', fields: { contractNumber: CONTRACT, settledValue: String(SETTLED), debt: String(KEPT) },
    html: decision('205/2026/QĐ-DAM', '2026-10-06', `Về việc phê duyệt quyết toán hợp đồng ${LOT_NAME}`, [...LAW.slice(0, 1), LAW[2], `Hồ sơ quyết toán hợp đồng số ${CONTRACT} ngày 20/10/2025`, 'Biên bản nghiệm thu hoàn thành bảo hành số BB-BH-03/G09 ngày 08/9/2026', 'Báo cáo thẩm tra quyết toán của Phòng Tài chính kế toán ngày 30/9/2026'], [
      `Phê duyệt quyết toán Hợp đồng số ${CONTRACT} với ${CONTRACTOR}:` + table(['Nội dung', 'Giá trị (đồng)'], [['Giá trị hợp đồng', money(VALUE)], ['Giá trị quyết toán được duyệt', money(SETTLED)], ['Đã thanh toán (gồm tạm ứng)', money(SETTLED - KEPT)], ['Còn phải thanh toán', money(KEPT)]]),
      `Phòng Tài chính kế toán thanh toán số tiền còn lại ${money(KEPT)} đồng cho nhà thầu và tất toán hợp đồng.`, 'Quyết định có hiệu lực kể từ ngày ký.',
    ]),
  },
];

/** Papers that belong to no folder: the reader puts them in the trash. */
export const STRAYS = [
  { file: '90_Thuc-don-tiec-tat-nien.pdf', html: '<h1>THỰC ĐƠN TIỆC TẤT NIÊN</h1><p>Súp hải sản · Gà hấp lá chanh · Bò lúc lắc · Cơm chiên Dương Châu · Lẩu nấm · Trái cây theo mùa.</p><p>Nhà hàng Hoa Sen – 120 khách – 18 giờ 30 thứ Sáu.</p>' },
  { file: '91_Quang-cao-may-loc-nuoc.pdf', html: '<h1>KHUYẾN MÃI MÁY LỌC NƯỚC</h1><p>Giảm 30 % dòng máy lọc nước RO 10 lõi, tặng kèm bộ lõi thay thế. Liên hệ hotline để được tư vấn.</p>' },
];
