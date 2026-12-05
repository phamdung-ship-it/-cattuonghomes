// A brand-new project for testers to build by hand: «Hồng Lĩnh Garden», created from the Đại Hưng Phát template, whose
// lot G01 runs from the decision approving it to the first payment in 2026, plus three papers of its legal track.
// Unlike «Dự án mẫu» nothing is preloaded: the tester files these one by one. Every party is fictitious.

export const NEW_DIR = 'new';
export const NEW_LOT = 'G01';
export const NEW_CONTRACT = '05/2026/HĐTC-G01';
const OWNER = 'CÔNG TY CỔ PHẦN ĐẦU TƯ HỒNG LĨNH';
const OWNER_SHORT = 'Chủ đầu tư Hồng Lĩnh Garden';
const PROVINCE = 'ỦY BAN NHÂN DÂN TỈNH MINH HỌA';
const CONTRACTOR = 'Công ty CP Xây dựng Trường Sơn Minh Họa';
const BANK = 'Ngân hàng TMCP Minh Họa – Chi nhánh Hồng Lĩnh';
const SUPERVISOR = 'Công ty CP Tư vấn giám sát Lam Hồng';
const PROJECT = 'Khu nhà ở xã hội Hồng Lĩnh Garden';
const LOT_NAME = 'Gói thầu G01: Thi công xây dựng nhà ở xã hội khu OXH-01';
const VALUE = 128_600_000_000;
const ADVANCE = 19_290_000_000;
const BOND = 3_858_000_000;
const CLAIM = { done: 21_400_000_000, recovered: 3_210_000_000, kept: 1_070_000_000, accepted: '2026-09-15', on: '2026-09-25', scope: 'Cọc khoan nhồi, đài móng và tầng hầm tòa CT-01' };
const PAID = CLAIM.done - CLAIM.recovered - CLAIM.kept;

