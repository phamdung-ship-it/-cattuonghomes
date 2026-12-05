-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "StepStatus" AS ENUM ('WAITING', 'PENDING', 'APPROVED', 'REJECTED');

-- AlterTable
ALTER TABLE "delegation" ADD COLUMN     "max_amount" DECIMAL(18,0);

-- CreateTable
CREATE TABLE "approval_rule" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "percent_base" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "approval_rule_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "approval_tier" (
    "id" UUID NOT NULL,
    "rule_code" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "max_amount" DECIMAL(18,0),
    "max_percent" DECIMAL(6,2),
    "either_limit" BOOLEAN NOT NULL DEFAULT false,
    "steps" TEXT[],

    CONSTRAINT "approval_tier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_request" (
    "id" UUID NOT NULL,
    "rule_code" TEXT NOT NULL,
    "doc_ref" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "link" TEXT,
    "amount" DECIMAL(18,0) NOT NULL,
    "percent" DECIMAL(6,2),
    "ruled_amount" DECIMAL(18,0) NOT NULL,
    "project_code" TEXT,
    "partner_key" TEXT,
    "package_code" TEXT,
    "created_by_id" UUID NOT NULL,
    "preparer_position" TEXT,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "current_step" INTEGER NOT NULL DEFAULT 0,
    "search" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_at" TIMESTAMP(3),

    CONSTRAINT "approval_request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_step" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "order" INTEGER NOT NULL,
    "token" TEXT NOT NULL,
    "position_code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "check" BOOLEAN NOT NULL DEFAULT false,
    "status" "StepStatus" NOT NULL DEFAULT 'WAITING',
    "decided_by_id" UUID,
    "decided_at" TIMESTAMP(3),
    "note" TEXT,

    CONSTRAINT "approval_step_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "link" TEXT,
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "approval_tier_rule_code_idx" ON "approval_tier"("rule_code");

-- CreateIndex
CREATE INDEX "approval_request_rule_code_partner_key_package_code_created_idx" ON "approval_request"("rule_code", "partner_key", "package_code", "created_at");

-- CreateIndex
CREATE INDEX "approval_request_created_by_id_idx" ON "approval_request"("created_by_id");

-- CreateIndex
CREATE INDEX "approval_request_status_idx" ON "approval_request"("status");

-- CreateIndex
CREATE INDEX "approval_step_position_code_status_idx" ON "approval_step"("position_code", "status");

-- CreateIndex
CREATE UNIQUE INDEX "approval_step_request_id_order_key" ON "approval_step"("request_id", "order");

-- CreateIndex
CREATE INDEX "notification_user_id_created_at_idx" ON "notification"("user_id", "created_at");

-- AddForeignKey
ALTER TABLE "approval_tier" ADD CONSTRAINT "approval_tier_rule_code_fkey" FOREIGN KEY ("rule_code") REFERENCES "approval_rule"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_request" ADD CONSTRAINT "approval_request_rule_code_fkey" FOREIGN KEY ("rule_code") REFERENCES "approval_rule"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_request" ADD CONSTRAINT "approval_request_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_step" ADD CONSTRAINT "approval_step_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "approval_request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_step" ADD CONSTRAINT "approval_step_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification" ADD CONSTRAINT "notification_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
