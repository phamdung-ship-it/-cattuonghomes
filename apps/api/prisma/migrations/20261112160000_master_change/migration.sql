CREATE TABLE "master_change" (
  "id" UUID NOT NULL,
  "project_code" TEXT NOT NULL,
  "table_code" TEXT NOT NULL,
  "field" TEXT NOT NULL,
  "before" TEXT,
  "after" TEXT,
  "reason" TEXT NOT NULL,
  "impact" JSONB NOT NULL DEFAULT '{}',
  "by_id" UUID NOT NULL,
  "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "master_change_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "master_change_project_code_at_idx" ON "master_change"("project_code", "at");

UPDATE "position" SET "permissions" = array_append("permissions", 'pm.t1')
WHERE "code" IN ('HOME-BOD-01') AND NOT ('pm.t1' = ANY("permissions"));
