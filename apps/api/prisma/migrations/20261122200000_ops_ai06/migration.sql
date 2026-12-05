-- AlterTable
ALTER TABLE "kpi_cycle" ADD COLUMN     "causes" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "lessons" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "exec_report" (
    "id" UUID NOT NULL,
    "week_of" DATE NOT NULL,
    "figures" JSONB NOT NULL,
    "decisions" TEXT NOT NULL DEFAULT '',
    "risks" TEXT NOT NULL DEFAULT '',
    "sent_at" TIMESTAMP(3),
    "sent_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "exec_report_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "exec_report_week_of_key" ON "exec_report"("week_of");

