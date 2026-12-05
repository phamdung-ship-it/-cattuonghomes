-- CreateEnum
CREATE TYPE "WbsStatus" AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'REPLACED');

-- CreateEnum
CREATE TYPE "MilestoneStatus" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'FILED', 'DONE', 'PAUSED', 'NOT_APPLICABLE');

-- CreateEnum
CREATE TYPE "UpdateStatus" AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'RETURNED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AlertLevel" AS ENUM ('RED', 'YELLOW', 'INFO');

-- CreateEnum
CREATE TYPE "AlertStatus" AS ENUM ('NEW', 'ACKNOWLEDGED', 'WORKING', 'RESOLVED', 'IGNORED', 'AUTO_CLOSED');

-- CreateTable
CREATE TABLE "milestone_def" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "short_name" TEXT NOT NULL DEFAULT '',
    "phase" TEXT NOT NULL,
    "critical" BOOLEAN NOT NULL DEFAULT false,
    "critical_order" INTEGER,
    "proof" TEXT NOT NULL DEFAULT '',
    "procedure" TEXT NOT NULL DEFAULT '',
    "agency" TEXT NOT NULL DEFAULT '',
    "prerequisite" TEXT NOT NULL DEFAULT '',
    "gate" TEXT NOT NULL DEFAULT '',
    "condition" TEXT NOT NULL DEFAULT '',
    "prerequisites" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "components" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "gates" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "doc_types" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "deadline_params" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "allow_batches" BOOLEAN NOT NULL DEFAULT false,
    "per_item" BOOLEAN NOT NULL DEFAULT false,
    "composite" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "milestone_def_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "milestone_constraint" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "start_basis" TEXT NOT NULL DEFAULT '',
    "params" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "condition" TEXT NOT NULL DEFAULT '',
    "per_batch" BOOLEAN NOT NULL DEFAULT false,
    "br_refs" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "milestone_constraint_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "wbs_template_node" (
    "id" UUID NOT NULL,
    "template" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "level" INTEGER NOT NULL,
    "parent_code" TEXT,
    "phase" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "milestones" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "tasks" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "wbs_template_node_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wbs_version" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "template" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" "WbsStatus" NOT NULL DEFAULT 'DRAFT',
    "change_reason" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMP(3),
    "source_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wbs_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wbs_node" (
    "id" UUID NOT NULL,
    "version_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "level" INTEGER NOT NULL,
    "parent_code" TEXT,
    "phase" TEXT,
    "owner_position" TEXT,
    "description" TEXT NOT NULL DEFAULT '',
    "tasks" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "source_id" UUID,

    CONSTRAINT "wbs_node_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_milestone" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "def_code" TEXT NOT NULL,
    "batch" INTEGER NOT NULL DEFAULT 1,
    "display_name" TEXT NOT NULL,
    "wbs_code" TEXT,
    "applicable" BOOLEAN NOT NULL DEFAULT true,
    "not_applicable_reason" TEXT NOT NULL DEFAULT '',
    "owner_position" TEXT,
    "commitment_on" DATE,
    "commitment_doc" TEXT NOT NULL DEFAULT '',
    "deadline_param" TEXT,
    "status" "MilestoneStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "planned_on" DATE,
    "planned_start_on" DATE,
    "forecast_on" DATE,
    "no_forecast_reason" TEXT NOT NULL DEFAULT '',
    "actual_start_on" DATE,
    "actual_on" DATE,
    "proof_id" UUID,
    "reliability" TEXT NOT NULL DEFAULT 'NHAP_TRUC_TIEP',
    "last_update_at" TIMESTAMP(3),
    "task_id" UUID,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT NOT NULL DEFAULT '',
    "source_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "project_milestone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "milestone_update" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "week" TEXT,
    "data_on" DATE NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "status" "UpdateStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_id" UUID,
    "submitted_at" TIMESTAMP(3),
    "decided_by_id" UUID,
    "decided_at" TIMESTAMP(3),
    "decision_note" TEXT NOT NULL DEFAULT '',
    "applied_at" TIMESTAMP(3),
    "source_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "milestone_update_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "milestone_update_line" (
    "id" UUID NOT NULL,
    "update_id" UUID NOT NULL,
    "milestone_id" UUID NOT NULL,
    "unchanged" BOOLEAN NOT NULL DEFAULT false,
    "status" "MilestoneStatus",
    "forecast_on" DATE,
    "no_forecast_reason" TEXT NOT NULL DEFAULT '',
    "actual_start_on" DATE,
    "actual_on" DATE,
    "proof_id" UUID,
    "reason" TEXT NOT NULL DEFAULT '',
    "cause" TEXT,
    "issues" TEXT NOT NULL DEFAULT '',
    "reliability" TEXT NOT NULL DEFAULT 'NHAP_TRUC_TIEP',
    "before" JSONB,
    "source_id" UUID,

    CONSTRAINT "milestone_update_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "parameter" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "value_type" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "unit" TEXT NOT NULL DEFAULT '',
    "duration_unit" TEXT,
    "comparator" TEXT NOT NULL DEFAULT '',
    "basis" TEXT NOT NULL DEFAULT '',
    "br_refs" TEXT NOT NULL DEFAULT '',
    "internal" BOOLEAN NOT NULL DEFAULT false,
    "valid_from" DATE,
    "valid_to" DATE,
    "note" TEXT NOT NULL DEFAULT '',
    "search" TEXT NOT NULL DEFAULT '',
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "parameter_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "alert_rule" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "level" "AlertLevel" NOT NULL,
    "watched" TEXT NOT NULL DEFAULT '',
    "condition" TEXT NOT NULL DEFAULT '',
    "schedule" TEXT NOT NULL DEFAULT '',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "message" TEXT NOT NULL DEFAULT '',
    "params" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "seats" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "alert_rule_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "alert" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "rule_code" TEXT NOT NULL,
    "level" "AlertLevel" NOT NULL,
    "project_code" TEXT NOT NULL,
    "object_kind" TEXT NOT NULL DEFAULT '',
    "object_id" TEXT,
    "object_label" TEXT NOT NULL DEFAULT '',
    "dedupe_key" TEXT NOT NULL,
    "period_key" TEXT NOT NULL DEFAULT '',
    "content" TEXT NOT NULL,
    "compare_value" TEXT NOT NULL DEFAULT '',
    "link" TEXT,
    "due_on" DATE,
    "status" "AlertStatus" NOT NULL DEFAULT 'NEW',
    "assignee_id" UUID,
    "note" TEXT NOT NULL DEFAULT '',
    "history" JSONB NOT NULL DEFAULT '[]',
    "raised_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMP(3),
    "source_id" UUID,

    CONSTRAINT "alert_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alert_run" (
    "id" UUID NOT NULL,
    "trigger" TEXT NOT NULL,
    "by_id" UUID,
    "project_code" TEXT,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "rules_run" INTEGER NOT NULL DEFAULT 0,
    "created" INTEGER NOT NULL DEFAULT 0,
    "kept" INTEGER NOT NULL DEFAULT 0,
    "closed" INTEGER NOT NULL DEFAULT 0,
    "notified" INTEGER NOT NULL DEFAULT 0,
    "not_runnable" JSONB NOT NULL DEFAULT '[]',
    "error" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "alert_run_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "wbs_template_node_template_version_code_key" ON "wbs_template_node"("template", "version", "code");

-- CreateIndex
CREATE UNIQUE INDEX "wbs_version_source_id_key" ON "wbs_version"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "wbs_version_project_code_version_key" ON "wbs_version"("project_code", "version");

-- CreateIndex
CREATE UNIQUE INDEX "wbs_node_source_id_key" ON "wbs_node"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "wbs_node_version_id_code_key" ON "wbs_node"("version_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "project_milestone_source_id_key" ON "project_milestone"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "project_milestone_project_code_code_key" ON "project_milestone"("project_code", "code");

-- CreateIndex
CREATE UNIQUE INDEX "milestone_update_source_id_key" ON "milestone_update"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "milestone_update_project_code_code_key" ON "milestone_update"("project_code", "code");

-- CreateIndex
CREATE UNIQUE INDEX "milestone_update_line_source_id_key" ON "milestone_update_line"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "milestone_update_line_update_id_milestone_id_key" ON "milestone_update_line"("update_id", "milestone_id");

-- CreateIndex
CREATE UNIQUE INDEX "alert_code_key" ON "alert"("code");

-- CreateIndex
CREATE UNIQUE INDEX "alert_source_id_key" ON "alert"("source_id");

-- CreateIndex
CREATE INDEX "alert_project_code_status_idx" ON "alert"("project_code", "status");

-- CreateIndex
CREATE INDEX "alert_dedupe_key_status_idx" ON "alert"("dedupe_key", "status");

-- CreateIndex
CREATE INDEX "alert_run_started_at_idx" ON "alert_run"("started_at");

-- AddForeignKey
ALTER TABLE "wbs_version" ADD CONSTRAINT "wbs_version_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wbs_node" ADD CONSTRAINT "wbs_node_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "wbs_version"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_milestone" ADD CONSTRAINT "project_milestone_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_milestone" ADD CONSTRAINT "project_milestone_def_code_fkey" FOREIGN KEY ("def_code") REFERENCES "milestone_def"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "milestone_update" ADD CONSTRAINT "milestone_update_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "milestone_update_line" ADD CONSTRAINT "milestone_update_line_update_id_fkey" FOREIGN KEY ("update_id") REFERENCES "milestone_update"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "milestone_update_line" ADD CONSTRAINT "milestone_update_line_milestone_id_fkey" FOREIGN KEY ("milestone_id") REFERENCES "project_milestone"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert" ADD CONSTRAINT "alert_rule_code_fkey" FOREIGN KEY ("rule_code") REFERENCES "alert_rule"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert" ADD CONSTRAINT "alert_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;


-- The Khối's GDDA and system admin keep the parameters and run the alert generator.
UPDATE "position" SET "permissions" = array_append("permissions", 'system.alerts') WHERE "code" IN ('HOME-ADM-04', 'HOME-PMO-01') AND NOT ('system.alerts' = ANY("permissions"));
