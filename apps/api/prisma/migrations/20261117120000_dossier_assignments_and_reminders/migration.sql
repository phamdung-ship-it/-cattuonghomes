-- CreateTable
CREATE TABLE "dossier_assignment" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "codes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "names" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "assignee" TEXT NOT NULL,
    "user_id" UUID,
    "helpers" TEXT NOT NULL DEFAULT '',
    "due_on" DATE NOT NULL,
    "done_at" TIMESTAMP(3),
    "done_by_id" UUID,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dossier_assignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reminder_log" (
    "key" TEXT NOT NULL,
    "sent_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reminder_log_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "dossier_assignment_project_code_idx" ON "dossier_assignment"("project_code");

-- AddForeignKey
ALTER TABLE "dossier_assignment" ADD CONSTRAINT "dossier_assignment_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;


UPDATE "position" SET "permissions" = array_append("permissions", 'pm.dossier.assign')
WHERE "code" IN ('HOME-PMO-01') AND NOT ('pm.dossier.assign' = ANY("permissions"));
