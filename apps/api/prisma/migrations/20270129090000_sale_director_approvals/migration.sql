ALTER TABLE "sale_appendix" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'DRAFT', ADD COLUMN "approval_request_id" UUID;
-- Appendices drawn before the approval step existed keep the right to be signed.
UPDATE "sale_appendix" SET "status" = CASE WHEN "signed_on" IS NULL THEN 'APPROVED' ELSE 'SIGNED' END;

ALTER TABLE "sale_collect_plan" ADD COLUMN "approval_request_id" UUID;
ALTER TABLE "sale_customer_notice" ADD COLUMN "approval_request_id" UUID;
ALTER TABLE "sale_notice" ADD COLUMN "approval_request_id" UUID;
-- Waiting on the old seat check, which the approval centre never saw: back to draft, to be sent again through it.
UPDATE "sale_collect_plan" SET "status" = 'DRAFT' WHERE "status" = 'PENDING';
UPDATE "sale_customer_notice" SET "status" = 'DRAFT' WHERE "status" = 'PENDING';

INSERT INTO "approval_rule" ("code", "name", "percent_base", "active", "created_at", "updated_at") VALUES
  ('SALE_NOTICE', 'Thông báo mở bán, cho thuê căn hộ', NULL, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('SALE_COLLECT_PLAN', 'Kế hoạch thu tháng', NULL, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('SALE_CUSTOMER_NOTICE', 'Thông báo khách hàng', NULL, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('SALE_CONTRACT_SIGN', 'Duyệt và chuyển hợp đồng mua bán sang Đã ký', NULL, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('SALE_APPENDIX', 'Phụ lục hợp đồng mua bán (Trưởng phòng Kinh doanh duyệt)', NULL, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('SALE_APPENDIX_BOD', 'Phụ lục hợp đồng mua bán (Giám đốc Khối duyệt)', NULL, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('SALE_APPENDIX_BOARD', 'Phụ lục hợp đồng mua bán (Chủ tịch HĐQT duyệt)', NULL, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;
INSERT INTO "approval_tier" ("id", "rule_code", "sort_order", "max_amount", "max_percent", "either_limit", "steps")
SELECT gen_random_uuid(), r.code, 0, NULL, NULL, false, r.steps
FROM (VALUES
  ('SALE_NOTICE', ARRAY['HOME-SAL-01']),
  ('SALE_COLLECT_PLAN', ARRAY['HOME-SAL-01']),
  ('SALE_CUSTOMER_NOTICE', ARRAY['HOME-SAL-01']),
  ('SALE_CONTRACT_SIGN', ARRAY['HOME-SAL-01']),
  ('SALE_APPENDIX', ARRAY['HOME-SAL-01']),
  ('SALE_APPENDIX_BOD', ARRAY['HOME-BOD-01']),
  ('SALE_APPENDIX_BOARD', ARRAY['HOME-BOD-01', 'GROUP_BOARD'])
) AS r(code, steps)
WHERE NOT EXISTS (SELECT 1 FROM "approval_tier" t WHERE t.rule_code = r.code);
