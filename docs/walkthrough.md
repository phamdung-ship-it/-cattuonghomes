# Hướng dẫn chạy thử: từ dự án trống đến khởi công và báo cáo tuần

Đi hết một vòng nghiệp vụ Quản lý dự án, mỗi bước đăng nhập đúng người phụ trách, không dùng admin.
Mục tiêu là hiểu dữ liệu đi từ đâu tới đâu, ai làm, ai duyệt.

Các bước dưới đây đã chạy thử trên máy local ngày 13/11/2026 với dự án mới tạo; dữ liệu thử đã xoá,
nên dự án 11 đang trống để làm lại từ đầu.

## 0. Chuẩn bị

- Mở http://localhost:3041. Mỗi người một cửa sổ ẩn danh cho đỡ phải đăng xuất liên tục.
- Mọi tài khoản dưới đây dùng chung mật khẩu đặt trong biến môi trường `TRIAL_PASSWORD` khi chạy `npm run accounts:trial`.

| Tài khoản | Vai | Việc chính trong vòng thử |
|---|---|---|
| `bod.giamdoc` | Giám đốc Khối Home | Xem tất cả, duyệt đổi T1 và khởi công vượt điều kiện |
| `pmo.truongphong` | Trưởng phòng Quản lý dự án | Lập dự án, kế hoạch, duyệt báo cáo tuần, phát lệnh khởi công |
| `pmo.phaply` | Chuyên viên Pháp lý đầu tư | Các việc xin phép |
| `pmo.thietke` | Chuyên viên Quản lý thiết kế | Các việc thiết kế |
| `pmo.qs` | Chuyên viên Hợp đồng – Khối lượng – Chi phí | Gói thầu, chọn nhà thầu, hợp đồng |
| `pmo.giamsat1` | Kỹ sư Giám sát hiện trường | Thi công, chuẩn bị khởi công |
| `kd.truongphong` | Trưởng phòng Kinh doanh | Mở bán, bán hàng |
| `pmo.giamsat2`, `pmo.hate` | Kỹ sư hiện trường, hạ tầng | Chỉ báo tiến độ |
| `bkd.giamdoc` | Giám đốc Ban Dự án Kinh doanh | Phân nhóm tồn kho, trình bảng giá, duyệt chiết khấu trong khung, trình hủy cọc và thanh lý |
| `bkd.ketoan` | Kế toán Ban | Giá vốn, xác nhận tiền cọc, bảng tính phạt và hoàn tiền |
| `bkd.tuvan` | Nhân viên tư vấn kinh doanh | Khách hàng tiềm năng, giữ chỗ, hợp đồng của dự án Ban |
| `bkd.chothue` | Quản lý kinh doanh tài sản cho thuê | Bảng giá thuê, khách thuê, hợp đồng thuê, bảo trì sửa chữa |
| `bkd.cskh` | Nhân viên chăm sóc khách hàng | Bàn giao căn đã bán, thu hồ sơ sổ đỏ, trả sổ |
| `bkd.sodo` | Chuyên viên làm sổ đỏ | Danh sách làm sổ, lô hồ sơ, kho sổ |
| `bkd.marketing` | Chuyên viên truyền thông marketing | Chiến dịch, nội dung |

Menu và nút mỗi người thấy là do vị trí của họ quyết định: `pmo.giamsat1` không có nút «Thêm công
trình», Giám đốc Khối không có nút sửa kế hoạch.

## 1. Lập dự án — `pmo.truongphong`

