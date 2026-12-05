-- AlterTable
ALTER TABLE "work_item" ADD COLUMN     "action_id" UUID;

-- CreateTable
CREATE TABLE "dept_plan" (
    "id" UUID NOT NULL,
    "department_code" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "mission" TEXT NOT NULL DEFAULT '',
    "resources" TEXT NOT NULL DEFAULT '',
    "coordination" TEXT NOT NULL DEFAULT '',
    "risks" TEXT NOT NULL DEFAULT '',
    "outputs" TEXT NOT NULL DEFAULT '',
    "targets" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dept_plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dept_action" (
    "id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "quarter" INTEGER,
    "kpi_id" UUID,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "dept_action_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "dept_plan_department_code_year_key" ON "dept_plan"("department_code", "year");

-- CreateIndex
CREATE INDEX "dept_action_plan_id_idx" ON "dept_action"("plan_id");

-- CreateIndex
CREATE INDEX "work_item_action_id_idx" ON "work_item"("action_id");

-- AddForeignKey
ALTER TABLE "work_item" ADD CONSTRAINT "work_item_action_id_fkey" FOREIGN KEY ("action_id") REFERENCES "dept_action"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dept_action" ADD CONSTRAINT "dept_action_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "dept_plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

