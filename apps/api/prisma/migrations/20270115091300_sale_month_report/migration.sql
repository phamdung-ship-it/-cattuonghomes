-- «Báo cáo điều hành tháng»: closed figures and remarks.
CREATE TABLE "sale_month_report" (
  "id" UUID NOT NULL,
  "month" TEXT NOT NULL,
  "project_code" TEXT NOT NULL DEFAULT '',
  "figures" JSONB,
  "note" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "closed_at" TIMESTAMP(3),
  "submitted_at" TIMESTAMP(3),
  "created_by_id" UUID NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sale_month_report_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "sale_month_report_month_project_code_key" ON "sale_month_report"("month", "project_code");
