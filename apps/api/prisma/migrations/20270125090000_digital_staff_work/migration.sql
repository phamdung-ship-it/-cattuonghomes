CREATE TABLE "digital_staff_work" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "staff_code" TEXT NOT NULL,
    "job" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "links" JSONB NOT NULL DEFAULT '[]',
    "checked" INTEGER NOT NULL DEFAULT 0,
    "flagged" INTEGER NOT NULL DEFAULT 0,
    "project_code" TEXT,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "trigger" TEXT NOT NULL DEFAULT 'SCHEDULE',
    "triggered_by" UUID,
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMP(3),
    "note" TEXT NOT NULL DEFAULT '',
    "model" TEXT NOT NULL DEFAULT '',
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "digital_staff_work_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "digital_staff_work_code_key" ON "digital_staff_work"("code");
CREATE UNIQUE INDEX "digital_staff_work_staff_code_job_period_key" ON "digital_staff_work"("staff_code", "job", "period");
CREATE INDEX "digital_staff_work_status_created_at_idx" ON "digital_staff_work"("status", "created_at");
