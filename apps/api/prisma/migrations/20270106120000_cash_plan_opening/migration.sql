-- FIN-15A «Số dư kế hoạch» of the Khối's Tài chính – Kế toán app.
CREATE TABLE "cash_plan_opening" (
    "id" UUID NOT NULL,
    "entity_code" TEXT NOT NULL DEFAULT '',
    "month" TEXT NOT NULL,
    "round" INTEGER NOT NULL DEFAULT 1,
    "amount" DECIMAL(18,0) NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "cash_plan_opening_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "cash_plan_opening_entity_code_month_round_key" ON "cash_plan_opening"("entity_code", "month", "round");
CREATE INDEX "cash_plan_opening_month_idx" ON "cash_plan_opening"("month");
