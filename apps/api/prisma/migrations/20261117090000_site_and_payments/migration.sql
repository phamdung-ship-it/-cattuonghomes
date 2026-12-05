-- CreateEnum
CREATE TYPE "RiskLevel" AS ENUM ('HIGH', 'MEDIUM', 'LOW');

-- CreateEnum
CREATE TYPE "RiskStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "DrawingStatus" AS ENUM ('DRAFT', 'ISSUED', 'CHANGE', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "SiteLogStatus" AS ENUM ('SUBMITTED', 'CONFIRMED');

-- CreateEnum
CREATE TYPE "InspectionKind" AS ENUM ('HOLD', 'WITNESS');

-- CreateEnum
CREATE TYPE "InspectionStatus" AS ENUM ('REQUESTED', 'PASSED', 'FAILED');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('SUBMITTED', 'CONFIRMED', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "risk" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "impact" TEXT NOT NULL DEFAULT '',
    "level" "RiskLevel" NOT NULL DEFAULT 'MEDIUM',
    "owner_position" TEXT,
    "measure" TEXT NOT NULL DEFAULT '',
    "signal" TEXT NOT NULL DEFAULT '',
    "status" "RiskStatus" NOT NULL DEFAULT 'OPEN',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "risk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "drawing" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "lot_code" TEXT,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "discipline" TEXT NOT NULL,
    "revision" TEXT NOT NULL,
    "status" "DrawingStatus" NOT NULL DEFAULT 'DRAFT',
    "issued_on" DATE,
    "issued_by_id" UUID,
    "note" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "drawing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_item" (
    "id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "quantity" DECIMAL(18,3) NOT NULL,
    "extra_quantity" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "unit_price" DECIMAL(18,0) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "contract_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "site_log" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "lot_code" TEXT NOT NULL,
    "on" DATE NOT NULL,
    "weather" TEXT NOT NULL DEFAULT '',
    "item_id" UUID,
    "activity" TEXT NOT NULL,
    "quantity" DECIMAL(18,3),
    "unit" TEXT NOT NULL DEFAULT '',
    "labour" INTEGER,
    "machines" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "reported_by_id" UUID NOT NULL,
    "confirmed_quantity" DECIMAL(18,3),
    "confirmed_by_id" UUID,
    "confirmed_at" TIMESTAMP(3),
    "supervisor_note" TEXT NOT NULL DEFAULT '',
    "status" "SiteLogStatus" NOT NULL DEFAULT 'SUBMITTED',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "site_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inspection" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "lot_code" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "activity" TEXT NOT NULL,
    "item_id" UUID,
    "quantity" DECIMAL(18,3),
    "drawing_id" UUID,
    "kind" "InspectionKind" NOT NULL DEFAULT 'HOLD',
    "status" "InspectionStatus" NOT NULL DEFAULT 'REQUESTED',
    "requested_by_id" UUID NOT NULL,
    "override" TEXT,
    "result" TEXT NOT NULL DEFAULT '',
    "checked_by_id" UUID,
    "checked_at" TIMESTAMP(3),
    "signed_by_id" UUID,
    "signed_at" TIMESTAMP(3),
    "ncr_number" TEXT,
    "ncr_severe" BOOLEAN NOT NULL DEFAULT false,
    "ncr_due" DATE,
    "ncr_closed_at" TIMESTAMP(3),
    "ncr_closed_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inspection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_claim" (
    "id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "period_to" DATE NOT NULL,
    "completed" DECIMAL(18,0) NOT NULL,
    "previous" DECIMAL(18,0) NOT NULL,
    "current" DECIMAL(18,0) NOT NULL,
    "recovery" DECIMAL(18,0) NOT NULL,
    "retention" DECIMAL(18,0) NOT NULL,
    "penalty" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "requested" DECIMAL(18,0) NOT NULL,
    "lines" JSONB NOT NULL DEFAULT '[]',
    "status" "PaymentStatus" NOT NULL DEFAULT 'SUBMITTED',
    "note" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID NOT NULL,
    "confirmed_by_id" UUID,
    "confirmed_at" TIMESTAMP(3),
    "approved_by_id" UUID,
    "approved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_claim_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "risk_project_code_idx" ON "risk"("project_code");

-- CreateIndex
CREATE UNIQUE INDEX "drawing_project_code_code_revision_key" ON "drawing"("project_code", "code", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "contract_item_contract_id_code_key" ON "contract_item"("contract_id", "code");

-- CreateIndex
CREATE INDEX "site_log_project_code_on_idx" ON "site_log"("project_code", "on");

-- CreateIndex
CREATE INDEX "inspection_project_code_lot_code_location_idx" ON "inspection"("project_code", "lot_code", "location");

-- CreateIndex
CREATE UNIQUE INDEX "inspection_project_code_number_key" ON "inspection"("project_code", "number");

-- CreateIndex
CREATE UNIQUE INDEX "payment_claim_contract_id_number_key" ON "payment_claim"("contract_id", "number");

-- AddForeignKey
ALTER TABLE "risk" ADD CONSTRAINT "risk_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drawing" ADD CONSTRAINT "drawing_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_item" ADD CONSTRAINT "contract_item_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_log" ADD CONSTRAINT "site_log_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_log" ADD CONSTRAINT "site_log_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "contract_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection" ADD CONSTRAINT "inspection_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection" ADD CONSTRAINT "inspection_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "contract_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection" ADD CONSTRAINT "inspection_drawing_id_fkey" FOREIGN KEY ("drawing_id") REFERENCES "drawing"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_claim" ADD CONSTRAINT "payment_claim_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Rights for the new screens, granted to the seats the spec names (section 2 and 8.1).
UPDATE "position" SET "permissions" = array_append("permissions", 'pm.risks')
WHERE "code" IN ('HOME-PMO-01') AND NOT ('pm.risks' = ANY("permissions"));
UPDATE "position" SET "permissions" = array_append("permissions", 'pm.design')
WHERE "code" IN ('HOME-PMO-01', 'HOME-PMO-03') AND NOT ('pm.design' = ANY("permissions"));
UPDATE "position" SET "permissions" = array_append("permissions", 'pm.site')
WHERE "code" IN ('HOME-PMO-05', 'HOME-PMO-06', 'HOME-PMO-07') AND NOT ('pm.site' = ANY("permissions"));
UPDATE "position" SET "permissions" = array_append("permissions", 'pm.site.sign')
WHERE "code" IN ('HOME-PMO-05') AND NOT ('pm.site.sign' = ANY("permissions"));
UPDATE "position" SET "permissions" = array_append("permissions", 'pm.payments')
WHERE "code" IN ('HOME-PMO-04') AND NOT ('pm.payments' = ANY("permissions"));
UPDATE "position" SET "permissions" = array_append("permissions", 'pm.gate.override')
WHERE "code" IN ('HOME-PMO-01', 'HOME-BOD-01') AND NOT ('pm.gate.override' = ANY("permissions"));
