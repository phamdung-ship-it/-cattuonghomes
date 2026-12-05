-- AlterTable
ALTER TABLE "cash_plan_line" ADD COLUMN     "annual_plan_id" UUID,
ADD COLUMN     "parent_id" UUID,
ADD COLUMN     "superseded_at" TIMESTAMP(3),
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "annual_plan" (
    "id" UUID NOT NULL,
    "entity_code" TEXT NOT NULL,
    "fiscal_year" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "opening" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "revenue" JSONB NOT NULL DEFAULT '{}',
    "costs" JSONB NOT NULL DEFAULT '{}',
    "balance_sheet" JSONB NOT NULL DEFAULT '{}',
    "note" TEXT NOT NULL DEFAULT '',
    "approval_request_id" UUID,
    "approved_at" TIMESTAMP(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "annual_plan_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "annual_plan_fiscal_year_idx" ON "annual_plan"("fiscal_year");

-- CreateIndex
CREATE UNIQUE INDEX "annual_plan_entity_code_fiscal_year_version_key" ON "annual_plan"("entity_code", "fiscal_year", "version");

-- CreateIndex
CREATE INDEX "cash_plan_line_annual_plan_id_idx" ON "cash_plan_line"("annual_plan_id");

-- AddForeignKey
ALTER TABLE "cash_plan_line" ADD CONSTRAINT "cash_plan_line_annual_plan_id_fkey" FOREIGN KEY ("annual_plan_id") REFERENCES "annual_plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- FIN-AN01: a legal entity's annual plan is controlled by the chief accountant, then approved, as the Khối's app does.
INSERT INTO "approval_rule" ("code", "name", "percent_base", "active", "created_at", "updated_at")
VALUES ('ANNUAL_PLAN', 'Kế hoạch tài chính năm của pháp nhân', NULL, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;
INSERT INTO "approval_tier" ("id", "rule_code", "sort_order", "max_amount", "max_percent", "either_limit", "steps")
SELECT gen_random_uuid(), 'ANNUAL_PLAN', 0, NULL, NULL, false, ARRAY['CHECK:HOME-FIN-01', 'HOME-BOD-01']
WHERE NOT EXISTS (SELECT 1 FROM "approval_tier" WHERE "rule_code" = 'ANNUAL_PLAN');
