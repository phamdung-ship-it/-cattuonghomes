ALTER TABLE "weekly_report" ADD COLUMN "code" TEXT,
ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "cutoff_at" TIMESTAMP(3),
ADD COLUMN "proposals" TEXT NOT NULL DEFAULT '',
ADD COLUMN "decisions" TEXT NOT NULL DEFAULT '',
ADD COLUMN "on_time" BOOLEAN,
ADD COLUMN "versions" JSONB NOT NULL DEFAULT '[]';

CREATE UNIQUE INDEX "weekly_report_code_key" ON "weekly_report"("code");
