-- CreateEnum
CREATE TYPE "TmdtKind" AS ENUM ('PRELIMINARY', 'FIRST_APPROVAL', 'ADJUSTMENT', 'REVIEW_UPDATE');

-- CreateEnum
CREATE TYPE "CostPart" AS ENUM ('NOXH', 'KDTM', 'COMMON');

-- CreateEnum
CREATE TYPE "ProcPackageStatus" AS ENUM ('PLANNED', 'SELECTING', 'AWARDED', 'SIGNED', 'CANCELLED', 'MERGED');

-- CreateEnum
CREATE TYPE "PlanKind" AS ENUM ('FIRST', 'ADJUSTMENT', 'ADDITION');

-- CreateEnum
CREATE TYPE "CriterionGroup" AS ENUM ('ELIGIBILITY', 'CAPABILITY', 'PRICE');

-- CreateEnum
CREATE TYPE "RfpStatus" AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'ISSUED');

-- CreateEnum
CREATE TYPE "BidChannel" AS ENUM ('DIRECT', 'POST', 'EMAIL', 'SYSTEM');

-- CreateEnum
CREATE TYPE "CheckVerdict" AS ENUM ('PASS', 'FAIL', 'NOT_APPLICABLE');

-- AlterTable
ALTER TABLE "contract" ADD COLUMN     "package_id" UUID;