App có hai tầng như bản giao diện 13/11, cùng nằm trong phân hệ **Quản lý dự án**: nhóm **Toàn khối** ở đầu
menu (nút **Khối Home** ở đầu trang cũng mở nó) gồm **Tổng quan khối**
(mỗi dự án một dòng: khuôn, giai đoạn, mốc kế tiếp, gói bị chặn khởi công, việc quá hạn, dữ liệu còn
thiếu; bấm **Mở** để vào dự án), **Thư viện cấp khối** (khuôn, hạng mục chuẩn, nhóm chi phí, thủ tục,
ngày nghỉ, ma trận duyệt), **Hộp nạp tài liệu** và **Tạo dự án từ khuôn**. Thanh chọn dự án và nút **Nạp
tài liệu** ở đầu trang chỉ hiện trong Quản lý dự án; nút này mở Hộp nạp: thả tệp, cả thư mục hoặc tệp .zip, không cần chọn dự án. Tệp có tên dự án
trong tên hoặc thư mục (ví dụ «DHP», «Đại Hưng Phát») vào thẳng dự án đó; tệp chưa rõ dự án hiện «Chưa rõ
dự án», bấm vào để chọn dự án. Chọn một dự án ở ô bên cạnh là vào tầng dự án; menu
bên trái đổi theo.

**Tạo dự án từ khuôn** (tầng Khối Home)

1. Chọn khuôn «Nhà ở xã hội cao tầng kèm hạ tầng». Bên phải hiện khuôn sẽ tạo gì: số tháng, gói thầu,
   dòng kế hoạch theo nhóm việc. Mã dự án, ngày T1 (đầu tháng sau) và số tháng đã điền sẵn; chỉ gõ tên,
   ví dụ «Dự án thử». T1 là tháng thứ nhất của kế hoạch; mọi «tháng T…» đếm từ ngày này.
2. **Tạo dự án** → app mở **Kế hoạch tổng thể**: 16 dòng chung (pháp lý, thiết kế, khởi công, mở bán,
   nghiệm thu, bàn giao) đã có người phụ trách, việc trước – việc sau, và ngày tính từ T1.

**Master data dự án** → dòng «MD-03 Cấu trúc công trình» (nhóm Dữ liệu dự án, theo dự án đang chọn)

3. Thêm 2 công trình: phần mã `01` «Nhà OXH-01», phần mã `02` «Hạ tầng kỹ thuật». Mỗi công trình tự
   thêm một dòng thi công vào kế hoạch, sau «Khởi công».

## 2. Gói thầu — `pmo.qs`

**Master data dự án** → dòng «MD-02 Gói thầu»

4. **Thêm gói thầu**: mã `G01` đã điền sẵn, tên «Nhà OXH-01», từ tháng `4` đến tháng `22`.
5. Thêm gói `G02` «Hạ tầng kỹ thuật», từ tháng `3` đến tháng `18`, ngân sách tuỳ ý.

Mỗi gói là một hợp đồng thi công chính: chọn nhà thầu riêng, khởi công riêng. Mỗi gói tự mang vào kế
hoạch việc «Lựa chọn nhà thầu» và mốc «Khởi công» của gói, nối sẵn với các việc liên quan. Kế hoạch giờ
có 22 dòng.

## 3. Xem và chốt kế hoạch — `pmo.truongphong`

**Kế hoạch tổng thể**

6. Muốn dời cả kế hoạch: **Xếp lịch dự kiến**, chọn ngày bắt đầu, ví dụ `01/10/2026`. Chọn ngày trong quá
   khứ để việc đầu tiên đang chạy ngay hôm nay, các bước sau có cái để báo.
7. Xem các tab **Giai đoạn**, **Gantt** (kéo thanh để dời ngày), **Đường cong S**.
8. Tab **Baseline** → **Chốt baseline**, lý do «Kế hoạch được duyệt lần đầu». Từ giờ app so thực tế
   với bản chốt này để biết chậm hay không.
9. **Khối Home** → **Thư viện cấp khối** → **Khuôn dự án** → **Thêm khuôn** → «Bắt đầu từ: Kế hoạch dự án 08 Đại Hưng Phát»,
   đặt tên → khuôn mới có 9 gói và toàn bộ việc, tháng, việc trước – việc sau của Đại Hưng Phát. Dự án sau
   chọn khuôn này là có ngay kế hoạch như ĐHP, dời theo T1 mới. Mở một khuôn để sửa từng dòng, từng gói.

