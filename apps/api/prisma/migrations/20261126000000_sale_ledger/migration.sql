-- AlterEnum
ALTER TYPE "SaleUnitStatus" ADD VALUE 'LEASED';

-- AlterTable
ALTER TABLE "sale_unit" ADD COLUMN     "leased_to" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "sale_ledger_import" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "stated" JSONB NOT NULL,
    "imported_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sale_ledger_import_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_ledger_line" (
    "id" UUID NOT NULL,
    "import_id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "house" TEXT NOT NULL,
    "unit_code" TEXT NOT NULL,
    "customer_code" TEXT NOT NULL DEFAULT '',
    "customer_name" TEXT NOT NULL DEFAULT '',
    "signed_on" DATE,
    "agreement_on" DATE,
    "contract_no" TEXT NOT NULL DEFAULT '',
    "total" DECIMAL(18,0) NOT NULL,
    "due_to_date" DECIMAL(18,0) NOT NULL,
    "paid" DECIMAL(18,0) NOT NULL,
    "overdue" DECIMAL(18,0) NOT NULL,
    "remaining" DECIMAL(18,0) NOT NULL,
    "title_status" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "sale_ledger_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sale_ledger_import_project_code_idx" ON "sale_ledger_import"("project_code");

-- CreateIndex
CREATE INDEX "sale_ledger_line_project_code_unit_code_idx" ON "sale_ledger_line"("project_code", "unit_code");

-- AddForeignKey
ALTER TABLE "sale_ledger_line" ADD CONSTRAINT "sale_ledger_line_import_id_fkey" FOREIGN KEY ("import_id") REFERENCES "sale_ledger_import"("id") ON DELETE CASCADE ON UPDATE CASCADE;

