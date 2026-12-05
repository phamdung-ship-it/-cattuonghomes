-- Sign-up form fields of the Khối's «Đăng ký mua / thuê – giữ chỗ».
ALTER TABLE "sale_booking"
  ADD COLUMN "notice_id" UUID,
  ADD COLUMN "seller_source" TEXT NOT NULL DEFAULT 'DIRECT',
  ADD COLUMN "referrer_id" UUID,
  ADD COLUMN "referrer_staff" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "finish_value" DECIMAL(18,0) NOT NULL DEFAULT 0,
  ADD COLUMN "docs_due_on" DATE,
  ADD COLUMN "papers_returned_on" DATE;
UPDATE "sale_booking" SET "seller_source" = 'AGENCY' WHERE "agent_id" IS NOT NULL;
