-- CreateEnum
CREATE TYPE "LabourContractKind" AS ENUM ('PROBATION', 'FIXED', 'INDEFINITE', 'SERVICE');

-- AlterTable

-- CreateTable
CREATE TABLE "employee_record" (
    "user_id" UUID NOT NULL,
    "birth_date" DATE,
    "gender" TEXT NOT NULL DEFAULT '',
    "id_number" TEXT NOT NULL DEFAULT '',
    "id_issued_on" DATE,
    "id_issued_by" TEXT NOT NULL DEFAULT '',
    "address" TEXT NOT NULL DEFAULT '',
    "personal_email" TEXT NOT NULL DEFAULT '',
    "emergency_contact" TEXT NOT NULL DEFAULT '',
    "education" TEXT NOT NULL DEFAULT '',
    "social_insurance_no" TEXT NOT NULL DEFAULT '',
    "joined_on" DATE,
    "probation_until" DATE,
    "left_on" DATE,
    "leave_reason" TEXT NOT NULL DEFAULT '',
    "handover" JSONB NOT NULL DEFAULT '{}',
    "note" TEXT NOT NULL DEFAULT '',
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employee_record_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "labour_contract" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "kind" "LabourContractKind" NOT NULL,
    "number" TEXT NOT NULL DEFAULT '',
    "signed_on" DATE NOT NULL,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE,
    "position" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "labour_contract_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "certificate" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "number" TEXT NOT NULL DEFAULT '',
    "issuer" TEXT NOT NULL DEFAULT '',
    "issued_on" DATE,
    "expires_on" DATE,
    "required" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "certificate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "training" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "course" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT '',
    "from_day" DATE NOT NULL,
    "to_day" DATE NOT NULL,
    "hours" DECIMAL(6,1),
    "cost" DECIMAL(14,0),
    "committed_until" DATE,
    "result" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "training_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grade_change" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "grade" TEXT NOT NULL,
    "step" INTEGER NOT NULL,
    "effective_on" DATE NOT NULL,
    "decision" TEXT NOT NULL DEFAULT '',
    "reason" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "grade_change_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "labour_contract_user_id_idx" ON "labour_contract"("user_id");

-- CreateIndex
CREATE INDEX "certificate_user_id_idx" ON "certificate"("user_id");

-- CreateIndex
CREATE INDEX "training_user_id_idx" ON "training"("user_id");

-- CreateIndex
CREATE INDEX "grade_change_user_id_effective_on_idx" ON "grade_change"("user_id", "effective_on");


-- The joining and probation dates move from the confidential pay profile to the staff file.
INSERT INTO "employee_record" ("user_id", "joined_on", "probation_until", "updated_at")
SELECT "user_id", "joined_on", "probation_until", now() FROM "pay_profile"
WHERE "joined_on" IS NOT NULL OR "probation_until" IS NOT NULL;
ALTER TABLE "pay_profile" DROP COLUMN "joined_on", DROP COLUMN "probation_until";

-- OP-01: ADM-03 keeps the staff files under ADM-01 (QT-NS-01, 04, 05).
UPDATE "position" SET "permissions" = array_append("permissions", 'ops.staff')
WHERE "code" IN ('HOME-ADM-01', 'HOME-ADM-03') AND NOT ('ops.staff' = ANY("permissions"));
