-- CreateEnum
CREATE TYPE "MaterialStatus" AS ENUM ('PENDING', 'CONFIRMED', 'RETURNED');

-- CreateEnum
CREATE TYPE "IncidentSeverity" AS ENUM ('MINOR', 'MODERATE', 'SEVERE');

-- CreateEnum
CREATE TYPE "StopOrderStatus" AS ENUM ('DRAFT', 'ISSUED', 'LIFTED', 'DISCARDED');

-- CreateEnum
CREATE TYPE "WarrantySeverity" AS ENUM ('NORMAL', 'URGENT');

-- CreateEnum
CREATE TYPE "WarrantyStatus" AS ENUM ('NEW', 'SENT', 'FIXED', 'CLOSED');

-- AlterTable
ALTER TABLE "contract" ADD COLUMN     "handed_over_on" DATE,
ADD COLUMN     "warranty_months" INTEGER;

-- CreateTable
CREATE TABLE "material_delivery" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "lot_code" TEXT NOT NULL,
    "material" TEXT NOT NULL,
    "quantity" DECIMAL(18,3) NOT NULL,
    "unit" TEXT NOT NULL,
    "supplier" TEXT NOT NULL,
    "delivered_on" DATE NOT NULL,
    "samples_taken" INTEGER NOT NULL DEFAULT 0,
    "samples_passed" INTEGER NOT NULL DEFAULT 0,
    "samples_failed" INTEGER NOT NULL DEFAULT 0,
    "status" "MaterialStatus" NOT NULL DEFAULT 'PENDING',
    "reason" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID NOT NULL,
    "confirmed_by_id" UUID,
    "confirmed_at" TIMESTAMP(3),
    "search" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "material_delivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "safety_check" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "lot_code" TEXT NOT NULL,
    "week_of" DATE NOT NULL,
    "checked_on" DATE NOT NULL,
    "failed" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "note" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "safety_check_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "safety_incident" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "lot_code" TEXT NOT NULL,
    "occurred_on" DATE NOT NULL,
    "severity" "IncidentSeverity" NOT NULL,
    "description" TEXT NOT NULL,
    "stop_status" "StopOrderStatus",
    "stop_issued_at" TIMESTAMP(3),
    "stop_issued_by" UUID,
    "stop_lifted_at" TIMESTAMP(3),
    "stop_lifted_by" UUID,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "safety_incident_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "handover_unit" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "work_code" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "floor" INTEGER NOT NULL,
    "rooms" TEXT[],
    "passed_rooms" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "handover_unit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "handover_defect" (
    "id" UUID NOT NULL,
    "unit_id" UUID NOT NULL,
    "room" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "fixed_at" TIMESTAMP(3),
    "fixed_by_id" UUID,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "handover_defect_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "warranty_claim" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "lot_code" TEXT NOT NULL,
    "contract_id" UUID,
    "location" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "reported_by" TEXT NOT NULL DEFAULT '',
    "severity" "WarrantySeverity" NOT NULL DEFAULT 'NORMAL',
    "status" "WarrantyStatus" NOT NULL DEFAULT 'NEW',
    "due_on" DATE NOT NULL,
    "fixed_at" TIMESTAMP(3),
    "closed_at" TIMESTAMP(3),
    "created_by_id" UUID NOT NULL,
    "search" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "warranty_claim_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "material_delivery_project_code_number_key" ON "material_delivery"("project_code", "number");

-- CreateIndex
CREATE UNIQUE INDEX "safety_check_project_code_lot_code_week_of_key" ON "safety_check"("project_code", "lot_code", "week_of");

-- CreateIndex
CREATE UNIQUE INDEX "safety_incident_project_code_number_key" ON "safety_incident"("project_code", "number");

-- CreateIndex
CREATE UNIQUE INDEX "handover_unit_project_code_code_key" ON "handover_unit"("project_code", "code");

-- CreateIndex
CREATE INDEX "handover_defect_unit_id_idx" ON "handover_defect"("unit_id");

-- CreateIndex
CREATE UNIQUE INDEX "warranty_claim_project_code_number_key" ON "warranty_claim"("project_code", "number");

-- AddForeignKey
ALTER TABLE "material_delivery" ADD CONSTRAINT "material_delivery_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "safety_check" ADD CONSTRAINT "safety_check_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "safety_incident" ADD CONSTRAINT "safety_incident_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "handover_unit" ADD CONSTRAINT "handover_unit_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "handover_defect" ADD CONSTRAINT "handover_defect_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "handover_unit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "warranty_claim" ADD CONSTRAINT "warranty_claim_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "warranty_claim" ADD CONSTRAINT "warranty_claim_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contract"("id") ON DELETE SET NULL ON UPDATE CASCADE;

