-- CreateEnum
CREATE TYPE "CompensationPaymentKind" AS ENUM ('WITHIN_PLAN', 'OVER_PLAN', 'BEFORE_PLAN');

-- CreateEnum
CREATE TYPE "FigureSource" AS ENUM ('CONFIRMED', 'INFERRED');

-- CreateTable
CREATE TABLE "compensation_plan" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "batch" TEXT NOT NULL DEFAULT '',
    "replaces_id" UUID,
    "decision_ref" TEXT NOT NULL DEFAULT '',
    "decided_on" DATE,
    "authority" TEXT NOT NULL DEFAULT '',
    "area_m2" DECIMAL(14,2),
    "households" INTEGER,
    "organizations" INTEGER,
    "parcels" INTEGER,
    "resettlement" BOOLEAN NOT NULL DEFAULT false,
    "payment_time" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "status" "RecordStatus" NOT NULL DEFAULT 'DRAFT',
    "request_id" UUID,
    "source_key" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "compensation_plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compensation_plan_line" (
    "id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "cost_code" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(18,0) NOT NULL,
    "basis" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "compensation_plan_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compensation_unit_rate" (
    "id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "unit_price" DECIMAL(18,2) NOT NULL,
    "unit" TEXT NOT NULL,
    "applies_to" TEXT NOT NULL DEFAULT '',
    "basis" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "compensation_unit_rate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compensation_land_area" (
    "id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "land_code" TEXT NOT NULL,
    "land_name" TEXT NOT NULL,
    "land_group" TEXT NOT NULL DEFAULT '',
    "area_m2" DECIMAL(14,2) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "compensation_land_area_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compensation_payment" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "plan_id" UUID,
    "number" INTEGER NOT NULL,
    "kind" "CompensationPaymentKind" NOT NULL,
    "requested_on" DATE,
    "paid_on" DATE,
    "households" INTEGER,
    "parcels" INTEGER,
    "scope_parcels" INTEGER,
    "scope_plan_amount" DECIMAL(18,0),
    "basis" TEXT NOT NULL DEFAULT '',
    "source" "FigureSource" NOT NULL DEFAULT 'CONFIRMED',
    "note" TEXT NOT NULL DEFAULT '',
    "status" "RecordStatus" NOT NULL DEFAULT 'DRAFT',
    "request_id" UUID,
    "approved_at" TIMESTAMP(3),
    "source_key" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "compensation_payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compensation_payment_line" (
    "id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "cost_code" TEXT NOT NULL,
    "unallocated" BOOLEAN NOT NULL DEFAULT false,
    "amount" DECIMAL(18,0) NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "compensation_payment_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "compensation_plan_source_key_key" ON "compensation_plan"("source_key");

-- CreateIndex
CREATE UNIQUE INDEX "compensation_plan_project_code_code_key" ON "compensation_plan"("project_code", "code");

-- CreateIndex
CREATE UNIQUE INDEX "compensation_payment_source_key_key" ON "compensation_payment"("source_key");

-- CreateIndex
CREATE UNIQUE INDEX "compensation_payment_project_code_number_key" ON "compensation_payment"("project_code", "number");

-- AddForeignKey
ALTER TABLE "compensation_plan_line" ADD CONSTRAINT "compensation_plan_line_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "compensation_plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compensation_unit_rate" ADD CONSTRAINT "compensation_unit_rate_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "compensation_plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compensation_land_area" ADD CONSTRAINT "compensation_land_area_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "compensation_plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compensation_payment" ADD CONSTRAINT "compensation_payment_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "compensation_plan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compensation_payment_line" ADD CONSTRAINT "compensation_payment_line_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "compensation_payment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

