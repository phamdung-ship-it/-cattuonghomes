-- «Thông báo khách hàng» of the Khối's app.
CREATE TABLE "sale_customer_notice" (
  "id" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "audience" TEXT NOT NULL,
  "channel" TEXT NOT NULL,
  "project_code" TEXT,
  "block" TEXT NOT NULL DEFAULT '',
  "content" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "recipients" INTEGER NOT NULL DEFAULT 0,
  "listed_at" TIMESTAMP(3),
  "decided_by_id" UUID,
  "created_by_id" UUID NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sale_customer_notice_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "sale_customer_notice_code_key" ON "sale_customer_notice"("code");
