-- HCNS registers kept as plain forms, and the approval lines of those that need one.
CREATE TABLE "ops_record" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "data" JSONB NOT NULL DEFAULT '{}',
    "owner_id" UUID NOT NULL,
    "request_id" UUID,
    "search" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ops_record_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ops_record_kind_code_key" ON "ops_record"("kind", "code");
CREATE INDEX "ops_record_kind_status_idx" ON "ops_record"("kind", "status");

INSERT INTO "approval_rule" ("code", "name", "percent_base", "active", "created_at", "updated_at") VALUES
  ('OPS_STATIONERY', 'Đơn đặt văn phòng phẩm tháng', NULL, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('OPS_ASSET_REQUEST', 'Đơn xin cấp tài sản', NULL, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('OPS_EVENT', 'Phiếu tạo sự kiện', NULL, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('OPS_DECISION', 'Quyết định nhân sự', NULL, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;
INSERT INTO "approval_tier" ("id", "rule_code", "sort_order", "max_amount", "max_percent", "either_limit", "steps")
SELECT gen_random_uuid(), r.code, 0, NULL, NULL, false, r.steps
FROM (VALUES
  ('OPS_STATIONERY', ARRAY['MANAGER']),
  ('OPS_ASSET_REQUEST', ARRAY['HOME-ADM-01']),
  ('OPS_EVENT', ARRAY['HOME-ADM-01']),
  ('OPS_DECISION', ARRAY['CHECK:HOME-ADM-01', 'HOME-BOD-01'])
) AS r(code, steps)
WHERE NOT EXISTS (SELECT 1 FROM "approval_tier" t WHERE t.rule_code = r.code);

-- The symbols the timesheet grid already prints, so «Danh mục ký hiệu công» starts from what people see.
INSERT INTO "ops_record" ("id", "kind", "code", "status", "data", "owner_id", "search", "updated_at")
SELECT gen_random_uuid(), 'attendance_code', c.code, 'ACTIVE', jsonb_build_object('code', c.code, 'name', c.name, 'days', c.days, 'hours', c.hours, 'grp', c.grp, 'unpaid', c.unpaid), '00000000-0000-0000-0000-000000000000', c.s, CURRENT_TIMESTAMP
FROM (VALUES
  ('✓', 'Đi làm', 1, 8, 'Đi làm', false, '✓ di lam'),
  ('✓*', 'Chấm công ngoài văn phòng', 1, 8, 'Đi làm', false, '✓* cham cong ngoai van phong'),
  ('CT', 'Công tác', 1, 8, 'Đi làm', false, 'ct cong tac'),
  ('TX', 'Làm việc từ xa', 1, 8, 'Đi làm', false, 'tx lam viec tu xa'),
  ('P', 'Nghỉ phép năm', 1, 8, 'Nghỉ có lương', false, 'p nghi phep nam'),
  ('Ô', 'Nghỉ ốm', 1, 8, 'Nghỉ chế độ', false, 'o nghi om'),
  ('R', 'Nghỉ việc riêng có lương', 1, 8, 'Nghỉ có lương', false, 'r nghi viec rieng co luong'),
  ('KL', 'Nghỉ không lương', 0, 0, 'Nghỉ không lương', true, 'kl nghi khong luong')
) AS c(code, name, days, hours, grp, unpaid, s)
ON CONFLICT ("kind", "code") DO NOTHING;
