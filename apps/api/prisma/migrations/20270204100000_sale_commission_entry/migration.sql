CREATE TABLE "sale_commission_entry" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'MANUAL',
    "period" TEXT NOT NULL,
    "agent_id" UUID NOT NULL,
    "contract_id" UUID,
    "policy_id" UUID,
    "deal_ref" TEXT NOT NULL DEFAULT '',
    "base" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "amount" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "tax" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "net" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "payable" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "paid" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "cond_contract" BOOLEAN NOT NULL DEFAULT false,
    "cond_pay" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'EXPECTED',
    "paid_on" DATE,
    "voucher" TEXT NOT NULL DEFAULT '',
    "confirmed_on" DATE,
    "pay_log" JSONB NOT NULL DEFAULT '[]',
    "note" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_commission_entry_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "sale_commission_entry_code_key" ON "sale_commission_entry"("code");
CREATE INDEX "sale_commission_entry_agent_id_period_idx" ON "sale_commission_entry"("agent_id", "period");
CREATE INDEX "sale_commission_entry_contract_id_idx" ON "sale_commission_entry"("contract_id");