-- CreateTable
CREATE TABLE "tmdt_version" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "TmdtKind" NOT NULL,
    "previous_id" UUID,
    "reference_on" DATE,
    "price_basis" TEXT NOT NULL DEFAULT '',
    "preparation_basis" TEXT NOT NULL DEFAULT '',
    "reviewer" TEXT NOT NULL DEFAULT '',
    "review_ref" TEXT NOT NULL DEFAULT '',
    "decision_ref" TEXT NOT NULL DEFAULT '',
    "decided_on" DATE,
    "split_by_part" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT NOT NULL DEFAULT '',
    "status" "RecordStatus" NOT NULL DEFAULT 'DRAFT',
    "request_id" UUID,
    "approved_at" TIMESTAMP(3),
    "source_key" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tmdt_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tmdt_line" (
    "id" UUID NOT NULL,
    "version_id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "cost_code" TEXT NOT NULL,
    "item" TEXT NOT NULL DEFAULT '',
    "part" "CostPart",
    "before_tax" DECIMAL(18,0),
    "tax" DECIMAL(18,0),
    "after_tax" DECIMAL(18,0) NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "tmdt_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blocked_attempt" (
    "id" UUID NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "project_code" TEXT,
    "user_id" UUID,
    "seats" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "rule" TEXT NOT NULL,
    "record_kind" TEXT NOT NULL,
    "record_ref" TEXT NOT NULL DEFAULT '',
    "summary" TEXT NOT NULL,

    CONSTRAINT "blocked_attempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "proc_package" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "lot_code" TEXT,
    "cost_code" TEXT,
    "part" "CostPart" NOT NULL DEFAULT 'COMMON',
    "package_type" TEXT NOT NULL,
    "selection_method" TEXT,
    "selection_text" TEXT NOT NULL DEFAULT '',
    "price" DECIMAL(18,0),
    "price_ref" TEXT NOT NULL DEFAULT '',
    "expected_contractor" TEXT NOT NULL DEFAULT '',
    "funding" TEXT NOT NULL DEFAULT '',
    "status" "ProcPackageStatus" NOT NULL DEFAULT 'PLANNED',
    "status_reason" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "source_key" TEXT,
    "search" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "proc_package_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "package_estimate" (
    "id" UUID NOT NULL,
    "package_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "prepared_on" DATE,
    "price_basis" TEXT NOT NULL DEFAULT '',
    "prepared_by" TEXT NOT NULL DEFAULT '',
    "before_tax" DECIMAL(18,0) NOT NULL,
    "tax" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "after_tax" DECIMAL(18,0) NOT NULL,
    "contingency" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "reviewer" TEXT NOT NULL DEFAULT '',
    "review_ref" TEXT NOT NULL DEFAULT '',
    "independent" BOOLEAN NOT NULL DEFAULT false,
    "approval_ref" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "status" "RecordStatus" NOT NULL DEFAULT 'DRAFT',
    "request_id" UUID,
    "approved_at" TIMESTAMP(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "package_estimate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "procurement_plan" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "PlanKind" NOT NULL DEFAULT 'FIRST',
    "replaces_id" UUID,
    "reason" TEXT NOT NULL DEFAULT '',
    "decision_ref" TEXT NOT NULL DEFAULT '',
    "decided_on" DATE,
    "issuer" TEXT NOT NULL DEFAULT '',
    "summary" TEXT NOT NULL DEFAULT '',
    "status" "RecordStatus" NOT NULL DEFAULT 'DRAFT',
    "request_id" UUID,
    "approved_at" TIMESTAMP(3),
    "source_key" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "procurement_plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "procurement_plan_line" (
    "id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "package_id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "selection_method" TEXT NOT NULL,
    "scope" TEXT NOT NULL DEFAULT '',
    "funding" TEXT NOT NULL DEFAULT '',
    "duration_days" INTEGER,
    "start_on" DATE,
    "result_on" DATE,
    "sign_on" DATE,
    "inviter" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "procurement_plan_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rfp_template" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "package_type" TEXT NOT NULL,
    "selection_method" TEXT NOT NULL,
    "form" TEXT NOT NULL DEFAULT '',
    "version" INTEGER NOT NULL DEFAULT 1,
    "valid_from" DATE,
    "valid_to" DATE,
    "body" TEXT NOT NULL DEFAULT '',
    "status" "RecordStatus" NOT NULL DEFAULT 'DRAFT',
    "request_id" UUID,
    "approved_at" TIMESTAMP(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rfp_template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rfp_criterion" (
    "id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "group" "CriterionGroup" NOT NULL,
    "content" TEXT NOT NULL,
    "method" TEXT NOT NULL DEFAULT '',
    "threshold" TEXT NOT NULL DEFAULT '',
    "default_source" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "rfp_criterion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rfp_field" (
    "id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT '',
    "required" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "rfp_field_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rfp" (
    "id" UUID NOT NULL,
    "package_id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "selection_method" TEXT NOT NULL,
    "inviter" TEXT NOT NULL DEFAULT '',
    "values" JSONB NOT NULL DEFAULT '{}',
    "documents" JSONB NOT NULL DEFAULT '[]',
    "issued_on" DATE,
    "deadline" TIMESTAMP(3),
    "status" "RfpStatus" NOT NULL DEFAULT 'DRAFT',
    "request_id" UUID,
    "prepared_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rfp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rfp_invitee" (
    "id" UUID NOT NULL,
    "rfp_id" UUID NOT NULL,
    "bidder" TEXT NOT NULL,
    "tax_code" TEXT,
    "letter_ref" TEXT NOT NULL DEFAULT '',
    "sent_on" DATE,

    CONSTRAINT "rfp_invitee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bid" (
    "id" UUID NOT NULL,
    "package_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "bidder" TEXT NOT NULL,
    "tax_code" TEXT,
    "not_invited_reason" TEXT NOT NULL DEFAULT '',
    "channel" "BidChannel" NOT NULL DEFAULT 'DIRECT',
    "received_at" TIMESTAMP(3) NOT NULL,
    "before_tax" DECIMAL(18,0) NOT NULL,
    "tax" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "after_tax" DECIMAL(18,0) NOT NULL,
    "duration_days" INTEGER,
    "valid_until" DATE,
    "bond_issuer" TEXT NOT NULL DEFAULT '',
    "bond_number" TEXT NOT NULL DEFAULT '',
    "bond_value" DECIMAL(18,0),
    "bond_until" DATE,
    "status" "RecordStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bid_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bid_check" (
    "id" UUID NOT NULL,
    "bid_id" UUID NOT NULL,
    "criterion" TEXT NOT NULL,
    "group" "CriterionGroup" NOT NULL,
    "content" TEXT NOT NULL,
    "proposal" "CheckVerdict",
    "conclusion" "CheckVerdict",
    "reason" TEXT NOT NULL DEFAULT '',
    "value" TEXT NOT NULL DEFAULT '',
    "evidence" TEXT NOT NULL DEFAULT '',
    "decided_by_id" UUID,

    CONSTRAINT "bid_check_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "panel_member" (
    "id" UUID NOT NULL,
    "package_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "expertise" TEXT NOT NULL DEFAULT '',
    "role" TEXT NOT NULL DEFAULT '',
    "appointment_ref" TEXT NOT NULL DEFAULT '',
    "no_conflict" BOOLEAN NOT NULL DEFAULT false,
    "signed_report" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "panel_member_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "selection_result" (
    "id" UUID NOT NULL,
    "package_id" UUID NOT NULL,
    "bid_id" UUID,
    "selection_method" TEXT NOT NULL,
    "winner" TEXT NOT NULL,
    "tax_code" TEXT,
    "before_tax" DECIMAL(18,0) NOT NULL,
    "tax" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "after_tax" DECIMAL(18,0) NOT NULL,
    "contract_kind" TEXT NOT NULL DEFAULT '',
    "price_type" TEXT NOT NULL DEFAULT '',
    "duration_days" INTEGER,
    "funding" TEXT NOT NULL DEFAULT '',
    "decision_ref" TEXT NOT NULL DEFAULT '',
    "decision_on" DATE,
    "issuer" TEXT NOT NULL DEFAULT '',
    "summary" TEXT NOT NULL DEFAULT '',
    "needs_consent" BOOLEAN,
    "consent_reason" TEXT NOT NULL DEFAULT '',
    "status" "RecordStatus" NOT NULL DEFAULT 'DRAFT',
    "request_id" UUID,
    "approved_at" TIMESTAMP(3),
    "signed_ref" TEXT,
    "signed_on" DATE,
    "signed_at" TIMESTAMP(3),
    "signer" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "selection_result_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tmdt_version_source_key_key" ON "tmdt_version"("source_key");

-- CreateIndex
CREATE UNIQUE INDEX "tmdt_version_project_code_code_key" ON "tmdt_version"("project_code", "code");

-- CreateIndex
CREATE INDEX "tmdt_line_version_id_idx" ON "tmdt_line"("version_id");

-- CreateIndex
CREATE INDEX "blocked_attempt_project_code_at_idx" ON "blocked_attempt"("project_code", "at");

-- CreateIndex
CREATE UNIQUE INDEX "proc_package_source_key_key" ON "proc_package"("source_key");

-- CreateIndex
CREATE UNIQUE INDEX "proc_package_project_code_code_key" ON "proc_package"("project_code", "code");

-- CreateIndex
CREATE UNIQUE INDEX "package_estimate_package_id_version_key" ON "package_estimate"("package_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "procurement_plan_source_key_key" ON "procurement_plan"("source_key");

-- CreateIndex
CREATE UNIQUE INDEX "procurement_plan_project_code_code_key" ON "procurement_plan"("project_code", "code");

-- CreateIndex
CREATE UNIQUE INDEX "procurement_plan_line_plan_id_package_id_key" ON "procurement_plan_line"("plan_id", "package_id");

-- CreateIndex
CREATE UNIQUE INDEX "rfp_template_code_key" ON "rfp_template"("code");

-- CreateIndex
CREATE UNIQUE INDEX "rfp_criterion_template_id_code_key" ON "rfp_criterion"("template_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "rfp_field_template_id_key_key" ON "rfp_field"("template_id", "key");

-- CreateIndex
CREATE UNIQUE INDEX "bid_package_id_code_key" ON "bid"("package_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "bid_check_bid_id_criterion_key" ON "bid_check"("bid_id", "criterion");

-- CreateIndex
CREATE UNIQUE INDEX "panel_member_package_id_user_id_key" ON "panel_member"("package_id", "user_id");

-- AddForeignKey
ALTER TABLE "contract" ADD CONSTRAINT "contract_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "proc_package"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tmdt_line" ADD CONSTRAINT "tmdt_line_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "tmdt_version"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "package_estimate" ADD CONSTRAINT "package_estimate_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "proc_package"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "procurement_plan_line" ADD CONSTRAINT "procurement_plan_line_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "procurement_plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "procurement_plan_line" ADD CONSTRAINT "procurement_plan_line_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "proc_package"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rfp_criterion" ADD CONSTRAINT "rfp_criterion_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "rfp_template"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rfp_field" ADD CONSTRAINT "rfp_field_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "rfp_template"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rfp" ADD CONSTRAINT "rfp_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "proc_package"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rfp" ADD CONSTRAINT "rfp_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "rfp_template"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rfp_invitee" ADD CONSTRAINT "rfp_invitee_rfp_id_fkey" FOREIGN KEY ("rfp_id") REFERENCES "rfp"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bid" ADD CONSTRAINT "bid_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "proc_package"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bid_check" ADD CONSTRAINT "bid_check_bid_id_fkey" FOREIGN KEY ("bid_id") REFERENCES "bid"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "panel_member" ADD CONSTRAINT "panel_member_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "proc_package"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "selection_result" ADD CONSTRAINT "selection_result_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "proc_package"("id") ON DELETE CASCADE ON UPDATE CASCADE;