## 4. Mỗi người nhận việc — lần lượt từng tài khoản

**Nhiệm vụ của tôi**: không ai giao tay, việc tự đến theo vị trí.

| Đăng nhập | Thấy |
|---|---|
| `pmo.phaply` | 8 việc pháp lý: chủ trương đầu tư, quy hoạch 1/500, giải phóng mặt bằng, giấy phép xây dựng… |
| `pmo.thietke` | 3 việc thiết kế: cơ sở, kỹ thuật, bản vẽ thi công |
| `pmo.qs` | Lựa chọn nhà thầu G01 và G02 |
| `pmo.giamsat1` | Thi công 2 công trình |
| `kd.truongphong` | Bán hàng, ký hợp đồng mua bán |
| `bod.giamdoc` | Trống: Giám đốc không làm việc, chỉ xem và duyệt |

10. Với `pmo.phaply`, ở «Chấp thuận chủ trương đầu tư» bấm **Đang làm**. Thử **Vướng mắc** kèm lý do
    (Trưởng phòng nhận thông báo ngay), rồi bấm lại **Đang làm**.

## 5. Pháp lý — `pmo.phaply`

**Lộ trình pháp lý**

11. Mở «Chấp thuận chủ trương đầu tư»: app đã gắn thủ tục, cơ quan tiếp nhận, số ngày theo luật và danh
    sách giấy tờ. Đánh dấu giấy tờ đã đủ.
12. **Nộp hồ sơ**: ngày nộp, số biên nhận → app tính hạn cơ quan phải trả lời.
13. **Có kết quả** → **Cơ quan yêu cầu bổ sung**, ghi nội dung → app cho 5 ngày làm việc để nộp lại.
    Nộp lại lần 2, rồi **Có kết quả** → đạt.

## 6. Báo tiến độ tuần — `pmo.phaply`

**Cập nhật tiến độ**: chỉ hiện các việc rơi vào tuần đang chọn.

14. Nhập `60%` cho «Chấp thuận chủ trương đầu tư». Thấp hơn kế hoạch tới hôm nay thì app bắt ghi
    nguyên nhân.
15. **Báo cáo tuần** → ghi vướng mắc → **Lưu** → **Gửi duyệt**.

## 7. Duyệt báo cáo — `pmo.truongphong`

16. **Báo cáo tuần**: mở báo cáo «Đã gửi duyệt», xem kế hoạch – thực tế – chênh lệch từng việc →
    **Duyệt**, hoặc **Trả lại** kèm lý do để người gửi sửa.

## 8. Đổi ngày T1 cần Giám đốc duyệt — `pmo.truongphong` rồi `bod.giamdoc`

17. `pmo.truongphong` → **Tình trạng 19 bảng** → đề nghị đổi T1 sang `01/02/2027`, ghi lý do → **Gửi
    Giám đốc Khối duyệt**. Trưởng phòng không tự đổi được vì T1 kéo theo cả kế hoạch.
18. `bod.giamdoc` → **Chờ tôi duyệt** → **Duyệt**. Tình trạng 19 bảng: T1 đã đổi, kế hoạch tính lại.

## 9. Hợp đồng — `pmo.qs`

19. Thử trước: **Sổ hợp đồng** → **Thêm hợp đồng** thi công cho gói G01, trạng thái Hiệu lực → app
    chặn, vì gói G01 còn «Dự kiến». Gói chỉ được chọn thầu, ký hợp đồng khi có quyết định phê duyệt kế
    hoạch lựa chọn nhà thầu.
    **Gói thầu** → mở G01 → ghi số quyết định và ngày → **Lưu**. Cột «Kế hoạch lựa chọn nhà thầu» hiện số
    quyết định. (Khi có dịch vụ đọc tài liệu, thả quyết định vào Hộp nạp là gói tự chuyển, xem mục 13.)
    Quay lại **Sổ hợp đồng** → thêm lại hợp đồng G01, Hiệu lực, kèm bảo lãnh thực hiện hợp đồng và bảo
    hiểm công trình còn hạn. Bảo lãnh sắp hết hạn thì app tự nhắc. Ghi thêm số đã trả: cột «Còn phải
    trả» tự tính; ghi quyết toán lớn hơn giá trị hợp đồng cộng phụ lục thì app không cho lưu.