const money = (n) => Number(n).toLocaleString('vi-VN');
const vn = (iso) => { const [y, m, d] = iso.split('-'); return `ngày ${d} tháng ${m} năm ${y}`; };
const dmy = (iso) => iso.split('-').reverse().join('/');
const sign = (...who) => `<table class="sig"><tr>${who.map(([role, name]) => `<td><b>${role}</b><i>(Ký, ghi rõ họ tên, đóng dấu)</i><span class="seal">Đã ký</span><b>${name}</b></td>`).join('')}</tr></table>`;
const table = (head, rows) => `<table class="t"><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c, i) => `<td${i ? ' class="r"' : ''}>${c}</td>`).join('')}</tr>`).join('')}</table>`;
const nation = (on) => `<b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br><u>Độc lập – Tự do – Hạnh phúc</u><br><i>Hà Tĩnh, ${vn(on)}</i>`;
const head = (org, number, on) => `<div class="head"><div><b>${org}</b><br>Số: ${number}</div><div>${nation(on)}</div></div>`;
const decision = (number, on, about, bases, articles) => `${head(OWNER, number, on)}<h1>QUYẾT ĐỊNH</h1><h2>${about}</h2><p class="c"><b>TỔNG GIÁM ĐỐC ${OWNER}</b></p>
  ${bases.map((b) => `<p><i>Căn cứ ${b};</i></p>`).join('')}<p class="c"><b>QUYẾT ĐỊNH:</b></p>${articles.map((a, i) => `<p><b>Điều ${i + 1}.</b> ${a}</p>`).join('')}${sign(['TỔNG GIÁM ĐỐC', 'Nguyễn Hữu Phúc'])}`;
const minutes = (title, on, parties, body, signers) => `<div class="head"><div><b>${PROJECT.toUpperCase()}</b><br>${LOT_NAME}</div><div>${nation(on)}</div></div>
  <h1>${title}</h1><p>Hôm nay, ${vn(on)}, chúng tôi gồm:</p>${parties.map(([who, rep]) => `<p><b>${who}</b><br>Đại diện: ${rep}</p>`).join('')}${body}${sign(...signers)}`;
const LAW = ['Luật Xây dựng số 50/2014/QH13 được sửa đổi, bổ sung bởi Luật số 62/2020/QH14', 'Luật Đấu thầu số 22/2023/QH15 và Nghị định số 24/2024/NĐ-CP'];
const PARTY_A = [`Chủ đầu tư: ${OWNER}`, 'Ông Nguyễn Hữu Phúc – Tổng Giám đốc'];
const PARTY_B = [`Nhà thầu: ${CONTRACTOR.toUpperCase()}`, 'Ông Đặng Văn Sơn – Giám đốc'];
const PARTY_S = [`Tư vấn giám sát: ${SUPERVISOR.toUpperCase()}`, 'Bà Lê Thị Hồng – Trưởng đoàn giám sát'];

/** Lot G01, in the order to file it: as many steps as a new lot reaches in its first months. */
export const NEW_DOCS = [
  {
    file: 'HL-01_QD-phe-duyet-KHLCNT-G01.pdf', docType: 'SELECTION_PLAN', step: '1.1', folder: 'Pháp lý nội bộ', number: '18/2026/QĐ-HL', issuedOn: '2026-02-09', issuer: OWNER_SHORT,
    title: 'Quyết định phê duyệt kế hoạch lựa chọn nhà thầu gói G01',
    fields: { lotPrice: '131200000000', method: 'Đấu thầu rộng rãi trong nước, qua mạng', selectionStart: 'Tháng 2/2026', contractTime: '900 ngày', contractType: 'Hợp đồng theo đơn giá cố định' },
    html: decision('18/2026/QĐ-HL', '2026-02-09', `Về việc phê duyệt kế hoạch lựa chọn nhà thầu ${LOT_NAME}`, [...LAW, 'Tờ trình số 06/TTr-QLDA ngày 02/02/2026 của Phòng Quản lý dự án'], [
      `Phê duyệt kế hoạch lựa chọn nhà thầu ${LOT_NAME} thuộc dự án ${PROJECT}:` + table(['Nội dung', 'Phê duyệt'], [['Giá gói thầu', `${money(131_200_000_000)} đồng`], ['Hình thức lựa chọn', 'Đấu thầu rộng rãi trong nước, qua mạng'], ['Thời gian bắt đầu', 'Tháng 2/2026'], ['Loại hợp đồng', 'Đơn giá cố định'], ['Thời gian thực hiện', '900 ngày']]),
      'Quyết định có hiệu lực kể từ ngày ký.',
    ]),
  },
  {
    file: 'HL-02_QD-phe-duyet-HSMT-G01.pdf', docType: 'TENDER', step: '1.2', folder: 'Hồ sơ yêu cầu', number: '24/2026/QĐ-HL', issuedOn: '2026-02-20', issuer: OWNER_SHORT,
    title: 'Quyết định phê duyệt hồ sơ mời thầu gói G01', fields: {},
    html: decision('24/2026/QĐ-HL', '2026-02-20', `Về việc phê duyệt hồ sơ mời thầu ${LOT_NAME}`, [...LAW, 'Quyết định số 18/2026/QĐ-HL ngày 09/02/2026'], [
      `Phê duyệt hồ sơ mời thầu ${LOT_NAME}; phát hành ngày 23/02/2026, đóng thầu 09 giờ 00 ngày 16/03/2026; bảo đảm dự thầu 1.300.000.000 đồng.`, 'Quyết định có hiệu lực kể từ ngày ký.',
    ]),
  },
  {
    file: 'HL-03_BB-mo-thau-G01.pdf', docType: 'TENDER', step: '1.3', folder: 'Hồ sơ đề xuất', number: 'BB-MT-G01', issuedOn: '2026-03-16', issuer: 'Tổ chuyên gia đấu thầu',
    title: 'Biên bản mở thầu gói G01', fields: { bidders: `${CONTRACTOR}: 128.600.000.000; Công ty CP Xây lắp Hoành Sơn: 129.950.000.000` },
    html: minutes('BIÊN BẢN MỞ THẦU', '2026-03-16', [[`Bên mời thầu: ${OWNER}`, 'Tổ chuyên gia đấu thầu']],
      table(['Nhà thầu', 'Giá dự thầu (đồng)', 'Bảo đảm dự thầu'], [[CONTRACTOR, money(VALUE), '1.300.000.000'], ['Công ty CP Xây lắp Hoành Sơn', money(129_950_000_000), '1.300.000.000']]), [['Tổ trưởng tổ chuyên gia', 'Trần Văn Lực']]),
  },
  {
    file: 'HL-04_QD-trung-thau-G01.pdf', docType: 'AWARD', step: '1.4', folder: 'Pháp lý nội bộ', number: '41/2026/QĐ-HL', issuedOn: '2026-03-31', issuer: OWNER_SHORT,
    title: 'Quyết định phê duyệt kết quả lựa chọn nhà thầu gói G01', fields: { contractor: CONTRACTOR, awardPrice: String(VALUE), contractTime: '900 ngày' },
    html: decision('41/2026/QĐ-HL', '2026-03-31', `Về việc phê duyệt kết quả lựa chọn nhà thầu ${LOT_NAME}`, [...LAW, 'Báo cáo đánh giá hồ sơ dự thầu ngày 25/3/2026'], [
      `Nhà thầu trúng thầu: ${CONTRACTOR}; giá trúng thầu ${money(VALUE)} đồng (gồm thuế GTGT); hợp đồng đơn giá cố định; thời gian thực hiện 900 ngày.`, 'Quyết định có hiệu lực kể từ ngày ký.',
    ]),
  },
  {
    file: 'HL-05_Hop-dong-thi-cong-G01.pdf', docType: 'CONTRACT', step: '2.1', folder: 'Hợp đồng và phụ lục', number: NEW_CONTRACT, issuedOn: '2026-04-08', issuer: CONTRACTOR,
    title: 'Hợp đồng thi công xây dựng nhà ở xã hội khu OXH-01',
    fields: { contractor: CONTRACTOR, value: String(VALUE), isAppendix: 'không', priceType: 'Đơn giá cố định', advanceRate: '15', retentionRate: '5', paymentTerms: 'Thanh toán theo khối lượng nghiệm thu từng đợt; thu hồi tạm ứng 15 % mỗi đợt; giữ lại 5 % bảo hành', startsOn: '2026-04-15', endsOn: '2028-09-30', latePenalty: '0,1 % giá trị phần chậm mỗi ngày, tối đa 12 % giá trị hợp đồng', warranty: '24 tháng kể từ ngày nghiệm thu hoàn thành' },
    html: `<div class="head"><div></div><div>${nation('2026-04-08')}</div></div><h1>HỢP ĐỒNG THI CÔNG XÂY DỰNG</h1><h2>Số: ${NEW_CONTRACT}<br>${LOT_NAME}</h2>
      <p><i>Căn cứ Quyết định số 41/2026/QĐ-HL ngày 31/3/2026 phê duyệt kết quả lựa chọn nhà thầu;</i></p>
      <p><b>${PARTY_A[0]}</b> (Bên A) – ${PARTY_A[1]}</p><p><b>${PARTY_B[0]}</b> (Bên B) – ${PARTY_B[1]}</p>
      <p><b>Điều 1.</b> Bên B thi công xây dựng tòa CT-01 và CT-02 khu OXH-01 theo thiết kế bản vẽ thi công được duyệt.</p>
      <p><b>Điều 2. Giá hợp đồng:</b> ${money(VALUE)} đồng (gồm thuế GTGT), đơn giá cố định.</p>
      <p><b>Điều 3. Thời gian:</b> từ 15/4/2026 đến 30/9/2028.</p>
      <p><b>Điều 4. Tạm ứng:</b> 15 % giá hợp đồng (${money(ADVANCE)} đồng) sau khi có bảo lãnh tạm ứng.</p>
      <p><b>Điều 5. Thanh toán:</b> theo khối lượng nghiệm thu; mỗi đợt thu hồi 15 % tạm ứng, giữ lại 5 % bảo hành.</p>
      <p><b>Điều 6. Bảo đảm thực hiện:</b> 3 % giá hợp đồng (${money(BOND)} đồng).</p>
      ${sign(['ĐẠI DIỆN BÊN A', 'Nguyễn Hữu Phúc'], ['ĐẠI DIỆN BÊN B', 'Đặng Văn Sơn'])}`,
  },
  {
    file: 'HL-06_Bao-lanh-thuc-hien-HD-G01.pdf', docType: 'BOND', step: '2.2', folder: 'Hợp đồng và phụ lục', number: 'BL-0426-0731', issuedOn: '2026-04-10', issuer: BANK,
    title: 'Thư bảo lãnh thực hiện hợp đồng', fields: { bondKind: 'Bảo lãnh thực hiện hợp đồng', amount: String(BOND), contractor: BANK, expiresOn: '2028-10-31', contractNumber: NEW_CONTRACT },
    html: `${head(BANK.toUpperCase(), 'BL-0426-0731', '2026-04-10')}<h1>THƯ BẢO LÃNH THỰC HIỆN HỢP ĐỒNG</h1><p>Kính gửi: ${OWNER}</p>
      <p>${BANK} bảo lãnh không hủy ngang cho ${CONTRACTOR} thực hiện Hợp đồng số ${NEW_CONTRACT} với số tiền <b>${money(BOND)} đồng</b>, hiệu lực đến hết ngày <b>31/10/2028</b>.</p>${sign(['ĐẠI DIỆN NGÂN HÀNG', 'Võ Thị Mai'])}`,
  },
  {
    file: 'HL-07_Bao-lanh-tam-ung-G01.pdf', docType: 'BOND', step: '3.1', folder: 'Hợp đồng và phụ lục', number: 'BL-0426-0812', issuedOn: '2026-04-15', issuer: BANK,
    title: 'Thư bảo lãnh tiền tạm ứng', fields: { bondKind: 'Bảo lãnh tạm ứng', amount: String(ADVANCE), contractor: BANK, expiresOn: '2027-12-31', contractNumber: NEW_CONTRACT },
    html: `${head(BANK.toUpperCase(), 'BL-0426-0812', '2026-04-15')}<h1>THƯ BẢO LÃNH TIỀN TẠM ỨNG</h1><p>Kính gửi: ${OWNER}</p>
      <p>${BANK} cam kết hoàn trả tối đa <b>${money(ADVANCE)} đồng</b> tiền tạm ứng của Hợp đồng số ${NEW_CONTRACT}; giá trị giảm dần theo số đã thu hồi; hiệu lực đến hết ngày <b>31/12/2027</b>.</p>${sign(['ĐẠI DIỆN NGÂN HÀNG', 'Võ Thị Mai'])}`,
  },
  {
    file: 'HL-08_Ho-so-tam-ung-G01.pdf', docType: 'PAYMENT', step: '3.2', folder: 'Thanh quyết toán', number: 'ĐNTƯ-01/G01', issuedOn: '2026-04-20', issuer: CONTRACTOR,
    title: 'Giấy đề nghị tạm ứng và ủy nhiệm chi', fields: { contractNumber: NEW_CONTRACT, period: 'Tạm ứng', value: String(ADVANCE), amount: String(ADVANCE), paidOn: '2026-04-24' },
    html: `${head(CONTRACTOR.toUpperCase(), 'ĐNTƯ-01/G01', '2026-04-20')}<h1>GIẤY ĐỀ NGHỊ TẠM ỨNG</h1><p>Kính gửi: ${OWNER}</p>
      <p>Căn cứ Điều 4 Hợp đồng số ${NEW_CONTRACT} và Thư bảo lãnh tạm ứng số BL-0426-0812, đề nghị tạm ứng <b>${money(ADVANCE)} đồng</b> (15 % giá hợp đồng).</p>${sign(['GIÁM ĐỐC', 'Đặng Văn Sơn'])}
      <div class="page"></div><h1>ỦY NHIỆM CHI</h1><p>Ngày 24/04/2026. Đơn vị nhận: ${CONTRACTOR}. Số tiền: <b>${money(ADVANCE)} đồng</b>. Nội dung: Tạm ứng Hợp đồng ${NEW_CONTRACT}.</p>${sign(['KẾ TOÁN TRƯỞNG', 'Phan Thị Thu'], ['CHỦ TÀI KHOẢN', 'Nguyễn Hữu Phúc'])}`,
  },
  {
    file: 'HL-09_BB-nghiem-thu-KL-dot-1-G01.pdf', docType: 'ACCEPTANCE', step: '4.1', folder: 'Quản lý chất lượng', number: 'BBNT-KL-01/G01', issuedOn: CLAIM.accepted, issuer: SUPERVISOR,
    title: 'Biên bản nghiệm thu khối lượng hoàn thành đợt 1', fields: { period: '1', conclusions: `Đồng ý nghiệm thu khối lượng đợt 1: ${CLAIM.scope}; giá trị ${money(CLAIM.done)} đồng` },
    html: minutes('BIÊN BẢN NGHIỆM THU KHỐI LƯỢNG HOÀN THÀNH<br>ĐỢT 1', CLAIM.accepted, [PARTY_A, PARTY_S, PARTY_B],
      `<p><b>Đối tượng:</b> ${CLAIM.scope}.</p><p><b>Căn cứ:</b> Hợp đồng số ${NEW_CONTRACT}; bản vẽ thi công được duyệt; nhật ký thi công.</p>
       ${table(['Nội dung', 'Giá trị (đồng)'], [['Giá trị khối lượng hoàn thành đợt 1', money(CLAIM.done)]])}<p><b>Kết luận:</b> chấp thuận nghiệm thu, đủ điều kiện lập hồ sơ thanh toán đợt 1.</p>`,
      [['CHỦ ĐẦU TƯ', 'Nguyễn Hữu Phúc'], ['TƯ VẤN GIÁM SÁT', 'Lê Thị Hồng'], ['NHÀ THẦU', 'Đặng Văn Sơn']]),
  },
  {
    file: 'HL-10_Ho-so-thanh-toan-dot-1-G01.pdf', docType: 'PAYMENT', step: '4.2', folder: 'Thanh quyết toán', number: 'ĐNTT-01/G01', issuedOn: CLAIM.on, issuer: CONTRACTOR,
    title: 'Hồ sơ thanh toán đợt 1', fields: { contractNumber: NEW_CONTRACT, period: '1', value: String(CLAIM.done), amount: String(PAID), paidOn: CLAIM.on },
    html: `<div class="head"><div><b>${OWNER}</b></div><div>Mẫu số 03.a/TT</div></div><h1>BẢNG XÁC ĐỊNH GIÁ TRỊ KHỐI LƯỢNG HOÀN THÀNH</h1><h2>Đợt 1 – Hợp đồng số ${NEW_CONTRACT}</h2>
      <p>Căn cứ Biên bản nghiệm thu số BBNT-KL-01/G01 ngày ${dmy(CLAIM.accepted)}.</p>
      ${table(['Nội dung', 'Giá trị (đồng)'], [['Giá trị khối lượng hoàn thành đợt 1', money(CLAIM.done)], ['Thu hồi tạm ứng (15 %)', money(CLAIM.recovered)], ['Giữ lại bảo hành (5 %)', money(CLAIM.kept)], ['Đề nghị thanh toán đợt 1', money(PAID)]])}
      ${sign(['CHỦ ĐẦU TƯ', 'Nguyễn Hữu Phúc'], ['NHÀ THẦU', 'Đặng Văn Sơn'])}`,
  },
];

/** The project's own legal papers, filed to fixed folders of the standard tree; `as` is the seat that confirms each. */
export const NEW_LEGAL = [
  {
    file: 'HL-P1_Chap-thuan-chu-truong-dau-tu.pdf', as: 'pmo.phaply', docType: 'STATE_DOC', folderCode: '01.1.09', number: '612/QĐ-UBND', issuedOn: '2025-11-20', issuer: PROVINCE,
    title: 'Quyết định chấp thuận chủ trương đầu tư', fields: { authority: PROVINCE, approves: 'Chấp thuận chủ trương đầu tư dự án Khu nhà ở xã hội Hồng Lĩnh Garden, quy mô 1.240 căn, tiến độ 50 tháng' },
    html: `${head(PROVINCE, '612/QĐ-UBND', '2025-11-20')}<h1>QUYẾT ĐỊNH</h1><h2>Chấp thuận chủ trương đầu tư đồng thời chấp thuận nhà đầu tư</h2><p>Chấp thuận chủ trương đầu tư dự án ${PROJECT}; nhà đầu tư ${OWNER}; quy mô 1.240 căn nhà ở xã hội và hạ tầng kỹ thuật; diện tích 9,8 ha; tiến độ 50 tháng.</p>${sign('TM. ỦY BAN NHÂN DÂN<br>CHỦ TỊCH', 'Hoàng Văn Tâm')}`,
  },
  {
    file: 'HL-P2_QD-quy-hoach-1-500.pdf', as: 'pmo.thietke', docType: 'PLANNING', folderCode: '01.1.04', number: '845/QĐ-UBND', issuedOn: '2025-12-18', issuer: PROVINCE,
    title: 'Quyết định phê duyệt quy hoạch chi tiết tỷ lệ 1/500', fields: { authority: PROVINCE, landLots: 'OXH-01, OXH-02 (nhà ở xã hội); HT (hạ tầng); CX (cây xanh)' },
    html: `${head(PROVINCE, '845/QĐ-UBND', '2025-12-18')}<h1>QUYẾT ĐỊNH</h1><h2>Phê duyệt quy hoạch chi tiết tỷ lệ 1/500 ${PROJECT}</h2>${table(['Ký hiệu lô', 'Chức năng', 'Diện tích (m²)'], [['OXH-01', 'Nhà ở xã hội', '24.600'], ['OXH-02', 'Nhà ở xã hội', '19.300'], ['HT', 'Hạ tầng kỹ thuật', '31.500'], ['CX', 'Cây xanh', '22.600']])}${sign('TM. ỦY BAN NHÂN DÂN<br>PHÓ CHỦ TỊCH', 'Lê Minh Quân')}`,
  },
  {
    file: 'HL-P3_Giay-phep-xay-dung.pdf', as: 'pmo.phaply', docType: 'STATE_DOC', folderCode: '01.2.04', number: '17/GPXD', issuedOn: '2026-03-05', issuer: 'Sở Xây dựng tỉnh Minh Họa',
    title: 'Giấy phép xây dựng', fields: { authority: 'Sở Xây dựng tỉnh Minh Họa', approves: 'Cấp phép xây dựng tòa CT-01 và CT-02 khu OXH-01 (18 tầng)' },
    html: `${head('SỞ XÂY DỰNG TỈNH MINH HỌA', '17/GPXD', '2026-03-05')}<h1>GIẤY PHÉP XÂY DỰNG</h1><p>Cấp cho ${OWNER} được xây dựng tòa CT-01 và CT-02 khu OXH-01, 18 tầng, thuộc ${PROJECT}, theo hồ sơ thiết kế đã được thẩm định.</p>${sign('GIÁM ĐỐC', 'Trịnh Quốc Bảo')}`,
  },
];

export const NEW_STRAYS = [
  { file: 'HL-99_Bao-gia-van-phong-pham.pdf', html: '<h1>BÁO GIÁ VĂN PHÒNG PHẨM</h1><p>Giấy A4 Double A: 78.000 đ/ram · Bút bi Thiên Long: 4.500 đ/cây · Kẹp tài liệu: 25.000 đ/hộp. Giao hàng miễn phí nội thành.</p>' },
];
