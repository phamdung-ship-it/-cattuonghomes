-- CreateEnum
CREATE TYPE "CheckStep" AS ENUM ('BEFORE_SIGNING', 'ADVANCE', 'PAYMENT', 'ACCEPTANCE', 'SETTLEMENT', 'LIQUIDATION');

-- CreateEnum
CREATE TYPE "VoucherLevel" AS ENUM ('REQUIRED', 'CONDITIONAL');

-- CreateEnum
CREATE TYPE "MissingAction" AS ENUM ('BLOCK', 'WARN');

-- CreateEnum
CREATE TYPE "Applicability" AS ENUM ('APPLIES', 'NOT_APPLICABLE');

-- CreateEnum
CREATE TYPE "OriginalCheck" AS ENUM ('MATCH', 'MISMATCH', 'NO_ORIGINAL');

-- CreateTable
CREATE TABLE "voucher_type" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "voucher_type_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "voucher_set_item" (
    "id" UUID NOT NULL,
    "set_code" TEXT NOT NULL,
    "for_works" BOOLEAN NOT NULL,
    "step" "CheckStep" NOT NULL,
    "voucher_code" TEXT NOT NULL,
    "level" "VoucherLevel" NOT NULL,
    "condition" TEXT NOT NULL DEFAULT '',
    "on_missing" "MissingAction" NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "voucher_set_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_check" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "project_code" TEXT NOT NULL,
    "contract_id" UUID NOT NULL,
    "step" "CheckStep" NOT NULL,
    "object_kind" TEXT NOT NULL,
    "object_id" UUID NOT NULL,
    "set_code" TEXT NOT NULL,
    "historical" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT NOT NULL DEFAULT '',
    "source_key" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_check_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_check_line" (
    "id" UUID NOT NULL,
    "check_id" UUID NOT NULL,
    "voucher_code" TEXT NOT NULL,
    "level" "VoucherLevel" NOT NULL,
    "on_missing" "MissingAction" NOT NULL,
    "condition" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "file_id" UUID,
    "document_ref" TEXT,
    "document_on" DATE,
    "attached_by_id" UUID,
    "attached_at" TIMESTAMP(3),
    "applicability" "Applicability",
    "applicability_reason" TEXT NOT NULL DEFAULT '',
    "confirmed_by_id" UUID,
    "confirmed_at" TIMESTAMP(3),
    "original_check" "OriginalCheck",
    "original_note" TEXT NOT NULL DEFAULT '',
    "original_by_id" UUID,
    "original_at" TIMESTAMP(3),
    "source_key" TEXT,

    CONSTRAINT "document_check_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "voucher_set_item_set_code_voucher_code_key" ON "voucher_set_item"("set_code", "voucher_code");

-- CreateIndex
CREATE UNIQUE INDEX "document_check_code_key" ON "document_check"("code");

-- CreateIndex
CREATE UNIQUE INDEX "document_check_source_key_key" ON "document_check"("source_key");

-- CreateIndex
CREATE INDEX "document_check_project_code_step_idx" ON "document_check"("project_code", "step");

-- CreateIndex
CREATE UNIQUE INDEX "document_check_contract_id_step_object_id_key" ON "document_check"("contract_id", "step", "object_id");

-- CreateIndex
CREATE UNIQUE INDEX "document_check_line_source_key_key" ON "document_check_line"("source_key");

-- CreateIndex
CREATE INDEX "document_check_line_check_id_idx" ON "document_check_line"("check_id");

-- AddForeignKey
ALTER TABLE "voucher_set_item" ADD CONSTRAINT "voucher_set_item_voucher_code_fkey" FOREIGN KEY ("voucher_code") REFERENCES "voucher_type"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_check" ADD CONSTRAINT "document_check_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_check_line" ADD CONSTRAINT "document_check_line_check_id_fkey" FOREIGN KEY ("check_id") REFERENCES "document_check"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Pháp chế confirms conditions and compares copies with originals; the project accountant also compares originals.
UPDATE "position" SET permissions = array_append(permissions, 'pm.vouchers.confirm') WHERE code = 'HOME-ADM-02' AND NOT ('pm.vouchers.confirm' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'pm.vouchers.original') WHERE code IN ('HOME-ADM-02', 'HOME-FIN-02') AND NOT ('pm.vouchers.original' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'pm.contracts.view') WHERE code IN ('HOME-ADM-02', 'HOME-FIN-02') AND NOT ('pm.contracts.view' = ANY(permissions));
