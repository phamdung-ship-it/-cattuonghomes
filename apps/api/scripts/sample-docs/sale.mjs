// «Dự án mẫu»: the papers behind the social-housing sale price (pilot route of Nghị quyết 201/2025: the investor
// sets the price after an independent check), and the price itself. Parties are fictitious; figures add up.

const OWNER = 'CÔNG TY CỔ PHẦN ĐẦU TƯ DỰ ÁN MẪU';
const PROVINCE = 'ỦY BAN NHÂN DÂN TỈNH MINH HỌA';
const CHECKER = 'Công ty CP Tư vấn Thẩm tra Giá Minh Bạch';
const money = (n) => Number(n).toLocaleString('vi-VN');
const vn = (iso) => { const [y, m, d] = iso.split('-'); return `ngày ${d} tháng ${m} năm ${y}`; };
const sign = (role, name) => `<table class="sig"><tr><td></td><td><b>${role}</b><i>(Ký, ghi rõ họ tên, đóng dấu)</i><span class="seal">Đã ký</span><b>${name}</b></td></tr></table>`;
const head = (org, number, on) => `<div class="head"><div><b>${org}</b><br>Số: ${number}</div><div><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br><u>Độc lập – Tự do – Hạnh phúc</u><br><i>${vn(on)}</i></div></div>`;
const table = (h, rows) => `<table class="t"><tr>${h.map((x) => `<th>${x}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c, i) => `<td${i ? ' class="r"' : ''}>${c}</td>`).join('')}</tr>`).join('')}</table>`;

/** The price put up: cost of the social-housing part, 10 % profit, the floor area sold, 5 % VAT. */
export const PRICE = {
  route: 'A', profitRate: 10, saleArea: 104_850, vatRate: 5,
  costs: [
    ['Giải phóng mặt bằng (phân bổ)', 32_400_000_000], ['Xây dựng', 1_650_000_000_000], ['Thiết bị', 254_000_000_000], ['Quản lý dự án', 22_100_000_000],
    ['Tư vấn', 61_800_000_000], ['Chi phí khác', 48_500_000_000], ['Dự phòng', 120_000_000_000], ['Lãi vay', 168_000_000_000], ['Chi phí kinh doanh (2 %)', 43_776_000_000],
  ].map(([item, amount]) => ({ item, amount: String(amount) })),
};
const COST = PRICE.costs.reduce((s, c) => s + Number(c.amount), 0);
const PER_M2 = Math.round((COST * 1.1) / PRICE.saleArea * 1.05);

