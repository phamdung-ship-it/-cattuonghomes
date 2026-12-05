ALTER TABLE "cash_flow_group" ADD COLUMN "parent_code" TEXT, ADD COLUMN "pay_rule" TEXT;
ALTER TABLE "spend_request" ADD COLUMN "category" TEXT, ADD COLUMN "approved_amount" DECIMAL(18,0), ADD COLUMN "priority" TEXT NOT NULL DEFAULT '', ADD COLUMN "invoice_no" TEXT NOT NULL DEFAULT '', ADD COLUMN "return_reason" TEXT, ADD COLUMN "auto_approved" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "legacy_ref" TEXT;
CREATE UNIQUE INDEX "spend_request_legacy_ref_key" ON "spend_request"("legacy_ref");
ALTER TABLE "spend_payment" ADD COLUMN "counterparty" TEXT NOT NULL DEFAULT '', ADD COLUMN "legacy_ref" TEXT;
CREATE UNIQUE INDEX "spend_payment_legacy_ref_key" ON "spend_payment"("legacy_ref");
UPDATE "spend_request" s SET "category" = l."category" FROM "cash_plan_line" l WHERE s."plan_line_id" = l."id";
