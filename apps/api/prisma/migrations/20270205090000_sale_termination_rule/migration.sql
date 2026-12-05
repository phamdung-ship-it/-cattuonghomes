-- Khối cancellations / unit changes / liquidations go through the approval centre (dac-ta KD §12.2), decided by the head of sales.
INSERT INTO "approval_rule" ("code", "name", "percent_base", "active", "created_at", "updated_at")
VALUES ('SALE_TERMINATION', 'Hủy giao dịch – đổi căn – đổi khách – thanh lý hợp đồng (dự án Khối)', NULL, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;
INSERT INTO "approval_tier" ("id", "rule_code", "sort_order", "max_amount", "max_percent", "either_limit", "steps")
SELECT gen_random_uuid(), 'SALE_TERMINATION', 0, NULL, NULL, false, ARRAY['HOME-SAL-01']
WHERE NOT EXISTS (SELECT 1 FROM "approval_tier" t WHERE t.rule_code = 'SALE_TERMINATION');
