-- CreateEnum
CREATE TYPE "StaffReportKind" AS ENUM ('MONTH', 'QUARTER', 'YEAR');

-- CreateEnum
CREATE TYPE "SuccessionReadiness" AS ENUM ('NOW', 'ONE_YEAR', 'TWO_YEARS');

-- AlterEnum
ALTER TYPE "AttendanceRequestKind" ADD VALUE 'REMOTE';

-- AlterTable
ALTER TABLE "attendance_request" ADD COLUMN     "flag" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "pay_profile" ADD COLUMN     "leave_carried_year" INTEGER;

-- CreateTable
CREATE TABLE "staff_report" (
    "id" UUID NOT NULL,
    "kind" "StaffReportKind" NOT NULL,
    "period" TEXT NOT NULL,
    "figures" JSONB NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "approved_at" TIMESTAMP(3),
    "approved_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "staff_report_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "succession_candidate" (
    "id" UUID NOT NULL,
    "position_code" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "readiness" "SuccessionReadiness" NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "succession_candidate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "staff_report_kind_period_key" ON "staff_report"("kind", "period");

-- CreateIndex
CREATE UNIQUE INDEX "succession_candidate_position_code_user_id_key" ON "succession_candidate"("position_code", "user_id");


-- Carried days typed before this change count for the year they were typed in.
UPDATE "pay_profile" SET "leave_carried_year" = EXTRACT(YEAR FROM "updated_at")::int WHERE "leave_carried" > 0;
