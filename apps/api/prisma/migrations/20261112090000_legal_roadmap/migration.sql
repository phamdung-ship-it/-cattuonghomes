-- CreateEnum
CREATE TYPE "LegalFilingStatus" AS ENUM ('WAITING', 'RETURNED', 'DONE');

-- CreateTable
CREATE TABLE "legal_procedure" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "authority" TEXT NOT NULL,
    "statutory_days" INTEGER,
    "calendar_days" BOOLEAN NOT NULL DEFAULT false,
    "basis" TEXT NOT NULL DEFAULT '',
    "documents" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "search" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "legal_procedure_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "legal_step" (
    "task_id" UUID NOT NULL,
    "procedure_code" TEXT,
    "ready" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "checked_by" UUID,
    "checked_at" TIMESTAMP(3),

    CONSTRAINT "legal_step_pkey" PRIMARY KEY ("task_id")
);

-- CreateTable
CREATE TABLE "legal_filing" (
    "id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "round" INTEGER NOT NULL,
    "filed_on" DATE NOT NULL,
    "receipt_no" TEXT,
    "due_on" DATE,
    "status" "LegalFilingStatus" NOT NULL DEFAULT 'WAITING',
    "answered_on" DATE,
    "answer" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "legal_filing_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "legal_filing_task_id_round_key" ON "legal_filing"("task_id", "round");

-- AddForeignKey
ALTER TABLE "legal_step" ADD CONSTRAINT "legal_step_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "schedule_task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_step" ADD CONSTRAINT "legal_step_procedure_code_fkey" FOREIGN KEY ("procedure_code") REFERENCES "legal_procedure"("code") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_filing" ADD CONSTRAINT "legal_filing_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "legal_step"("task_id") ON DELETE CASCADE ON UPDATE CASCADE;


-- PM-02's starting library, read from the laws named in "basis"; Pháp chế (ADM-02) confirms each time limit and list.
INSERT INTO "legal_procedure" ("code", "name", "authority", "statutory_days", "calendar_days", "basis", "documents", "sort_order", "search", "updated_at") VALUES
  ('CTDT', 'Chấp thuận chủ trương đầu tư', 'UBND tỉnh (Sở Tài chính tiếp nhận)', 35, false, 'Luật Đầu tư 2020, Điều 32–33; Nghị định 31/2021/NĐ-CP', ARRAY['Văn bản đề nghị thực hiện dự án đầu tư', 'Đề xuất dự án đầu tư', 'Tài liệu về tư cách pháp lý của nhà đầu tư', 'Báo cáo tài chính 2 năm gần nhất hoặc cam kết hỗ trợ tài chính', 'Đề xuất nhu cầu sử dụng đất']::TEXT[], 0, 'ctdt chap thuan chu truong dau tu ubnd tinh (so tai chinh tiep nhan)', CURRENT_TIMESTAMP),
  ('QH500', 'Quy hoạch chi tiết 1/500', 'UBND tỉnh (Sở Xây dựng thẩm định)', 35, false, 'Luật Quy hoạch đô thị và nông thôn 2024: thẩm định và phê duyệt', ARRAY['Tờ trình đề nghị thẩm định, phê duyệt', 'Thuyết minh đồ án', 'Bản vẽ quy hoạch', 'Dự thảo quyết định phê duyệt', 'Báo cáo tổng hợp ý kiến cộng đồng dân cư', 'Văn bản chấp thuận chủ trương đầu tư']::TEXT[], 1, 'qh500 quy hoach chi tiet 1/500 ubnd tinh (so xay dung tham dinh)', CURRENT_TIMESTAMP),
  ('GPMB', 'Bồi thường, giải phóng mặt bằng', 'UBND cấp xã, Tổ chức phát triển quỹ đất', NULL, false, 'Luật Đất đai 2024, Chương VII; Nghị định 88/2024/NĐ-CP', ARRAY['Thông báo thu hồi đất', 'Biên bản điều tra, kiểm đếm', 'Phương án bồi thường, hỗ trợ, tái định cư được duyệt', 'Quyết định thu hồi đất', 'Chứng từ chi trả tiền bồi thường', 'Biên bản bàn giao mặt bằng']::TEXT[], 2, 'gpmb boi thuong, giai phong mat bang ubnd cap xa, to chuc phat trien quy dat', CURRENT_TIMESTAMP),
  ('GIAODAT', 'Giao đất, cho thuê đất', 'UBND tỉnh (Sở Nông nghiệp và Môi trường)', 20, false, 'Luật Đất đai 2024, Điều 116; Nghị định 102/2024/NĐ-CP', ARRAY['Đơn xin giao đất, cho thuê đất', 'Văn bản chấp thuận chủ trương đầu tư', 'Quyết định phê duyệt quy hoạch chi tiết 1/500', 'Trích lục bản đồ địa chính khu đất', 'Phương án bồi thường đã được phê duyệt']::TEXT[], 3, 'giaodat giao dat, cho thue dat ubnd tinh (so nong nghiep va moi truong)', CURRENT_TIMESTAMP),
  ('DINHGIA', 'Định giá đất, nộp tiền sử dụng đất', 'UBND tỉnh (Hội đồng thẩm định giá đất), cơ quan thuế', 180, true, 'Nghị định 71/2024/NĐ-CP: giá đất cụ thể trong 180 ngày kể từ quyết định giao đất', ARRAY['Quyết định giao đất, cho thuê đất', 'Hồ sơ xác định giá đất cụ thể', 'Phiếu chuyển thông tin nghĩa vụ tài chính', 'Thông báo nộp tiền sử dụng đất', 'Chứng từ nộp tiền sử dụng đất']::TEXT[], 4, 'dinhgia dinh gia dat, nop tien su dung dat ubnd tinh (hoi dong tham dinh gia dat), co quan thue', CURRENT_TIMESTAMP),
  ('GPXD', 'Giấy phép xây dựng', 'Sở Xây dựng', 20, false, 'Luật Xây dựng 2014 sửa đổi 2020, Điều 102', ARRAY['Đơn đề nghị cấp giấy phép xây dựng', 'Giấy tờ về quyền sử dụng đất', 'Quyết định phê duyệt dự án', 'Thông báo kết quả thẩm định thiết kế của Sở Xây dựng', 'Văn bản thẩm duyệt thiết kế phòng cháy chữa cháy', 'Bản vẽ thiết kế xây dựng']::TEXT[], 5, 'gpxd giay phep xay dung so xay dung', CURRENT_TIMESTAMP),
  ('DKBAN', 'Đủ điều kiện bán nhà ở hình thành trong tương lai', 'Sở Xây dựng', 15, false, 'Luật Kinh doanh bất động sản 2023, Điều 24; Luật Nhà ở 2023', ARRAY['Văn bản đề nghị xác nhận đủ điều kiện bán', 'Giấy tờ về quyền sử dụng đất', 'Giấy phép xây dựng', 'Biên bản nghiệm thu hoàn thành phần móng', 'Hợp đồng bảo lãnh của ngân hàng (nhà ở thương mại)']::TEXT[], 6, 'dkban du dieu kien ban nha o hinh thanh trong tuong lai so xay dung', CURRENT_TIMESTAMP),
  ('SODO', 'Cấp giấy chứng nhận (sổ đỏ) cho khách hàng', 'Văn phòng đăng ký đất đai', 30, false, 'Luật Đất đai 2024; Nghị định 101/2024/NĐ-CP', ARRAY['Đơn đăng ký cấp giấy chứng nhận', 'Hợp đồng mua bán căn hộ', 'Biên bản bàn giao căn hộ', 'Chứng từ nộp thuế, lệ phí trước bạ', 'Hồ sơ hoàn công của dự án']::TEXT[], 7, 'sodo cap giay chung nhan (so do) cho khach hang van phong dang ky dat dai', CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

UPDATE "position" SET "permissions" = array_append("permissions", 'pm.legal')
WHERE "code" IN ('HOME-PMO-01', 'HOME-PMO-02', 'HOME-ADM-02') AND NOT ('pm.legal' = ANY("permissions"));

-- The seats that own design, tender and legal lines report their own progress.
UPDATE "position" SET "permissions" = array_append("permissions", 'pm.progress.update')
WHERE "code" IN ('HOME-PMO-02', 'HOME-PMO-03', 'HOME-PMO-04') AND NOT ('pm.progress.update' = ANY("permissions"));
