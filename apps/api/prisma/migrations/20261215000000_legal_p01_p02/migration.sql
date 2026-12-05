-- Legal spec v3 §1: draft laws open for comment, the fields Pháp chế watches, and the legal newsletter with who read it.
CREATE TABLE "law_draft" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "agency" TEXT NOT NULL DEFAULT '',
    "fields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "session" TEXT NOT NULL DEFAULT '',
    "posted_on" DATE,
    "comment_due" DATE,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "source" TEXT NOT NULL DEFAULT 'OTHER',
    "source_url" TEXT NOT NULL DEFAULT '',
    "summary" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "law_id" UUID,
    "in_bulletin" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "law_draft_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "legal_field" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "ord" INTEGER NOT NULL DEFAULT 0,
    "watched" BOOLEAN NOT NULL DEFAULT true,
    "importance" TEXT NOT NULL DEFAULT 'MEDIUM',
    "departments" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "keywords" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "updated_by_id" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "legal_field_pkey" PRIMARY KEY ("code")
);

CREATE TABLE "law_bulletin" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "intro" TEXT NOT NULL DEFAULT '',
    "items" JSONB NOT NULL DEFAULT '[]',
    "drafts" JSONB NOT NULL DEFAULT '[]',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "corrects_id" UUID,
    "correction" TEXT NOT NULL DEFAULT '',
    "return_note" TEXT NOT NULL DEFAULT '',
    "approval_id" UUID,
    "published_at" TIMESTAMP(3),
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "law_bulletin_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "law_bulletin_read" (
    "bulletin_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "first_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "count" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "law_bulletin_read_pkey" PRIMARY KEY ("bulletin_id","user_id")
);

CREATE INDEX "law_draft_comment_due_idx" ON "law_draft"("comment_due");
CREATE UNIQUE INDEX "law_bulletin_code_key" ON "law_bulletin"("code");
CREATE INDEX "law_bulletin_status_published_at_idx" ON "law_bulletin"("status", "published_at");

ALTER TABLE "law_draft" ADD CONSTRAINT "law_draft_law_id_fkey" FOREIGN KEY ("law_id") REFERENCES "law_document"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "law_bulletin_read" ADD CONSTRAINT "law_bulletin_read_bulletin_id_fkey" FOREIGN KEY ("bulletin_id") REFERENCES "law_bulletin"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The fields of the Khối's own legal app; real estate watched at high importance, the last four off until Pháp chế turns them on.
INSERT INTO "legal_field" ("code", "name", "ord", "watched", "importance", "keywords", "updated_at") VALUES
('ENTERPRISE', 'Doanh nghiệp', 1, true, 'MEDIUM', ARRAY['doanh nghiệp', 'hộ kinh doanh', 'hợp tác xã', 'đăng ký kinh doanh'], CURRENT_TIMESTAMP),
('INVESTMENT', 'Đầu tư', 2, true, 'MEDIUM', ARRAY['đầu tư', 'khu công nghiệp', 'khu kinh tế', 'đối tác công tư'], CURRENT_TIMESTAMP),
('LAND', 'Đất đai', 3, true, 'HIGH', ARRAY['đất đai', 'sử dụng đất', 'thu hồi đất', 'giao đất', 'cho thuê đất', 'giá đất', 'tiền sử dụng đất', 'tái định cư', 'giải phóng mặt bằng'], CURRENT_TIMESTAMP),
('CONSTRUCTION', 'Xây dựng, quy hoạch', 4, true, 'HIGH', ARRAY['xây dựng', 'công trình', 'quy hoạch', 'đô thị', 'kiến trúc', 'hạ tầng kỹ thuật', 'giấy phép xây dựng'], CURRENT_TIMESTAMP),
('HOUSING', 'Nhà ở', 5, true, 'HIGH', ARRAY['nhà ở', 'nhà ở xã hội', 'chung cư'], CURRENT_TIMESTAMP),
('APARTMENT_OPS', 'Quản lý vận hành nhà chung cư', 6, true, 'HIGH', ARRAY['nhà chung cư', 'quản lý vận hành', 'kinh phí bảo trì', 'ban quản trị'], CURRENT_TIMESTAMP),
('REAL_ESTATE', 'Kinh doanh bất động sản', 7, true, 'HIGH', ARRAY['bất động sản', 'môi giới bất động sản', 'sàn giao dịch'], CURRENT_TIMESTAMP),
('BIDDING', 'Đấu thầu', 8, true, 'MEDIUM', ARRAY['đấu thầu', 'lựa chọn nhà thầu', 'lựa chọn nhà đầu tư', 'đấu giá'], CURRENT_TIMESTAMP),
('TAX', 'Thuế, phí, lệ phí', 9, true, 'MEDIUM', ARRAY['thuế', 'lệ phí', 'hóa đơn', 'hoá đơn'], CURRENT_TIMESTAMP),
('ACCOUNTING', 'Kế toán, kiểm toán', 10, true, 'MEDIUM', ARRAY['kế toán', 'kiểm toán', 'báo cáo tài chính'], CURRENT_TIMESTAMP),
('LABOUR', 'Lao động, tiền lương', 11, true, 'MEDIUM', ARRAY['lao động', 'tiền lương', 'việc làm', 'công đoàn', 'lương tối thiểu'], CURRENT_TIMESTAMP),
('SOCIAL_INSURANCE', 'Bảo hiểm xã hội', 12, true, 'MEDIUM', ARRAY['bảo hiểm xã hội', 'bảo hiểm y tế', 'bảo hiểm thất nghiệp'], CURRENT_TIMESTAMP),
('FIRE_SAFETY', 'Phòng cháy, chữa cháy', 13, true, 'MEDIUM', ARRAY['phòng cháy', 'chữa cháy', 'cứu nạn, cứu hộ'], CURRENT_TIMESTAMP),
('ENVIRONMENT', 'Môi trường', 14, true, 'MEDIUM', ARRAY['môi trường', 'chất thải', 'tài nguyên nước', 'khí thải'], CURRENT_TIMESTAMP),
('PERSONAL_DATA', 'Dữ liệu cá nhân', 15, true, 'MEDIUM', ARRAY['dữ liệu cá nhân', 'thông tin cá nhân'], CURRENT_TIMESTAMP),
('DIGITAL', 'Công nghệ thông tin, AI', 16, true, 'MEDIUM', ARRAY['trí tuệ nhân tạo', 'chuyển đổi số', 'công nghệ thông tin', 'giao dịch điện tử', 'an ninh mạng', 'chữ ký số'], CURRENT_TIMESTAMP),
('CIVIL', 'Dân sự, hợp đồng', 17, false, 'MEDIUM', ARRAY['dân sự', 'công chứng', 'chứng thực', 'giao dịch bảo đảm'], CURRENT_TIMESTAMP),
('TRADE', 'Thương mại', 18, false, 'LOW', ARRAY['thương mại', 'xuất khẩu', 'nhập khẩu', 'hải quan', 'cạnh tranh', 'quảng cáo'], CURRENT_TIMESTAMP),
('IP', 'Sở hữu trí tuệ', 19, false, 'LOW', ARRAY['sở hữu trí tuệ', 'nhãn hiệu', 'quyền tác giả', 'sáng chế'], CURRENT_TIMESTAMP),
('PROCEDURE', 'Tố tụng, xử lý vi phạm', 20, false, 'LOW', ARRAY['tố tụng', 'thi hành án', 'trọng tài thương mại', 'hòa giải', 'xử phạt vi phạm hành chính'], CURRENT_TIMESTAMP);
