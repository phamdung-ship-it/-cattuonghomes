-- CreateEnum
CREATE TYPE "PunchKind" AS ENUM ('IN', 'OUT');

-- CreateEnum
CREATE TYPE "AttendanceRequestKind" AS ENUM ('ANNUAL_LEAVE', 'SICK_LEAVE', 'PAID_LEAVE', 'UNPAID_LEAVE', 'TRIP', 'OVERTIME', 'CORRECTION');

-- CreateEnum
CREATE TYPE "AttendanceRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PayPeriodStatus" AS ENUM ('OPEN', 'CONFIRMING', 'CALCULATED', 'PENDING', 'APPROVED', 'PAID');

-- CreateTable
CREATE TABLE "attendance_place" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "radius_m" INTEGER NOT NULL DEFAULT 200,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "attendance_place_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_punch" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "day" DATE NOT NULL,
    "kind" "PunchKind" NOT NULL,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "accuracy_m" INTEGER,
    "place" TEXT,
    "distance_m" INTEGER,
    "off_site" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "attendance_punch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_request" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "kind" "AttendanceRequestKind" NOT NULL,
    "from_day" DATE NOT NULL,
    "to_day" DATE NOT NULL,
    "half" TEXT,
    "hours" DECIMAL(5,2),
    "reason" TEXT NOT NULL DEFAULT '',
    "status" "AttendanceRequestStatus" NOT NULL DEFAULT 'PENDING',
    "request_id" UUID,
    "decided_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_period" (
    "month" TEXT NOT NULL,
    "status" "PayPeriodStatus" NOT NULL DEFAULT 'OPEN',
    "standard_days" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "request_id" UUID,
    "closed_at" TIMESTAMP(3),
    "approved_at" TIMESTAMP(3),
    "paid_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pay_period_pkey" PRIMARY KEY ("month")
);

-- CreateTable
CREATE TABLE "timesheet" (
    "id" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "position_code" TEXT,
    "worked" DECIMAL(5,2) NOT NULL,
    "trip" DECIMAL(5,2) NOT NULL,
    "paid_leave" DECIMAL(5,2) NOT NULL,
    "unpaid_leave" DECIMAL(5,2) NOT NULL,
    "missing" DECIMAL(5,2) NOT NULL,
    "off_site" INTEGER NOT NULL DEFAULT 0,
    "ot_weekday" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "ot_weekend" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "ot_holiday" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "edited" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT NOT NULL DEFAULT '',
    "confirmed_at" TIMESTAMP(3),
    "confirmed_by" UUID,

    CONSTRAINT "timesheet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salary_scale" (
    "grade" TEXT NOT NULL,
    "step" INTEGER NOT NULL,
    "amount" DECIMAL(14,0) NOT NULL,

    CONSTRAINT "salary_scale_pkey" PRIMARY KEY ("grade","step")
);

-- CreateTable
CREATE TABLE "pay_profile" (
    "user_id" UUID NOT NULL,
    "grade" TEXT NOT NULL,
    "step" INTEGER NOT NULL,
    "p3_percent" DECIMAL(5,2) NOT NULL,
    "dependants" INTEGER NOT NULL DEFAULT 0,
    "insured" BOOLEAN NOT NULL DEFAULT true,
    "probation_until" DATE,
    "joined_on" DATE,
    "leave_carried" DECIMAL(4,1) NOT NULL DEFAULT 0,
    "tax_code" TEXT NOT NULL DEFAULT '',
    "bank_account" TEXT NOT NULL DEFAULT '',
    "bank_name" TEXT NOT NULL DEFAULT '',
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pay_profile_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "pay_allowance" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "amount" DECIMAL(14,0) NOT NULL,
    "insured" BOOLEAN NOT NULL DEFAULT false,
    "taxable" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "pay_allowance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_adjustment" (
    "id" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "amount" DECIMAL(14,0) NOT NULL,
    "taxable" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "pay_adjustment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payslip" (
    "id" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "gross" DECIMAL(14,0) NOT NULL,
    "net" DECIMAL(14,0) NOT NULL,
    "lines" JSONB NOT NULL,

    CONSTRAINT "payslip_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "attendance_punch_user_id_day_idx" ON "attendance_punch"("user_id", "day");

-- CreateIndex
CREATE INDEX "attendance_request_user_id_from_day_idx" ON "attendance_request"("user_id", "from_day");

-- CreateIndex
CREATE UNIQUE INDEX "timesheet_month_user_id_key" ON "timesheet"("month", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "payslip_month_user_id_key" ON "payslip"("month", "user_id");

-- AddForeignKey
ALTER TABLE "timesheet" ADD CONSTRAINT "timesheet_month_fkey" FOREIGN KEY ("month") REFERENCES "pay_period"("month") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_allowance" ADD CONSTRAINT "pay_allowance_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "pay_profile"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_adjustment" ADD CONSTRAINT "pay_adjustment_month_fkey" FOREIGN KEY ("month") REFERENCES "pay_period"("month") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payslip" ADD CONSTRAINT "payslip_month_fkey" FOREIGN KEY ("month") REFERENCES "pay_period"("month") ON DELETE CASCADE ON UPDATE CASCADE;


-- OP-02: ADM-03 runs attendance and payroll under ADM-01 (QT-NS-02); FIN-01 checks, BOD-01 approves, FIN-02 pays.
UPDATE "position" SET "permissions" = array_append("permissions", 'ops.payroll')
WHERE "code" IN ('HOME-ADM-01', 'HOME-ADM-03') AND NOT ('ops.payroll' = ANY("permissions"));
UPDATE "position" SET "permissions" = array_append("permissions", 'ops.payroll.view')
WHERE "code" IN ('HOME-FIN-01', 'HOME-FIN-02', 'HOME-BOD-01') AND NOT ('ops.payroll.view' = ANY("permissions"));
