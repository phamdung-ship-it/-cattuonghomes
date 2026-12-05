-- CreateEnum
CREATE TYPE "KpiLevel" AS ENUM ('BLOCK', 'DEPARTMENT', 'POSITION');

-- CreateEnum
CREATE TYPE "Perspective" AS ENUM ('FINANCE', 'CUSTOMER', 'PROCESS', 'LEARNING');

-- CreateEnum
CREATE TYPE "KpiDirection" AS ENUM ('UP', 'DOWN');

-- CreateEnum
CREATE TYPE "KpiCycleStatus" AS ENUM ('OPEN', 'SCORING', 'CALIBRATING', 'SUBMITTED', 'PUBLISHED');

-- CreateEnum
CREATE TYPE "KpiGrade" AS ENUM ('EXCELLENT', 'GOOD', 'MEETS', 'IMPROVE', 'FAIL');

-- CreateTable
CREATE TABLE "kpi" (
    "id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "level" "KpiLevel" NOT NULL,
    "perspective" "Perspective" NOT NULL,
    "department_code" TEXT,
    "position_code" TEXT,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL DEFAULT '%',
    "direction" "KpiDirection" NOT NULL DEFAULT 'UP',
    "target" DECIMAL(18,2) NOT NULL,
    "weight" DECIMAL(5,2) NOT NULL,
    "metric" TEXT,
    "qualitative" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "kpi_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kpi_cycle" (
    "code" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "quarter" INTEGER NOT NULL,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE NOT NULL,
    "status" "KpiCycleStatus" NOT NULL DEFAULT 'OPEN',
    "request_id" UUID,
    "published_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kpi_cycle_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "kpi_reading" (
    "id" UUID NOT NULL,
    "kpi_id" UUID NOT NULL,
    "cycle_code" TEXT NOT NULL,
    "actual" DECIMAL(18,2),
    "score" DECIMAL(6,2),
    "evidence" TEXT NOT NULL DEFAULT '',
    "auto" BOOLEAN NOT NULL DEFAULT false,
    "scored_by" UUID,
    "scored_at" TIMESTAMP(3),

    CONSTRAINT "kpi_reading_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kpi_rating" (
    "id" UUID NOT NULL,
    "cycle_code" TEXT NOT NULL,
    "position_code" TEXT NOT NULL,
    "user_id" UUID,
    "score" DECIMAL(6,2),
    "proposed" "KpiGrade",
    "proposed_by" UUID,
    "proposal_note" TEXT NOT NULL DEFAULT '',
    "calibrated" "KpiGrade",
    "final" "KpiGrade",
    "p3_rate" DECIMAL(5,2),
    "complaint" TEXT,
    "complained_at" TIMESTAMP(3),
    "answer" TEXT,
    "answered_at" TIMESTAMP(3),

    CONSTRAINT "kpi_rating_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "kpi_year_level_idx" ON "kpi"("year", "level");

-- CreateIndex
CREATE UNIQUE INDEX "kpi_reading_kpi_id_cycle_code_key" ON "kpi_reading"("kpi_id", "cycle_code");

-- CreateIndex
CREATE UNIQUE INDEX "kpi_rating_cycle_code_position_code_key" ON "kpi_rating"("cycle_code", "position_code");

-- AddForeignKey
ALTER TABLE "kpi_reading" ADD CONSTRAINT "kpi_reading_kpi_id_fkey" FOREIGN KEY ("kpi_id") REFERENCES "kpi"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kpi_reading" ADD CONSTRAINT "kpi_reading_cycle_code_fkey" FOREIGN KEY ("cycle_code") REFERENCES "kpi_cycle"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kpi_rating" ADD CONSTRAINT "kpi_rating_cycle_code_fkey" FOREIGN KEY ("cycle_code") REFERENCES "kpi_cycle"("code") ON DELETE CASCADE ON UPDATE CASCADE;


-- OP-03: ADM-01 keeps the KPI sets and calibrates grades; BOD-01 reads every scorecard.
UPDATE "position" SET "permissions" = array_append("permissions", 'ops.bsc')
WHERE "code" IN ('HOME-ADM-01', 'HOME-BOD-01') AND NOT ('ops.bsc' = ANY("permissions"));
UPDATE "position" SET "permissions" = array_append("permissions", 'ops.rating')
WHERE "code" = 'HOME-ADM-01' AND NOT ('ops.rating' = ANY("permissions"));
