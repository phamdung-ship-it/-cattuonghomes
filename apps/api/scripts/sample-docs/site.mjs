// The papers sample-site.mjs attaches to drawings, acceptances and the first dossier folders of «Dự án mẫu».
// A blank page there looked like a broken viewer, so each one now reads as the paper its name promises.
// Every party is fictitious.

export const SITE = 'site';
const OWNER = 'CÔNG TY CỔ PHẦN ĐẦU TƯ DỰ ÁN MẪU';
const PROJECT = 'Dự án mẫu – Khu nhà ở xã hội và nhà liền kề';
const SUPERVISOR = 'Công ty TNHH Tư vấn giám sát Sông Hồng';
const DESIGNER = 'Công ty CP Tư vấn Thiết kế Kiến Việt';
const CONTRACTOR = { G03: 'Công ty CP Xây dựng Hồng Hà Minh Họa', G05: 'Công ty CP Xây dựng Đông Á Minh Họa', G07: 'Công ty CP Hạ tầng Bắc Việt Minh Họa' };
const LOTS = { G03: 'Gói G03: Nhà ở xã hội khu OXH-03', G05: 'Gói G05: Trung tâm thương mại', G07: 'Gói G07: Hạ tầng kỹ thuật và cảnh quan' };

const vn = (iso) => { const [y, m, d] = iso.split('-'); return `ngày ${d} tháng ${m} năm ${y}`; };
const nation = (place, on) => `<div><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br><u>Độc lập – Tự do – Hạnh phúc</u><br><i>${place}, ${vn(on)}</i></div>`;
const sign = (...who) => `<table class="sig"><tr>${who.map(([role, name]) => `<td><b>${role}</b><i>(Ký, ghi rõ họ tên, đóng dấu)</i><span class="seal">Đã ký</span><b>${name}</b></td>`).join('')}</tr></table>`;
const table = (head, rows) => `<table class="t"><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c, i) => `<td${i ? ' class="r"' : ''}>${c}</td>`).join('')}</tr>`).join('')}</table>`;
/** A letter or decision from `from`, numbered, with its subject and paragraphs. */
const paper = (from, number, on, kind, about, body, signer) => `
  <div class="head"><div><b>${from}</b><br>Số: ${number}</div>${nation('Bắc Ninh', on)}</div>
  <h1>${kind}</h1><h2>${about}</h2>${body.map((p) => (p.startsWith('<') ? p : `<p>${p}</p>`)).join('')}${sign(signer)}`;

/** A sheet with its title block; the plan is a schematic, enough to show it is a drawing. */
const sheet = (code, rev, name, discipline, lot, on) => ({
  file: `${code}_${rev}.pdf`, landscape: true,
  html: `<div class="dwg"><svg viewBox="0 0 1000 560" class="plan">
    <rect x="20" y="20" width="960" height="520" fill="none" stroke="#222" stroke-width="2"/>
    ${Array.from({ length: 9 }, (_, i) => `<line x1="${120 + i * 95}" y1="60" x2="${120 + i * 95}" y2="500" stroke="#999" stroke-dasharray="8 4"/><text x="${112 + i * 95}" y="52" font-size="14">${i + 1}</text>`).join('')}
    ${['A', 'B', 'C', 'D', 'E'].map((l, i) => `<line x1="90" y1="${100 + i * 95}" x2="900" y2="${100 + i * 95}" stroke="#999" stroke-dasharray="8 4"/><text x="70" y="${105 + i * 95}" font-size="14">${l}</text>`).join('')}
    ${Array.from({ length: 9 * 5 }, (_, k) => `<rect x="${110 + (k % 9) * 95}" y="${90 + Math.floor(k / 9) * 95}" width="20" height="20" fill="#555"/>`).join('')}
    <rect x="215" y="195" width="380" height="190" fill="none" stroke="#c0392b" stroke-width="2"/>
  </svg>
  <table class="tb"><tr><td rowspan="2"><b>${OWNER}</b><br>${PROJECT}<br>${LOTS[lot]}</td><td>Thiết kế: ${DESIGNER}</td><td>Bộ môn: ${discipline}</td></tr>
  <tr><td><b>${name}</b></td><td>Ký hiệu: <b>${code}</b> · Lần ${rev} · ${on.split('-').reverse().join('/')}</td></tr></table></div>`,
});

/** Minutes of accepting one piece of work, with the figures the inspection recorded. */
const acceptance = (file, lot, location, item, quantity, unit, on) => ({
  file,
  html: `<div class="head"><div><b>${PROJECT.toUpperCase()}</b><br>${LOTS[lot]}</div>${nation('Bắc Ninh', on)}</div>
  <h1>BIÊN BẢN NGHIỆM THU CÔNG VIỆC XÂY DỰNG</h1><h2>Số: ${file.replace('.pdf', '')}</h2>
  <p><b>1. Đối tượng nghiệm thu:</b> ${item} – vị trí ${location}.</p>
  <p><b>2. Thành phần trực tiếp nghiệm thu:</b></p>
  <p>– Tư vấn giám sát: ${SUPERVISOR}, ông Phạm Đức Long.<br>– Nhà thầu thi công: ${CONTRACTOR[lot]}, ông Nguyễn Văn Bình.</p>
  <p><b>3. Thời gian:</b> bắt đầu 08 giờ 00, kết thúc 10 giờ 30, ${vn(on)}, tại hiện trường.</p>
  <p><b>4. Căn cứ:</b> bản vẽ thi công được duyệt; TCVN 4453:1995; nhật ký thi công; kết quả thí nghiệm vật liệu.</p>
  <p><b>5. Đánh giá:</b></p>${table(['Công việc', 'Đơn vị', 'Khối lượng nghiệm thu', 'Kết quả'], [[item, unit, Number(quantity).toLocaleString('vi-VN'), 'Đạt']])}
  <p><b>6. Kết luận:</b> Đồng ý nghiệm thu, cho phép triển khai công việc tiếp theo.</p>
  ${sign(['Tư vấn giám sát', 'Phạm Đức Long'], ['Nhà thầu thi công', 'Nguyễn Văn Bình'])}`,
});

const DOSSIER = [
  ['01_Pháp lý nội bộ.pdf', () => paper(OWNER, '41/TTr-QLDA', '2023-06-12', 'TỜ TRÌNH', 'Về việc phê duyệt dự toán gói thầu G09', [
    'Kính gửi: Tổng Giám đốc Công ty.',
    'Phòng Quản lý dự án trình phê duyệt dự toán gói thầu G09 – Thi công xây dựng 92 căn nhà liền kề, giá trị 98.500.000.000 đồng (đã gồm thuế GTGT), lập trên cơ sở thiết kế bản vẽ thi công đã được thẩm định.',
    'Kính trình Tổng Giám đốc xem xét, phê duyệt.'], ['Trưởng phòng Quản lý dự án', 'Nguyễn Thị Lan'])],
  ['01-1-01_Giới thiệu, khảo sát địa điểm.pdf', () => paper('ỦY BAN NHÂN DÂN TỈNH BẮC NINH', '1820/UBND-XD', '2019-05-20', 'CÔNG VĂN', 'V/v giới thiệu địa điểm nghiên cứu lập dự án', [
    `Xét đề nghị của ${OWNER}, UBND tỉnh giới thiệu khu đất khoảng 18,6 ha tại xã Thụy Hòa, huyện Yên Phong để Công ty nghiên cứu, khảo sát, lập dự án khu nhà ở xã hội và nhà liền kề.`,
    'Công ty có trách nhiệm phối hợp với UBND huyện Yên Phong và các sở, ngành liên quan khảo sát hiện trạng, lập quy hoạch theo quy định.'], ['TM. Ủy ban nhân dân – KT. Chủ tịch', 'Lê Văn Thành'])],
  ['01-1-02_Lựa chọn nhà đầu tư.pdf', () => paper('ỦY BAN NHÂN DÂN TỈNH BẮC NINH', '512/QĐ-UBND', '2020-08-14', 'QUYẾT ĐỊNH', 'Về việc chấp thuận nhà đầu tư thực hiện dự án', [
    'Căn cứ Luật Đầu tư số 61/2020/QH14; Luật Nhà ở số 65/2014/QH13;',
    `<p><b>Điều 1.</b> Chấp thuận ${OWNER} là nhà đầu tư thực hiện ${PROJECT}, quy mô 18,6 ha, tổng vốn đầu tư dự kiến 3.862 tỷ đồng.</p>`,
    '<p><b>Điều 2.</b> Nhà đầu tư thực hiện dự án đúng tiến độ đã cam kết và các quy định hiện hành.</p>'], ['TM. Ủy ban nhân dân – Chủ tịch', 'Nguyễn Hương Giang'])],
  ['01-2-01_Phòng cháy chữa cháy.pdf', () => paper('CÔNG AN TỈNH BẮC NINH – PHÒNG CẢNH SÁT PCCC VÀ CNCH', '214/TD-PCCC', '2023-04-03', 'GIẤY CHỨNG NHẬN', 'Thẩm duyệt thiết kế về phòng cháy và chữa cháy', [
    'Chứng nhận hồ sơ thiết kế công trình Nhà ở xã hội khu OXH-01 đến OXH-03 thuộc dự án đã được thẩm duyệt về phòng cháy và chữa cháy.',
    'Chủ đầu tư có trách nhiệm thi công theo đúng thiết kế đã được thẩm duyệt và đề nghị kiểm tra nghiệm thu trước khi đưa công trình vào sử dụng.'], ['Trưởng phòng', 'Đại tá Trần Văn Hải'])],
  ['01-2-02_Thẩm tra, thẩm định thiết kế BVTC và dự .pdf', () => paper('SỞ XÂY DỰNG TỈNH BẮC NINH', '988/SXD-QLXD', '2023-05-22', 'THÔNG BÁO', 'Kết quả thẩm định thiết kế xây dựng triển khai sau thiết kế cơ sở', [
    'Hồ sơ thiết kế bản vẽ thi công và dự toán các hạng mục nhà liền kề, hạ tầng kỹ thuật đủ điều kiện để chủ đầu tư phê duyệt.',
    table(['Hạng mục', 'Dự toán đề nghị (đồng)', 'Dự toán thẩm định (đồng)'], [['Nhà liền kề 92 căn', '99.120.000.000', '98.500.000.000'], ['Hạ tầng kỹ thuật', '186.400.000.000', '184.950.000.000']])], ['KT. Giám đốc – Phó Giám đốc', 'Đỗ Minh Tuấn'])],
  ['01-3-01_Hồ sơ hoàn thành công trình.pdf', () => paper(OWNER, '07/BB-NTHT', '2025-11-20', 'BIÊN BẢN', 'Nghiệm thu hoàn thành hạng mục công trình đưa vào sử dụng', [
    'Hạng mục: 92 căn nhà liền kề (gói G09). Thành phần: chủ đầu tư, tư vấn giám sát, nhà thầu thi công, đơn vị thiết kế.',
    'Kết luận: hạng mục được thi công đúng thiết kế, đạt yêu cầu chất lượng; đồng ý nghiệm thu hoàn thành và đưa vào sử dụng.'], ['Đại diện chủ đầu tư', 'Trần Quang Minh'])],
  ['01-3-02_Bàn giao hạ tầng, bàn giao ban quản trị.pdf', () => paper(OWNER, '15/BB-BGHT', '2026-02-10', 'BIÊN BẢN', 'Bàn giao hạ tầng kỹ thuật cho địa phương quản lý', [
    'Bên giao: chủ đầu tư. Bên nhận: UBND huyện Yên Phong.',
    table(['Hạng mục bàn giao', 'Khối lượng'], [['Đường giao thông nội bộ', '4,2 km'], ['Hệ thống thoát nước mưa', '5,8 km'], ['Chiếu sáng công cộng', '186 cột']])], ['Đại diện bên giao', 'Trần Quang Minh'])],
  ['02-1_Quy hoạch 1-500.pdf', () => paper('ỦY BAN NHÂN DÂN HUYỆN YÊN PHONG', '233/QĐ-UBND', '2021-03-09', 'QUYẾT ĐỊNH', 'Phê duyệt quy hoạch chi tiết tỷ lệ 1/500', [
    `<p><b>Điều 1.</b> Phê duyệt quy hoạch chi tiết tỷ lệ 1/500 ${PROJECT} với các chỉ tiêu:</p>`,
    table(['Chỉ tiêu', 'Giá trị'], [['Diện tích khu đất', '186.000 m²'], ['Mật độ xây dựng', '38%'], ['Tầng cao tối đa', '15 tầng'], ['Dân số dự kiến', '5.200 người']]),
    '<p><b>Điều 2.</b> Quyết định có hiệu lực kể từ ngày ký.</p>'], ['TM. Ủy ban nhân dân – Chủ tịch', 'Vũ Đức Hạnh'])],
  ['02-2_Báo cáo khảo sát địa hình, địa chất.pdf', () => paper('CÔNG TY CP KHẢO SÁT ĐỊA KỸ THUẬT MINH HỌA', '19/BC-KS', '2022-09-30', 'BÁO CÁO', 'Kết quả khảo sát địa chất công trình', [
    'Đã khoan 24 hố khoan, sâu trung bình 45 m. Địa tầng khu vực gồm các lớp sau:',
    table(['Lớp', 'Mô tả', 'Bề dày (m)', 'Sức chịu tải (kG/cm²)'], [['1', 'Đất lấp', '1,2', '–'], ['2', 'Sét pha dẻo mềm', '6,5', '0,9'], ['3', 'Cát hạt trung chặt vừa', '12,0', '2,1'], ['4', 'Cuội sỏi lẫn cát', '> 15', '4,5']]),
    'Kiến nghị: dùng cọc khoan nhồi, mũi cọc đặt vào lớp 4.'], ['Giám đốc', 'Hoàng Văn Nam'])],
  ['03-1_Văn bản hội đồng, thông báo, niêm yết.pdf', () => paper('ỦY BAN NHÂN DÂN XÃ THỤY HÒA', '45/TB-UBND', '2021-06-15', 'THÔNG BÁO', 'Niêm yết công khai dự thảo phương án bồi thường, hỗ trợ', [
    'UBND xã niêm yết công khai dự thảo phương án bồi thường, hỗ trợ, tái định cư của dự án tại trụ sở UBND xã và nhà văn hóa các thôn trong thời gian 20 ngày.',
    'Các hộ gia đình, cá nhân có ý kiến gửi về Hội đồng bồi thường huyện trước ngày 05/7/2021.'], ['TM. Ủy ban nhân dân – Chủ tịch', 'Nguyễn Văn Tâm'])],
  ['03-2_Phương án được duyệt, bảng áp giá.pdf', () => paper('ỦY BAN NHÂN DÂN HUYỆN YÊN PHONG', '611/QĐ-UBND', '2021-08-02', 'QUYẾT ĐỊNH', 'Phê duyệt phương án bồi thường, hỗ trợ, tái định cư', [
    table(['Nội dung', 'Số hộ', 'Diện tích (m²)', 'Kinh phí (đồng)'], [['Đất nông nghiệp', '312', '171.400', '58.276.000.000'], ['Hỗ trợ chuyển đổi nghề', '312', '–', '25.710.000.000'], ['Tài sản, cây cối', '96', '–', '3.140.000.000']]),
    'Tổng kinh phí: 87.126.000.000 đồng.'], ['TM. Ủy ban nhân dân – Chủ tịch', 'Vũ Đức Hạnh'])],
  ['06-1_Văn bản đến.pdf', () => paper('SỞ XÂY DỰNG TỈNH BẮC NINH', '1402/SXD-QLN', '2026-10-06', 'CÔNG VĂN', 'V/v báo cáo tình hình triển khai dự án nhà ở xã hội quý III/2026', [
    `Kính gửi: ${OWNER}.`, 'Đề nghị Công ty báo cáo tiến độ xây dựng, số căn đã bán, đã bàn giao và vướng mắc (nếu có) trước ngày 20/10/2026.'], ['KT. Giám đốc – Phó Giám đốc', 'Đỗ Minh Tuấn'])],
  ['06-2_Văn bản đi.pdf', () => paper(OWNER, '318/CV-DAM', '2026-10-17', 'CÔNG VĂN', 'V/v báo cáo tình hình triển khai dự án quý III/2026', [
    'Kính gửi: Sở Xây dựng tỉnh Bắc Ninh.',
    table(['Chỉ tiêu', 'Số liệu'], [['Căn đã hoàn thành', '92 liền kề; 1.250 căn hộ'], ['Căn đã bán', '1.198'], ['Căn đã bàn giao', '1.087']]), 'Công ty cam kết hoàn thành các khu còn lại theo tiến độ được duyệt.'], ['Tổng Giám đốc', 'Trần Quang Minh'])],
  ['07-1_Hóa đơn mua vào.pdf', () => `<h1>HÓA ĐƠN GIÁ TRỊ GIA TĂNG</h1><h2>Ký hiệu 1C26TMH · Số 0001842 · ngày 12 tháng 10 năm 2026</h2>
    <p>Đơn vị bán: ${CONTRACTOR.G07} – MST 0109998877<br>Đơn vị mua: ${OWNER} – MST 2300112233</p>
    ${table(['STT', 'Hàng hóa, dịch vụ', 'Thành tiền (đồng)'], [['1', 'Thi công hạ tầng đợt 3 theo HĐ 05/2024/HĐTC-G07', '12.400.000.000'], ['', 'Thuế GTGT 8%', '992.000.000'], ['', '<b>Tổng cộng</b>', '<b>13.392.000.000</b>']])}
    ${sign(['Người bán hàng', 'Ký số điện tử'])}`],
];

const SHEETS = [
  ['G03-KC-01', 'A', 'Mặt bằng móng cọc', 'Kết cấu', 'G03'], ['G03-KC-02', 'A', 'Kết cấu sàn điển hình', 'Kết cấu', 'G03'],
  ['G03-KT-01', 'A', 'Mặt bằng kiến trúc tầng điển hình', 'Kiến trúc', 'G03'], ['G07-HT-01', 'A', 'Mặt bằng tổng thể đường giao thông', 'Hạ tầng', 'G07'],
  ['G07-TN-01', 'A', 'Mạng lưới thoát nước mưa', 'Hạ tầng', 'G07'], ['G05-KT-01', 'A', 'Mặt đứng trung tâm thương mại', 'Kiến trúc', 'G05'],
  ['G03-KC-02', 'B', 'Kết cấu sàn điển hình (bổ sung lỗ mở kỹ thuật)', 'Kết cấu', 'G03'],
];
// Item names and quantities as the sample accepts them; the minutes only need to read right.
const ACCEPTED = [
  ['BBNT-G03-001.pdf', 'G03', 'CT-03 · Móng M1, trục 1-8', 'Bê tông móng cọc khoan nhồi', 579, 'm³'],
  ['BBNT-G03-002.pdf', 'G03', 'CT-03 · Móng M2, trục 8-16', 'Bê tông móng cọc khoan nhồi', 450, 'm³'],
  ['BBNT-G03-003.pdf', 'G03', 'CT-03 · Tầng 2', 'Cốt thép móng, dầm, sàn', 68, 'tấn'],
  ['BBNT-G07-001.pdf', 'G07', 'Tuyến N1 · Km0+000 - Km0+450', 'Đào nền đường', 1163, 'm³'],
  ['BBNT-G07-002.pdf', 'G07', 'Tuyến N1 · Km0+000 - Km0+450', 'Đắp nền đường K95', 964, 'm³'],
  ['BBNT-G07-003.pdf', 'G07', 'Tuyến D2 · Cống D800', 'Cống thoát nước D800', 61, 'm'],
  ['BBNT-G05-001.pdf', 'G05', 'TTTM · Móng trục A-D', 'Móng bè trung tâm thương mại', 570, 'm³'],
];

export const SITE_DOCS = [
  ...SHEETS.map(([code, rev, name, discipline, lot]) => sheet(code, rev, name, discipline, lot, '2025-06-10')),
  ...ACCEPTED.map(([file, lot, location, item, q, unit]) => acceptance(file, lot, location, item, q, unit, '2026-11-17')),
  ...DOSSIER.map(([file, html]) => ({ file, html: html() })),
];

/** The file on disk: names keep their accents in the app, but git and macOS disagree on how to store them. */
export const diskName = (name) => name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').replace(/[^A-Za-z0-9.-]+/g, '-');
