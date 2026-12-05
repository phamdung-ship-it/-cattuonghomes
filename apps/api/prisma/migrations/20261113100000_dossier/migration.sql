-- CreateTable
CREATE TABLE "dossier_folder" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "parent_id" UUID,
    "name" TEXT NOT NULL,
    "adds" TEXT,
    "fixed" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dossier_folder_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE INDEX "dossier_folder_parent_id_idx" ON "dossier_folder"("parent_id");
-- CreateIndex
CREATE UNIQUE INDEX "dossier_folder_project_code_parent_id_name_key" ON "dossier_folder"("project_code", "parent_id", "name");
-- AddForeignKey
ALTER TABLE "dossier_folder" ADD CONSTRAINT "dossier_folder_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "dossier_folder" ADD CONSTRAINT "dossier_folder_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "dossier_folder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

UPDATE "position" SET "permissions" = array_append("permissions", 'pm.dossier.view')
WHERE "code" IN ('HOME-BOD-01', 'HOME-PMO-01', 'HOME-PMO-02', 'HOME-PMO-03', 'HOME-PMO-04', 'HOME-PMO-05', 'HOME-PMO-06', 'HOME-PMO-07', 'HOME-FIN-01', 'HOME-FIN-02', 'HOME-ADM-01', 'HOME-ADM-02', 'HOME-IC-01')
  AND NOT ('pm.dossier.view' = ANY("permissions"));
UPDATE "position" SET "permissions" = array_append("permissions", 'pm.dossier')
WHERE "code" IN ('HOME-PMO-01', 'HOME-PMO-02', 'HOME-PMO-03', 'HOME-PMO-04', 'HOME-PMO-05', 'HOME-PMO-06', 'HOME-PMO-07', 'HOME-FIN-01', 'HOME-FIN-02', 'HOME-ADM-02')
  AND NOT ('pm.dossier' = ANY("permissions"));