## 10. Khởi công gói G01 — `pmo.giamsat1`, `pmo.truongphong`, `bod.giamdoc`

**Điều kiện khởi công**: 6 điều kiện của từng gói, điều kiện nào thiếu ghi rõ ai phải bổ sung.

20. `pmo.giamsat1`: nhập số và ngày biên bản bàn giao mặt bằng, tên giám sát và số chứng chỉ → 2 điều
    kiện chuyển xanh. Hợp đồng và bảo lãnh xanh nhờ bước 19. Bản vẽ thi công xanh khi việc «Thiết kế
    bản vẽ thi công» báo xong.
21. `pmo.truongphong` → **Phát lệnh khởi công** G01. Chưa đủ điều kiện thì app không phát, mà yêu cầu
    ghi lý do vượt cổng và chuyển đề nghị sang Giám đốc.
22. `bod.giamdoc` → **Chờ tôi duyệt**: «Phát lệnh khởi công G01 khi chưa đủ điều kiện» → **Duyệt**.
    Lệnh phát ra, mốc «Khởi công G01» tự đạt với bản ghi là số lệnh.

## 11. Mốc dự án — `kd.truongphong` (hoặc người phụ trách mốc)

**Mốc dự án**: các mốc của dự án, ngày kế hoạch, dự báo và bản ghi làm mốc đạt.

23. Mốc **không đánh dấu tay**. «Khởi công G01, G02» chỉ đạt qua lệnh khởi công. Các mốc khác (mở bán,
    nghiệm thu, bàn giao…) bấm **Ghi nhận đạt** → đính kèm biên bản → **Lưu**. Thiếu biên bản thì app từ
    chối.
24. `kd.truongphong` thử với «Mở bán»: đính kèm một tệp bất kỳ làm giấy phép bán hàng → mốc chuyển
    «Đạt», cột bản ghi hiện tên tệp.

## 12. Xem tổng hợp — `bod.giamdoc` và `pmo.truongphong`

Không nhập gì; bấm vào số hoặc dòng để sang chỗ tạo ra nó.

- **Tổng quan**: gói thầu theo tháng, việc quá hạn, việc đang mở theo vị trí. Bấm tên gói → các việc
  của gói; bấm một vị trí → việc đang mở của vị trí đó.
- **Mốc dự án**: bấm một mốc → mở chi tiết mốc trong kế hoạch, thấy nó chờ việc nào.
- **Kế hoạch tháng**: việc phải làm trong tháng theo bộ phận; bấm tên việc → mở đúng dòng.
- **Hồ sơ dự án**: cây thư mục hồ sơ, «Xây dựng» đã có sẵn 2 công trình. Tải thử một tệp vào «Pháp lý
  dự án → 01.1 Chuẩn bị đầu tư → 01.1.04 Quy hoạch».

## 13. Thả tài liệu vào Hộp nạp — `pmo.truongphong`, `pmo.qs`

**Hồ sơ dự án** → **00 Hộp nạp**: tải một tệp, **Tải cả thư mục** hoặc **Tải tệp nén .zip**. Không cần
chọn loại, gói hay thư mục.

25. Thả một quyết định, một hợp đồng và một công văn bất kỳ (PDF). Bấm **Hàng chờ tài liệu**.
26. Có dịch vụ đọc tài liệu: công văn đọc chắc chắn thì tự lưu vào 06.1 và tự đổi tên; quyết định, hợp
    đồng nằm ở «Chờ xác nhận». Mở một dòng: tài liệu bên trái, dữ liệu đọc được bên phải, trường chưa
    chắc tô vàng. `pmo.qs` sửa nếu cần → **Xác nhận và lưu**: tệp vào đúng thư mục, hợp đồng vào sổ,
    bước của gói đóng (xem **Gói thầu** → «x/45 bước»).
