-- AlterEnum
-- IF NOT EXISTS: a copy may already carry the value.
ALTER TYPE "BudgetScope" ADD VALUE IF NOT EXISTS 'BAN';

-- AlterTable
ALTER TABLE "budget_line" ADD COLUMN     "months" DECIMAL(18,0)[] DEFAULT ARRAY[]::DECIMAL(18,0)[],
ADD COLUMN     "pending_months" DECIMAL(18,0)[] DEFAULT ARRAY[]::DECIMAL(18,0)[];

-- AlterTable
ALTER TABLE "sale_price_list" ADD COLUMN     "market_comps" JSONB NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "sale_setting" ADD COLUMN     "ops_rules" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "spend_request" ADD COLUMN     "papers_due" DATE,
ADD COLUMN     "phone_approved_on" DATE,
ADD COLUMN     "urgent" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "sale_ban_kpi_month" (
    "month" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "closed_at" TIMESTAMP(3),
    "closed_by_id" UUID,
    "approval_request_id" UUID,
    "approved_at" TIMESTAMP(3),
    "sent_at" TIMESTAMP(3),
    "sent_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_ban_kpi_month_pkey" PRIMARY KEY ("month")
);

-- CreateTable
CREATE TABLE "sale_ban_kpi" (
    "id" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "position_code" TEXT NOT NULL,
    "items" JSONB NOT NULL DEFAULT '[]',
    "newcomer" BOOLEAN NOT NULL DEFAULT false,
    "score" DECIMAL(7,2),
    "pay_rate" DECIMAL(7,2),
    "assigned_at" TIMESTAMP(3),
    "ack_at" TIMESTAMP(3),
    "confirmed_at" TIMESTAMP(3),
    "complaint" TEXT NOT NULL DEFAULT '',
    "answer" TEXT NOT NULL DEFAULT '',
    "adjust_note" TEXT NOT NULL DEFAULT '',
    "remark" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_ban_kpi_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_ban_plan" (
    "year" INTEGER NOT NULL,
    "months" JSONB NOT NULL DEFAULT '[]',
    "note" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "approval_request_id" UUID,
    "approved_at" TIMESTAMP(3),
    "updated_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_ban_plan_pkey" PRIMARY KEY ("year")
);

-- CreateTable
CREATE TABLE "sale_ban_report" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "week_of" DATE,
    "locked_at" TIMESTAMP(3),
    "figures" JSONB NOT NULL DEFAULT '{}',
    "risks" JSONB NOT NULL DEFAULT '[]',
    "proposals" JSONB NOT NULL DEFAULT '[]',
    "focus" TEXT NOT NULL DEFAULT '',
    "event" TEXT NOT NULL DEFAULT '',
    "impact" TEXT NOT NULL DEFAULT '',
    "done" TEXT NOT NULL DEFAULT '',
    "proposal" TEXT NOT NULL DEFAULT '',
    "provisional" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "sent_at" TIMESTAMP(3),
    "sent_by_id" UUID,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_ban_report_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_doc_loan" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "project_code" TEXT NOT NULL,
    "unit_id" UUID,
    "document" TEXT NOT NULL,
    "borrower_id" UUID NOT NULL,
    "purpose" TEXT NOT NULL,
    "outside" BOOLEAN NOT NULL DEFAULT false,
    "lent_on" DATE NOT NULL,
    "due_on" DATE NOT NULL,
    "returned_on" DATE,
    "note" TEXT NOT NULL DEFAULT '',
    "search" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_doc_loan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_change_log" (
    "id" BIGSERIAL NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "table_name" TEXT NOT NULL,
    "row_id" UUID NOT NULL,
    "unit_id" UUID,
    "contract_id" UUID,
    "lease_id" UUID,
    "field" TEXT NOT NULL,
    "before" TEXT,
    "after" TEXT,

    CONSTRAINT "sale_change_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_ban_lock" (
    "month" TEXT NOT NULL,
    "locked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "locked_by_id" UUID NOT NULL,

    CONSTRAINT "sale_ban_lock_pkey" PRIMARY KEY ("month")
);

