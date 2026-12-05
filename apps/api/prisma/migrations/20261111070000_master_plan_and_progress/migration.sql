-- CreateEnum
CREATE TYPE "ScheduleTrack" AS ENUM ('LEGAL', 'DESIGN', 'TENDER', 'CONSTRUCTION', 'SALES', 'HANDOVER');

-- CreateEnum
CREATE TYPE "WeeklyReportStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'RETURNED');

-- CreateTable
CREATE TABLE "schedule_task" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "track" "ScheduleTrack" NOT NULL,
    "parent_id" UUID,
    "work_code" TEXT,
    "package_code" TEXT,
    "item_code" TEXT,
    "name" TEXT NOT NULL,
    "owner_position" TEXT,
    "starts_on" DATE,
    "ends_on" DATE,
    "milestone" BOOLEAN NOT NULL DEFAULT false,
    "weight" DECIMAL(18,2),
    "predecessors" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "schedule_task_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plan_baseline" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "tasks" JSONB NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plan_baseline_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "progress_update" (
    "id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "week_of" DATE NOT NULL,
    "percent" INTEGER NOT NULL,
    "note" TEXT,
    "updated_by" UUID NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "progress_update_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "weekly_report" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "week_of" DATE NOT NULL,
    "status" "WeeklyReportStatus" NOT NULL DEFAULT 'DRAFT',
    "issues" TEXT NOT NULL DEFAULT '',
    "snapshot" JSONB,
    "submitted_by" UUID,
    "submitted_at" TIMESTAMP(3),
    "decided_by" UUID,
    "decided_at" TIMESTAMP(3),
    "decision_note" TEXT,

    CONSTRAINT "weekly_report_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "schedule_task_project_code_sort_order_idx" ON "schedule_task"("project_code", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "plan_baseline_project_code_version_key" ON "plan_baseline"("project_code", "version");

-- CreateIndex
CREATE INDEX "progress_update_week_of_idx" ON "progress_update"("week_of");

-- CreateIndex
CREATE UNIQUE INDEX "progress_update_task_id_week_of_key" ON "progress_update"("task_id", "week_of");

-- CreateIndex
CREATE UNIQUE INDEX "weekly_report_project_code_week_of_key" ON "weekly_report"("project_code", "week_of");

-- AddForeignKey
ALTER TABLE "schedule_task" ADD CONSTRAINT "schedule_task_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_task" ADD CONSTRAINT "schedule_task_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "schedule_task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_baseline" ADD CONSTRAINT "plan_baseline_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "progress_update" ADD CONSTRAINT "progress_update_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "schedule_task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "weekly_report" ADD CONSTRAINT "weekly_report_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Rights for PM-05 / PM-06, by the owners Phụ lục H names: PMO-04 drafts the plan, PMO-01 runs it,
-- signs the baseline and approves the weekly report; site engineers enter progress.
UPDATE "position" SET "permissions" = array_cat("permissions", ARRAY['pm.plan.edit','pm.plan.baseline','pm.progress.update','pm.report.approve']) WHERE "code" = 'HOME-PMO-01';
UPDATE "position" SET "permissions" = array_cat("permissions", ARRAY['pm.plan.edit']) WHERE "code" = 'HOME-PMO-04';
UPDATE "position" SET "permissions" = array_cat("permissions", ARRAY['pm.progress.update']) WHERE "code" IN ('HOME-PMO-05', 'HOME-PMO-06', 'HOME-PMO-07');
