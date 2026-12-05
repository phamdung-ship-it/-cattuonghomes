CREATE TABLE "sale_collect_plan" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "project_code" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "note" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID NOT NULL,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "sale_collect_plan_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "sale_collect_plan_code_key" ON "sale_collect_plan"("code");

CREATE TABLE "sale_collect_plan_line" (
    "id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "contract_id" UUID,
    "project_code" TEXT NOT NULL,
    "unit_code" TEXT NOT NULL,
    "customer" TEXT NOT NULL DEFAULT '',
    "debt_left" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "expected" DECIMAL(18,0) NOT NULL,
    "expected_on" DATE NOT NULL,
    "basis" TEXT NOT NULL DEFAULT 'SCHEDULE',
    "ability" TEXT NOT NULL DEFAULT 'MID',
    "note" TEXT NOT NULL DEFAULT '',
    "miss_reason" TEXT NOT NULL DEFAULT '',
    CONSTRAINT "sale_collect_plan_line_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "sale_collect_plan_line_plan_id_idx" ON "sale_collect_plan_line"("plan_id");
ALTER TABLE "sale_collect_plan_line" ADD CONSTRAINT "sale_collect_plan_line_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "sale_collect_plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
