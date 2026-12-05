-- «Chỉ tiêu kinh doanh – KPI» of the Khối's app.
CREATE TABLE "sale_target" (
  "id" UUID NOT NULL,
  "month" TEXT NOT NULL,
  "project_code" TEXT,
  "user_id" UUID,
  "units" INTEGER NOT NULL DEFAULT 0,
  "signed_value" DECIMAL(18,0) NOT NULL DEFAULT 0,
  "collected" DECIMAL(18,0) NOT NULL DEFAULT 0,
  "note" TEXT NOT NULL DEFAULT '',
  "created_by_id" UUID NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "sale_target_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "sale_target_month_idx" ON "sale_target"("month");
