-- CreateEnum
CREATE TYPE "IntercompanyStatus" AS ENUM ('PLANNED', 'IN_PROGRESS', 'DONE');

-- CreateTable
CREATE TABLE "intercompany_transfer" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "from_entity_code" TEXT NOT NULL,
    "to_entity_code" TEXT NOT NULL,
    "from_account_id" UUID,
    "to_account_id" UUID,
    "month" TEXT NOT NULL,
    "amount" DECIMAL(18,0) NOT NULL,
    "content" TEXT NOT NULL DEFAULT '',
    "status" "IntercompanyStatus" NOT NULL DEFAULT 'PLANNED',
    "actual_on" DATE,
    "actual_amount" DECIMAL(18,0),
    "search" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "intercompany_transfer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "balance_sheet_report" (
    "id" UUID NOT NULL,
    "entity_code" TEXT NOT NULL,
    "report_date" DATE NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',
    "source_file" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "balance_sheet_report_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "intercompany_transfer_code_key" ON "intercompany_transfer"("code");

-- CreateIndex
CREATE INDEX "intercompany_transfer_month_idx" ON "intercompany_transfer"("month");

-- CreateIndex
CREATE INDEX "intercompany_transfer_actual_on_idx" ON "intercompany_transfer"("actual_on");

-- CreateIndex
CREATE INDEX "balance_sheet_report_report_date_idx" ON "balance_sheet_report"("report_date");

-- CreateIndex
CREATE UNIQUE INDEX "balance_sheet_report_entity_code_report_date_key" ON "balance_sheet_report"("entity_code", "report_date");

