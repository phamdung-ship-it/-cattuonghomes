-- dac-ta KD fix 11: handover and GCN notices name their units, go through approval, and move the due date of the
-- installment tied to the event; `applied` keeps the old dates so a cancelled notice puts them back.
ALTER TABLE "sale_handover_notice" ADD COLUMN "unit_ids" TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE "sale_handover_notice" ADD COLUMN "notice_on" DATE;
ALTER TABLE "sale_handover_notice" ADD COLUMN "pay_from" TEXT NOT NULL DEFAULT 'HANDOVER';
ALTER TABLE "sale_handover_notice" ADD COLUMN "pay_days" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "sale_handover_notice" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'DRAFT';
ALTER TABLE "sale_handover_notice" ADD COLUMN "approval_request_id" UUID;
ALTER TABLE "sale_handover_notice" ADD COLUMN "applied" JSONB NOT NULL DEFAULT '[]';
UPDATE "sale_handover_notice" SET "status" = CASE WHEN "cancelled_at" IS NOT NULL THEN 'CANCELLED' WHEN "issued_on" IS NOT NULL THEN 'ISSUED' ELSE 'DRAFT' END, "notice_on" = "issued_on";

INSERT INTO "approval_rule" ("code", "name", "percent_base", "active", "created_at", "updated_at") VALUES
  ('SALE_HANDOVER_NOTICE', 'Thông báo bàn giao căn hộ, bàn giao Giấy chứng nhận', NULL, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;
INSERT INTO "approval_tier" ("id", "rule_code", "sort_order", "max_amount", "max_percent", "either_limit", "steps")
SELECT gen_random_uuid(), 'SALE_HANDOVER_NOTICE', 0, NULL, NULL, false, ARRAY['HOME-SAL-01']
WHERE NOT EXISTS (SELECT 1 FROM "approval_tier" t WHERE t.rule_code = 'SALE_HANDOVER_NOTICE');
