-- CTG One SCR-P05-08: the Luật 91/2025/QH15 checklist, requirement by system, and the AI's unverified findings.
ALTER TABLE "data_activity"
  ADD COLUMN "ai_findings" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "ai_level" TEXT,
  ADD COLUMN "ai_at" TIMESTAMP(3);

CREATE TABLE "data_check" (
  "id" UUID NOT NULL,
  "activity_id" UUID NOT NULL,
  "requirement" TEXT NOT NULL,
  "result" TEXT NOT NULL DEFAULT '',
  "note" TEXT NOT NULL DEFAULT '',
  "ai_result" TEXT,
  "ai_note" TEXT NOT NULL DEFAULT '',
  "checked_by_id" UUID,
  "checked_at" TIMESTAMP(3),
  CONSTRAINT "data_check_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "data_check_activity_id_requirement_key" ON "data_check"("activity_id", "requirement");
ALTER TABLE "data_check" ADD CONSTRAINT "data_check_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "data_activity"("id") ON DELETE CASCADE ON UPDATE CASCADE;
