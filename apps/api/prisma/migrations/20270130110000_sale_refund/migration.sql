-- dac-ta KD fix 8 «Đề xuất hoàn tiền – đối trừ»: proposed on a contract, approved by the head of sales (or the director),
-- carried out by accounting with its voucher, and closed by the payment voucher that pays it.
CREATE TABLE "sale_refund" (
  "id" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "contract_id" UUID NOT NULL,
  "to_contract_id" UUID,
  "amount" DECIMAL(18,0) NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "approval_request_id" UUID,
  "done_voucher" TEXT NOT NULL DEFAULT '',
  "done_on" DATE,
  "done_by_id" UUID,
  "payment_id" UUID,
  "created_by_id" UUID NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sale_refund_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "sale_refund_code_key" ON "sale_refund"("code");
CREATE UNIQUE INDEX "sale_refund_payment_id_key" ON "sale_refund"("payment_id");
CREATE INDEX "sale_refund_contract_id_idx" ON "sale_refund"("contract_id");

INSERT INTO "approval_rule" ("code", "name", "percent_base", "active", "created_at", "updated_at") VALUES
  ('SALE_REFUND', 'Đề xuất hoàn tiền – đối trừ công nợ', NULL, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;
INSERT INTO "approval_tier" ("id", "rule_code", "sort_order", "max_amount", "max_percent", "either_limit", "steps")
SELECT gen_random_uuid(), 'SALE_REFUND', 0, NULL, NULL, false, ARRAY['HOME-SAL-01']
WHERE NOT EXISTS (SELECT 1 FROM "approval_tier" t WHERE t.rule_code = 'SALE_REFUND');
