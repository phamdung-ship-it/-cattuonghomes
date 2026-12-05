-- FIN-03 / FIN-05 «Kế hoạch thu / chi tháng» of the Khối's Tài chính – Kế toán app, on the existing cash plan lines.
ALTER TABLE "cash_plan_line" ADD COLUMN "planned" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "cash_plan_line" ADD COLUMN "entity_code" TEXT;
ALTER TABLE "cash_plan_line" ADD COLUMN "round" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "cash_plan_line" ADD COLUMN "counterparty" TEXT NOT NULL DEFAULT '';
ALTER TABLE "cash_plan_line" ADD COLUMN "expected_on" DATE;
ALTER TABLE "cash_plan_line" ADD COLUMN "approved_amount" DECIMAL(18,0);
ALTER TABLE "cash_plan_line" ADD COLUMN "approval_request_id" UUID;
ALTER TABLE "cash_plan_line" ADD COLUMN "approved_at" TIMESTAMP(3);
ALTER TABLE "cash_plan_line" ADD COLUMN "created_by_id" UUID;
CREATE INDEX "cash_plan_line_planned_direction_month_idx" ON "cash_plan_line"("planned", "direction", "month");