/** as: who files it (the right to confirm each kind sits with a different seat). */
export const SALE_DOCS = [
  {
    file: 'GB-01_Chap-thuan-chu-truong-dau-tu.pdf', as: 'pmo.phaply', docType: 'STATE_DOC', folderCode: '01.1.09', number: '1520/QĐ-UBND', issuedOn: '2022-12-15', issuer: PROVINCE,
    title: 'Quyết định chấp thuận chủ trương đầu tư', fields: { authority: PROVINCE, approves: 'Chấp thuận chủ trương đầu tư dự án nhà ở xã hội và nhà liền kề, quy mô 1.691 căn nhà ở xã hội và 92 căn liền kề' },
    html: `${head(PROVINCE, '1520/QĐ-UBND', '2022-12-15')}<h1>QUYẾT ĐỊNH</h1><h2>Chấp thuận chủ trương đầu tư đồng thời chấp thuận nhà đầu tư</h2><p>Chấp thuận chủ trương đầu tư dự án Khu nhà ở xã hội và nhà liền kề (dự án mẫu), nhà đầu tư ${OWNER}; quy mô 1.691 căn nhà ở xã hội, 92 căn nhà liền kề và công trình hạ tầng; tiến độ 50 tháng.</p>${sign('TM. ỦY BAN NHÂN DÂN<br>CHỦ TỊCH', 'Nguyễn Văn An')}`,
  },
  {
    file: 'GB-02_QD-giao-dat.pdf', as: 'pmo.phaply', docType: 'STATE_DOC', folderCode: '01.1.10', number: '345/QĐ-UBND', issuedOn: '2023-04-20', issuer: PROVINCE,
    title: 'Quyết định giao đất', fields: { authority: PROVINCE, approves: 'Giao 18,6 ha đất cho nhà đầu tư thực hiện dự án; đất nhà ở xã hội được miễn tiền sử dụng đất' },
    html: `${head(PROVINCE, '345/QĐ-UBND', '2023-04-20')}<h1>QUYẾT ĐỊNH</h1><h2>Về việc giao đất để thực hiện dự án</h2><p>Giao cho ${OWNER} 186.000 m² đất để thực hiện dự án Khu nhà ở xã hội và nhà liền kề. Phần đất xây dựng nhà ở xã hội được miễn tiền sử dụng đất theo quy định.</p>${sign('TM. ỦY BAN NHÂN DÂN<br>PHÓ CHỦ TỊCH', 'Lê Thị Bình')}`,
  },
  {
    file: 'GB-03_QD-quy-hoach-1-500.pdf', as: 'pmo.thietke', docType: 'PLANNING', folderCode: '01.1.04', number: '2210/QĐ-UBND', issuedOn: '2022-10-05', issuer: PROVINCE,
    title: 'Quyết định phê duyệt quy hoạch chi tiết tỷ lệ 1/500', fields: { authority: PROVINCE, landLots: 'OXH-01, OXH-02, OXH-03 (nhà ở xã hội); LK1–LK4 (liền kề); TM (thương mại); HT (hạ tầng)' },
    html: `${head(PROVINCE, '2210/QĐ-UBND', '2022-10-05')}<h1>QUYẾT ĐỊNH</h1><h2>Phê duyệt quy hoạch chi tiết tỷ lệ 1/500</h2>${table(['Ký hiệu lô', 'Chức năng', 'Diện tích (m²)'], [['OXH-01', 'Nhà ở xã hội', '21.400'], ['OXH-02', 'Nhà ở xã hội', '17.900'], ['OXH-03', 'Nhà ở xã hội', '9.600'], ['LK1–LK4', 'Nhà liền kề', '12.800'], ['TM', 'Thương mại, dịch vụ', '8.200']])}${sign('TM. ỦY BAN NHÂN DÂN<br>CHỦ TỊCH', 'Nguyễn Văn An')}`,
  },
  {
    file: 'GB-04_Giay-phep-xay-dung.pdf', as: 'pmo.phaply', docType: 'STATE_DOC', folderCode: '01.2.04', number: '58/GPXD', issuedOn: '2023-05-25', issuer: 'Sở Xây dựng tỉnh Minh Họa',
    title: 'Giấy phép xây dựng', fields: { authority: 'Sở Xây dựng tỉnh Minh Họa', approves: 'Cấp phép xây dựng 3 tòa nhà ở xã hội OXH-01..03 và 92 căn liền kề' },
    html: `${head('SỞ XÂY DỰNG TỈNH MINH HỌA', '58/GPXD', '2023-05-25')}<h1>GIẤY PHÉP XÂY DỰNG</h1><p>Cấp cho ${OWNER} được xây dựng 3 tòa nhà ở xã hội OXH-01, OXH-02, OXH-03 (21 tầng) và 92 căn nhà liền kề theo hồ sơ thiết kế đã được thẩm định.</p>${sign('GIÁM ĐỐC', 'Phạm Quốc Huy')}`,
  },
  {
    file: 'GB-05_Ho-so-xay-dung-gia-ban-NOXH.pdf', as: 'pmo.phaply', docType: 'SALE_PRICE_FILE', folderCode: '01.2.06', number: '210/TTr-DAM', issuedOn: '2025-06-20', issuer: OWNER,
    title: 'Hồ sơ xây dựng giá bán nhà ở xã hội', fields: { value: String(PER_M2), conditions: 'Giá bình quân gồm VAT; hệ số tầng Ki bình quân bằng 1 cho từng tòa' },
    html: `${head(OWNER, '210/TTr-DAM', '2025-06-20')}<h1>HỒ SƠ XÂY DỰNG GIÁ BÁN NHÀ Ở XÃ HỘI</h1><h2>Theo Điều 32 Nghị định số 100/2024/NĐ-CP</h2>
      <p>Công thức: Giá bán = (Tổng chi phí đầu tư + Lợi nhuận) / Diện tích sàn bán × Ki × (1 + VAT).</p>
      ${table(['Khoản mục', 'Giá trị (đồng)'], [...PRICE.costs.map((c) => [c.item, money(c.amount)]), ['Tổng chi phí đầu tư (Tđ)', money(COST)], ['Lợi nhuận định mức 10 %', money(Math.round(COST * 0.1))], ['Diện tích sàn bán (m²)', money(PRICE.saleArea)], ['Giá bán bình quân chưa VAT (đồng/m²)', money(Math.round((COST * 1.1) / PRICE.saleArea))], ['Giá bán bình quân gồm VAT 5 % (đồng/m²)', money(PER_M2)]])}
      <p>Không tính vào giá: tiền sử dụng đất được miễn; kinh phí bảo trì 2 %.</p>${sign('TỔNG GIÁM ĐỐC', 'Trần Quang Minh')}`,
  },
  {
    file: 'GB-06_Ket-qua-tham-tra-gia-ban.pdf', as: 'pmo.phaply', docType: 'SALE_PRICE_REVIEW', folderCode: '01.2.06', number: '77/TB-MB', issuedOn: '2025-07-15', issuer: CHECKER,
    title: 'Thông báo kết quả thẩm tra giá bán nhà ở xã hội', fields: { authority: CHECKER, value: String(PER_M2), conditions: 'Đồng ý giá bình quân; đề nghị công khai bảng hệ số tầng Ki' },
    html: `${head(CHECKER.toUpperCase(), '77/TB-MB', '2025-07-15')}<h1>THÔNG BÁO KẾT QUẢ THẨM TRA</h1><h2>Hồ sơ xây dựng giá bán nhà ở xã hội</h2><p>Sau khi thẩm tra hồ sơ số 210/TTr-DAM, đơn vị tư vấn xác nhận các khoản chi phí đúng phạm vi nhà ở xã hội, lợi nhuận không vượt 10 %, cách phân bổ hạ tầng dùng chung đúng Điều 22 Nghị định 100/2024.</p><p><b>Kết luận:</b> giá bán bình quân ${money(PER_M2)} đồng/m² (gồm VAT) là phù hợp.</p>${sign('GIÁM ĐỐC', 'Hoàng Thu Trang')}`,
  },
  {
    file: 'GB-07_QD-gia-ban-va-cong-van-So-XD.pdf', as: 'pmo.phaply', docType: 'SALE_PRICE_DECISION', folderCode: '01.2.06', number: '96/2025/QĐ-DAM', issuedOn: '2025-07-25', issuer: OWNER,
    title: 'Quyết định giá bán nhà ở xã hội và văn bản gửi Sở Xây dựng', fields: { value: String(PER_M2), startsOn: '2025-09-01' },
    html: `${head(OWNER, '96/2025/QĐ-DAM', '2025-07-25')}<h1>QUYẾT ĐỊNH</h1><h2>Ban hành giá bán nhà ở xã hội</h2><p>Căn cứ Nghị quyết số 201/2025/QH15, Nghị định số 192/2025/NĐ-CP và Thông báo kết quả thẩm tra số 77/TB-MB, ban hành giá bán bình quân ${money(PER_M2)} đồng/m² (gồm VAT), áp dụng từ ngày 01/9/2025. Văn bản này được gửi Sở Xây dựng để công bố trước khi nhận hồ sơ đăng ký mua ít nhất 30 ngày.</p>${sign('TỔNG GIÁM ĐỐC', 'Trần Quang Minh')}`,
  },
];
