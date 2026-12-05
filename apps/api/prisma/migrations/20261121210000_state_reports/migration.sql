-- CreateEnum
CREATE TYPE "StateReportStatus" AS ENUM ('DRAFT', 'SIGNED', 'SENT');

-- CreateTable
CREATE TABLE "state_report" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "due_on" DATE NOT NULL,
    "figures" JSONB NOT NULL DEFAULT '[]',
    "note" TEXT NOT NULL DEFAULT '',
    "status" "StateReportStatus" NOT NULL DEFAULT 'DRAFT',
    "signed_by_id" UUID,
    "signed_at" TIMESTAMP(3),
    "sent_on" DATE,
    "sent_ref" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "state_report_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "state_report_project_code_kind_period_key" ON "state_report"("project_code", "kind", "period");

-- AddForeignKey
ALTER TABLE "state_report" ADD CONSTRAINT "state_report_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