27. Chưa có dịch vụ đọc (hiện tại): tệp nằm ở «Đang chờ đọc» hoặc «Lỗi đọc». Vẫn mở được từng dòng, tự
    chọn loại, thư mục, gói → **Xác nhận và lưu** để thử phần lưu và nạp dữ liệu.

**Phân công nộp hồ sơ** (menu Tài liệu): 10 việc theo Phương án 3, hạn 23–25/11; tab «Hồ sơ còn thiếu» liệt kê thư mục còn trống và người phải nộp, bấm **Tải danh sách** để gửi giám đốc điều hành. Gắn tài khoản cho người thực hiện thì họ nhận nhắc hạn.

**Văn bản pháp lý** (menu Pháp lý, thiết kế): sổ văn bản theo ngày; quyết định lưu từ Hộp nạp tự vào đây.

## 14. Hiện trường đến thanh toán — `pmo.thietke`, `pmo.giamsat2`, `pmo.giamsat1`, `pmo.qs`

Cần một gói đã có hợp đồng thi công hiệu lực (bước 9) và đã khởi công (bước 10).

28. `pmo.qs`: **Khối lượng, thanh toán** → chọn hợp đồng → **Thêm công tác** (mã, đơn vị, khối lượng,
    đơn giá). Đây là bảng khối lượng hợp đồng.
29. `pmo.thietke`: **Bản vẽ, thay đổi** → **Thêm bản vẽ** → tải tệp → **Phát hành thi công**.
30. `pmo.giamsat2`: **Nhật ký công trường** → chọn gói, công tác, khối lượng, nhân công → **Nộp nhật ký**.
    `pmo.giamsat1` mở dòng đó → sửa số nếu cần → **Xác nhận** (lệch thì hiện «Lệch»).
31. `pmo.giamsat2`: **Kiểm tra, nghiệm thu** → **Yêu cầu nghiệm thu** (gói, vị trí, công tác, khối lượng,
    bản vẽ) → mở dòng → **Đạt** → đính kèm biên bản. Gửi thêm một yêu cầu cùng vị trí: bị cổng C-02 chặn.
32. `pmo.giamsat1`: **Ký biên bản nghiệm thu**. Khối lượng lên «Đã nghiệm thu» trong bảng khối lượng.
    Ghi **Không đạt** cho một yêu cầu khác: phiếu KPH-001 tự lập, hạn 7 ngày.
33. `pmo.qs`: **Lập hồ sơ thanh toán** (bảng A đến G tự tính) → `pmo.giamsat1` **Xác nhận khối lượng** →
    `pmo.qs` **Duyệt giá trị**.
34. **Cổng kiểm soát**: xem cổng nào đang chặn gì và các lần vượt cổng.

Ở tầng khối: **Tải nhân sự liên dự án**, **Phân công theo dự án** (bấm ô «Chưa phân công» để giao người),
**Nhân sự số**, **Rủi ro** (trong dự án; Đại Hưng Phát có sẵn 9 rủi ro từ kế hoạch).

## 15. Tài chính dự án — `pmo.qs`, `tc.ketoantruong`, `tc.thanhtoan`, `bod.giamdoc`, `pmo.phaply`

35. `pmo.qs`: **Ngân sách** → **Thêm dòng** cho gói G07 → **Trình duyệt**. Kế toán trưởng kiểm, Giám đốc Khối
    duyệt trong **Chờ tôi duyệt**; số tiền chuyển từ «Đề xuất» sang «Ngân sách duyệt».
36. Ở tab **Ngân sách hoạt động**: một dòng cho phòng QLDA, khoản mục «Hành chính – văn phòng».
37. `pmo.phaply`: **Đề nghị chi** → **Lập đề nghị** loại Chi phí, chọn dòng ngân sách → đính kèm hóa đơn →
    **Trình duyệt**. Vượt dòng thì app hỏi lý do và trình duyệt ngoài ngân sách.
