-- CTG One SCR-P05-01…05: duties get code, basis, area, severity, internal lead time, reminders, schedules and a checklist;
-- each period is filed component by component and checked line by line. Existing rows keep their values.
ALTER TABLE "compliance_task"
  ADD COLUMN "code" TEXT,
  ADD COLUMN "basis_kind" TEXT NOT NULL DEFAULT 'LAW',
  ADD COLUMN "area" TEXT NOT NULL DEFAULT 'GENERAL',
  ADD COLUMN "severity" TEXT NOT NULL DEFAULT 'MEDIUM',
  ADD COLUMN "description" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "internal_lead_days" INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN "remind_before" INTEGER[] DEFAULT ARRAY[10, 5]::INTEGER[],
  ADD COLUMN "max_reminders" INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN "schedules" JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN "paused_at" TIMESTAMP(3),
  ADD COLUMN "receiver" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "channel" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "form_name" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "receipt_required" BOOLEAN NOT NULL DEFAULT false;

UPDATE "compliance_task" t SET "code" = x.code FROM (
  SELECT id, 'NV-' || to_char(created_at, 'YYYY') || '-' || lpad(row_number() OVER (PARTITION BY to_char(created_at, 'YYYY') ORDER BY created_at, id)::text, 4, '0') AS code
  FROM "compliance_task"
) x WHERE t.id = x.id;
CREATE UNIQUE INDEX "compliance_task_code_key" ON "compliance_task"("code");

ALTER TABLE "compliance_period"
  ADD COLUMN "internal_due_on" DATE,
  ADD COLUMN "schedule_code" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "requested_at" TIMESTAMP(3),
  ADD COLUMN "reminder_count" INTEGER NOT NULL DEFAULT 0;
UPDATE "compliance_period" SET "internal_due_on" = "due_on" - 5;

CREATE TABLE "compliance_checklist_item" (
  "id" UUID NOT NULL,
  "task_id" UUID NOT NULL,
  "ord" INTEGER NOT NULL DEFAULT 0,
  "name" TEXT NOT NULL,
  "evidence_kind" TEXT NOT NULL DEFAULT 'REPORT',
  "required" BOOLEAN NOT NULL DEFAULT true,
  "check_rule" TEXT NOT NULL DEFAULT '',
  CONSTRAINT "compliance_checklist_item_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "compliance_checklist_item_task_id_idx" ON "compliance_checklist_item"("task_id");
ALTER TABLE "compliance_checklist_item" ADD CONSTRAINT "compliance_checklist_item_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "compliance_task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "compliance_submission" (
  "id" UUID NOT NULL,
  "period_id" UUID NOT NULL,
  "item_id" UUID,
  "receipt_no" TEXT NOT NULL DEFAULT '',
  "doc_no" TEXT NOT NULL DEFAULT '',
  "submitted_on" DATE,
  "submitter_name" TEXT NOT NULL DEFAULT '',
  "note" TEXT NOT NULL DEFAULT '',
  "created_by_id" UUID NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "compliance_submission_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "compliance_submission_period_id_idx" ON "compliance_submission"("period_id");
ALTER TABLE "compliance_submission" ADD CONSTRAINT "compliance_submission_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "compliance_period"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "compliance_submission" ADD CONSTRAINT "compliance_submission_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "compliance_checklist_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- A period filed before this change becomes one submission, so its receipt shows in the new «Các lần nộp» list.
INSERT INTO "compliance_submission" ("id", "period_id", "receipt_no", "submitted_on", "note", "created_by_id", "created_at")
SELECT gen_random_uuid(), p.id, p.receipt_no, p.submitted_on, p.note, p.submitted_by_id, p.updated_at
FROM "compliance_period" p WHERE p.submitted_on IS NOT NULL AND p.submitted_by_id IS NOT NULL;

CREATE TABLE "compliance_check" (
  "id" UUID NOT NULL,
  "period_id" UUID NOT NULL,
  "item_id" UUID NOT NULL,
  "result" TEXT NOT NULL,
  "checked_by_id" UUID NOT NULL,
  "checked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "compliance_check_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "compliance_check_period_id_item_id_key" ON "compliance_check"("period_id", "item_id");
ALTER TABLE "compliance_check" ADD CONSTRAINT "compliance_check_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "compliance_period"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "compliance_check" ADD CONSTRAINT "compliance_check_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "compliance_checklist_item"("id") ON DELETE CASCADE ON UPDATE CASCADE;