-- CreateTable
CREATE TABLE "sale_ban_unlock" (
    "id" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'IN_APPROVAL',
    "approval_request_id" UUID,
    "until" TIMESTAMP(3),
    "requested_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sale_ban_unlock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_ban_export" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "project_code" TEXT,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'IN_APPROVAL',
    "approval_request_id" UUID,
    "approved_at" TIMESTAMP(3),
    "downloaded_at" TIMESTAMP(3),
    "requested_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sale_ban_export_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_stock_check" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "project_code" TEXT NOT NULL,
    "as_of" DATE NOT NULL,
    "lines" JSONB NOT NULL DEFAULT '[]',
    "note" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "finance_by_id" UUID,
    "finance_at" TIMESTAMP(3),
    "finance_note" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_stock_check_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_bulk_deal" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "project_code" TEXT NOT NULL,
    "customer_id" UUID NOT NULL,
    "items" JSONB NOT NULL DEFAULT '[]',
    "terms" TEXT NOT NULL DEFAULT '',
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "approval_request_id" UUID,
    "approved_at" TIMESTAMP(3),
    "valid_until" DATE,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_bulk_deal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sale_ban_kpi_user_id_idx" ON "sale_ban_kpi"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "sale_ban_kpi_month_user_id_key" ON "sale_ban_kpi"("month", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "sale_ban_report_code_key" ON "sale_ban_report"("code");

-- CreateIndex
CREATE UNIQUE INDEX "sale_ban_report_kind_week_of_key" ON "sale_ban_report"("kind", "week_of");

-- CreateIndex
CREATE UNIQUE INDEX "sale_doc_loan_code_key" ON "sale_doc_loan"("code");

-- CreateIndex
CREATE INDEX "sale_doc_loan_project_code_idx" ON "sale_doc_loan"("project_code");

-- CreateIndex
CREATE INDEX "sale_change_log_unit_id_idx" ON "sale_change_log"("unit_id");

-- CreateIndex
CREATE INDEX "sale_change_log_contract_id_idx" ON "sale_change_log"("contract_id");

-- CreateIndex
CREATE INDEX "sale_change_log_lease_id_idx" ON "sale_change_log"("lease_id");

-- CreateIndex
CREATE INDEX "sale_ban_unlock_month_idx" ON "sale_ban_unlock"("month");

-- CreateIndex
CREATE UNIQUE INDEX "sale_ban_export_code_key" ON "sale_ban_export"("code");

-- CreateIndex
CREATE UNIQUE INDEX "sale_stock_check_code_key" ON "sale_stock_check"("code");

-- CreateIndex
CREATE INDEX "sale_stock_check_project_code_idx" ON "sale_stock_check"("project_code");

-- CreateIndex
CREATE UNIQUE INDEX "sale_bulk_deal_code_key" ON "sale_bulk_deal"("code");

-- CreateIndex
CREATE INDEX "sale_bulk_deal_customer_id_idx" ON "sale_bulk_deal"("customer_id");


-- Quy chế Ban Điều 23.4: every change of price, status and debt keeps its before and after, whatever code path made it.
CREATE OR REPLACE FUNCTION sale_change_log_write() RETURNS trigger AS $$
DECLARE
  col text;
  o text;
  n text;
  unit uuid;
  contract uuid;
  lease uuid;
BEGIN
  IF TG_TABLE_NAME = 'sale_unit' THEN
    unit := NEW.id;
  ELSIF TG_TABLE_NAME = 'sale_contract' THEN
    unit := NEW.unit_id;
    contract := NEW.id;
  ELSIF TG_TABLE_NAME = 'sale_installment' THEN
    contract := NEW.contract_id;
    SELECT c.unit_id INTO unit FROM sale_contract c WHERE c.id = NEW.contract_id;
  ELSIF TG_TABLE_NAME = 'sale_lease_period' THEN
    lease := NEW.lease_id;
  END IF;
  FOREACH col IN ARRAY TG_ARGV LOOP
    o := to_jsonb(OLD) ->> col;
    n := to_jsonb(NEW) ->> col;
    IF o IS DISTINCT FROM n THEN
      INSERT INTO sale_change_log (at, table_name, row_id, unit_id, contract_id, lease_id, field, before, after)
      VALUES (clock_timestamp(), TG_TABLE_NAME, NEW.id, unit, contract, lease, col, o, n);
    END IF;
  END LOOP;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER sale_unit_change_log AFTER UPDATE ON sale_unit FOR EACH ROW EXECUTE FUNCTION sale_change_log_write('status', 'list_price', 'group');
CREATE TRIGGER sale_contract_change_log AFTER UPDATE ON sale_contract FOR EACH ROW EXECUTE FUNCTION sale_change_log_write('status', 'price', 'discount', 'total');
CREATE TRIGGER sale_installment_change_log AFTER UPDATE ON sale_installment FOR EACH ROW EXECUTE FUNCTION sale_change_log_write('amount', 'due_on', 'paid_amount', 'waived');
CREATE TRIGGER sale_lease_period_change_log AFTER UPDATE ON sale_lease_period FOR EACH ROW EXECUTE FUNCTION sale_change_log_write('amount', 'due_on', 'paid_amount');

-- QT-19: the Giám đốc Ban keeps the minutes of the Ban's monthly meeting.
UPDATE "position" SET "permissions" = array_append("permissions", 'ops.meetings') WHERE "code" = 'HOME-BKD-01' AND NOT ('ops.meetings' = ANY("permissions"));

-- QT-19: monthly meeting on the first Monday (always before the 7th), quarterly one chaired by the CEO.
INSERT INTO "meeting_series" ("id", "kind", "title", "cadence", "weekday", "starts_at", "duration_min", "chair_seat", "attendees", "agenda", "sort_order")
SELECT gen_random_uuid(), 'OTHER', 'Họp tháng Ban Dự án Kinh doanh', 'MONTHLY', 1, '08:30', 120, 'HOME-BKD-01', 'Cả Ban Dự án Kinh doanh', 'Kết quả KPI, hoa hồng, đối soát, tốc độ bán theo nhóm, đề xuất điều chỉnh giá, kế hoạch tháng sau', 90
WHERE NOT EXISTS (SELECT 1 FROM "meeting_series" WHERE "title" = 'Họp tháng Ban Dự án Kinh doanh');
INSERT INTO "meeting_series" ("id", "kind", "title", "cadence", "weekday", "starts_at", "duration_min", "chair_seat", "attendees", "agenda", "sort_order")
SELECT gen_random_uuid(), 'OTHER', 'Họp quý Ban Dự án Kinh doanh (Tổng giám đốc chủ trì)', 'QUARTERLY', 2, '08:30', 180, 'HOME-BOD-01', 'Tổng giám đốc, Giám đốc Ban, Kế toán Ban', 'Đánh giá tồn kho, phân nhóm lại sản phẩm, hiệu quả chính sách, đề xuất điều chỉnh', 91
WHERE NOT EXISTS (SELECT 1 FROM "meeting_series" WHERE "title" = 'Họp quý Ban Dự án Kinh doanh (Tổng giám đốc chủ trì)');