38. Tạm ứng một khoản, rồi tạm ứng khoản thứ hai: bị chặn cho tới khi hoàn ứng khoản đầu.
39. `tc.thanhtoan`: lập đề nghị Thanh toán hợp đồng từ hồ sơ thanh toán đã duyệt (bước 33) → duyệt xong
    **Ghi đã chi**; sổ hợp đồng cập nhật số đã trả.
40. **Trao đổi MISA**: tick chứng từ → **Tải tệp chứng từ** → **Đã nhập MISA**. Nhập công nợ từ MISA theo
    mẫu; **Công nợ** hiện khớp hay lệch.
41. **Dòng tiền 12 tháng**: nhập số dư tài khoản, thêm dòng thu bán hàng hoặc vay; tháng thiếu hụt hiện đỏ.
42. **Đề nghị chi**: bấm từng thẻ trạng thái (Nháp, Đang duyệt, Đã duyệt chờ chi…) để lọc; lọc thêm theo tháng
    cần chi, dự án; dòng tổng dưới bảng; **Excel** tải cả danh sách đang lọc. Khi lập đề nghị chọn dòng ngân
    sách, khung kiểm ngân sách hiện còn lại trước và sau phiếu.
43. `tc.thanhtoan`: **Thanh toán** → chọn tháng → khoản đã duyệt chờ chi (kể cả tồn tháng trước) → **Thanh toán**
    ghi ngày, số tiền, tài khoản chi. Chứng từ ghi nhầm thì **Huỷ** ở bảng chứng từ.
44. **Kế hoạch chi theo ngày**: ngày theo cột, dự án theo dòng, nợ vay một dòng riêng; bấm ô để xem chi tiết.
45. **Công nợ** → tab **Tuổi nợ**: khoản đã duyệt chưa chi chia nhóm 1-30, 31-60, 61-90, trên 90 ngày.
46. `tc.ketoantruong`: **Hạn mức tín dụng** → thêm hạn mức → **Theo dõi nợ vay** → nhập giải ngân theo khế ước
    (có ngày đáo hạn), rồi trả nợ khế ước đó. **Hợp đồng vay trung dài hạn** nhập kèm lịch trả từng kỳ;
    **Lịch trả** để đánh dấu kỳ đã trả. **Lịch trả nợ** gom mọi khoản đến hạn, quá hạn hiện đỏ; khoản đến
    hạn cũng vào Dòng tiền 12 tháng và được nhắc trước 7 ngày.
47. **Bảo lãnh**: nhập thư bảo lãnh của nhà thầu hoặc cho người mua; sắp hết hạn trong 30 ngày thì được nhắc.

## Điều cần biết

- Điều kiện «Thủ tục pháp lý của công trình đạt» đọc các bước chuẩn bị đầu tư nạp từ tệp Concept. Dự
  án tạo không kèm tệp Concept thì điều kiện này luôn đỏ, nên khởi công luôn phải qua Giám đốc duyệt như
  bước 21–22. Nạp tệp ở màn «Quy trình theo bước» thì điều kiện tính bình thường.
- Dự án **08 Đại Hưng Phát**: T1 là 01/04/2027 theo quyết định ngày 14/11; Sổ hợp đồng đã có 22 hợp
  đồng tư vấn thật, 2 hợp đồng hiện «Cần đối chiếu» vì bảng gốc ghi sai số. 17 mốc M1–M17 đã nối với việc của gói tương ứng (ví dụ «Cất nóc G01»
  chờ việc G01-12 kết cấu thân đến cất nóc). Dự án này chưa chốt baseline nên mốc chưa báo trễ; chốt
  baseline xong, việc nào trễ sẽ kéo dự báo của mốc lùi theo.

## Làm lại từ đầu

Dự án đã có công trình thì app không cho xoá, chỉ cho «Ngưng dùng». Muốn xoá hẳn dự án thử để chạy lại
cùng mã, nhờ dọn trong cơ sở dữ liệu local.
