ALTER TYPE "ScheduleTrack" ADD VALUE 'MANAGEMENT' BEFORE 'LEGAL';

CREATE TYPE "TaskState" AS ENUM ('DOING', 'STUCK');

ALTER TABLE "project" ADD COLUMN "t1_on" DATE, ADD COLUMN "months" INTEGER;

ALTER TABLE "schedule_task"
  ADD COLUMN "code" TEXT,
  ADD COLUMN "lot_code" TEXT,
  ADD COLUMN "ai_staff" TEXT,
  ADD COLUMN "doer" TEXT,
  ADD COLUMN "early" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "condition" TEXT,
  ADD COLUMN "state" "TaskState",
  ADD COLUMN "state_note" TEXT,
  ADD COLUMN "state_at" TIMESTAMP(3);

CREATE TABLE "lot" (
  "project_code" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "scope" TEXT NOT NULL DEFAULT '',
  "start_month" INTEGER NOT NULL,
  "end_month" INTEGER NOT NULL,
  "marks" JSONB NOT NULL DEFAULT '[]',
  "contractor" TEXT,
  "budget" DECIMAL(18,0),
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "lot_pkey" PRIMARY KEY ("project_code", "code")
);
ALTER TABLE "lot" ADD CONSTRAINT "lot_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Spec 6.11: the head of PMO and the block director can open any seat's task list.
UPDATE "position" SET "permissions" = array_append("permissions", 'pm.tasks.all')
WHERE "code" IN ('HOME-PMO-01', 'HOME-BOD-01') AND NOT ('pm.tasks.all' = ANY("permissions"));
