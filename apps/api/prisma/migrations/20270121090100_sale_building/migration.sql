CREATE TABLE "sale_building" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "kind" TEXT NOT NULL DEFAULT 'APARTMENT',
    "floors" INTEGER,
    "units_total" INTEGER,
    "note" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "sale_building_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "sale_building_project_code_code_key" ON "sale_building"("project_code", "code");
