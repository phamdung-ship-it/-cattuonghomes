ALTER TABLE "schedule_task"
  ADD COLUMN "source_code" TEXT,
  ADD COLUMN "papers" TEXT,
  ADD COLUMN "template" TEXT,
  ADD COLUMN "review" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "contact" (
  "id" UUID NOT NULL,
  "project_code" TEXT NOT NULL,
  "grp" TEXT NOT NULL,
  "organization" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "title" TEXT NOT NULL DEFAULT '',
  "phone" TEXT NOT NULL DEFAULT '',
  "email" TEXT NOT NULL DEFAULT '',
  "topic" TEXT NOT NULL DEFAULT '',
  "blocks" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "search" TEXT NOT NULL DEFAULT '',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "contact_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "contact_project_code_idx" ON "contact"("project_code");
ALTER TABLE "contact" ADD CONSTRAINT "contact_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "land_use" (
  "id" UUID NOT NULL,
  "project_code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "symbol" TEXT NOT NULL,
  "land_area" DECIMAL(12,1) NOT NULL,
  "floor_area" DECIMAL(12,1),
  "floor_note" TEXT NOT NULL DEFAULT '',
  "lot_code" TEXT,
  "design_check" TEXT NOT NULL DEFAULT '',
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "land_use_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "land_use_project_code_symbol_key" ON "land_use"("project_code", "symbol");
ALTER TABLE "land_use" ADD CONSTRAINT "land_use_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

UPDATE "position" SET "permissions" = array_append("permissions", 'pm.contacts')
WHERE "code" IN ('HOME-PMO-01', 'HOME-PMO-02') AND NOT ('pm.contacts' = ANY("permissions"));
UPDATE "position" SET "permissions" = array_append("permissions", 'pm.landuse')
WHERE "code" IN ('HOME-PMO-01', 'HOME-PMO-03') AND NOT ('pm.landuse' = ANY("permissions"));
