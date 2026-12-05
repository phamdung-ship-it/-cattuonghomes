-- AlterTable
ALTER TABLE "sale_setting" ADD COLUMN     "crm_rules" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "intake_key" TEXT,
ADD COLUMN     "money_rules" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "portfolio" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "sale_agent" ADD COLUMN     "appraisal" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "approval_request_id" UUID,
ADD COLUMN     "approved_at" TIMESTAMP(3),
ADD COLUMN     "end_reason" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "end_request_id" UUID,
ADD COLUMN     "groups" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "owner" "SaleOwner" NOT NULL DEFAULT 'BLOCK',
ADD COLUMN     "projects" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "sale_lead" ADD COLUMN     "do_not_contact" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "group" TEXT,
ADD COLUMN     "qualify_by" TIMESTAMP(3),
ADD COLUMN     "screen_note" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "screened_at" TIMESTAMP(3),
ADD COLUMN     "screened_by_id" UUID,
ADD COLUMN     "via_form" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "sale_customer" ADD COLUMN     "do_not_contact" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "sale_contract" ADD COLUMN     "shares" JSONB NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "sale_bank_line" ADD COLUMN     "held_at" TIMESTAMP(3),
ADD COLUMN     "note" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "refund_amount" DECIMAL(18,0),
ADD COLUMN     "refund_on" DATE,
ADD COLUMN     "refund_reason" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "refund_ref" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "refund_request_id" UUID,
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'OPEN';

-- AlterTable
ALTER TABLE "sale_ticket" ADD COLUMN     "attempts" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "cause" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "project_code" TEXT,
ADD COLUMN     "urgent" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "sale_marketing_plan" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "lines" JSONB NOT NULL DEFAULT '[]',
    "note" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "approval_request_id" UUID,
    "submitted_at" TIMESTAMP(3),
    "late" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_marketing_plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_channel_spend" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "week_of" DATE NOT NULL,
    "source" "SaleLeadSource" NOT NULL,
    "amount" DECIMAL(18,0) NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_channel_spend_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_debt_action" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "project_code" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "contract_id" UUID,
    "lease_id" UUID,
    "debtor" TEXT NOT NULL,
    "days_late" INTEGER NOT NULL DEFAULT 0,
    "amount" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "reason" TEXT NOT NULL DEFAULT '',
    "promised_on" DATE,
    "measure" TEXT,
    "legal_opinion" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'DONE',
    "approval_request_id" UUID,
    "signed_by_id" UUID,
    "signed_at" TIMESTAMP(3),
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sale_debt_action_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_reconciliation" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "lines" JSONB NOT NULL DEFAULT '[]',
    "value" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "collected" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "owed" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "book_collected" DECIMAL(18,0),
    "note" TEXT NOT NULL DEFAULT '',
    "prepared_by_id" UUID NOT NULL,
    "finance_by_id" UUID,
    "finance_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_reconciliation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_ban_commission" (
    "id" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "points" JSONB NOT NULL DEFAULT '{}',
    "carry" JSONB NOT NULL DEFAULT '{}',
    "total" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "published_at" TIMESTAMP(3),
    "complain_by" TIMESTAMP(3),
    "approval_request_id" UUID,
    "head_request_id" UUID,
    "staff_approved_at" TIMESTAMP(3),
    "head_approved_at" TIMESTAMP(3),
    "checked_by_id" UUID,
    "checked_at" TIMESTAMP(3),
    "paid_on" DATE,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_ban_commission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_ban_commission_line" (
    "id" UUID NOT NULL,
    "sheet_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "user_id" UUID,
    "agent_id" UUID,
    "contract_id" UUID,
    "lease_id" UUID,
    "title_id" UUID,
    "milestone" INTEGER,
    "ref" TEXT NOT NULL DEFAULT '',
    "base" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "rate" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "amount" DECIMAL(18,0) NOT NULL,
    "complaint" TEXT NOT NULL DEFAULT '',
    "complaint_at" TIMESTAMP(3),
    "answer" TEXT NOT NULL DEFAULT '',
    "answered_at" TIMESTAMP(3),
    "confirmed_at" TIMESTAMP(3),
    "invoice_no" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "sale_ban_commission_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sale_marketing_plan_project_code_month_key" ON "sale_marketing_plan"("project_code", "month");

-- CreateIndex
CREATE UNIQUE INDEX "sale_channel_spend_project_code_week_of_source_key" ON "sale_channel_spend"("project_code", "week_of", "source");

-- CreateIndex
CREATE UNIQUE INDEX "sale_debt_action_code_key" ON "sale_debt_action"("code");

-- CreateIndex
CREATE INDEX "sale_debt_action_contract_id_idx" ON "sale_debt_action"("contract_id");

-- CreateIndex
CREATE INDEX "sale_debt_action_lease_id_idx" ON "sale_debt_action"("lease_id");

-- CreateIndex
CREATE INDEX "sale_debt_action_project_code_kind_idx" ON "sale_debt_action"("project_code", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "sale_reconciliation_project_code_month_key" ON "sale_reconciliation"("project_code", "month");

-- CreateIndex
CREATE UNIQUE INDEX "sale_ban_commission_month_key" ON "sale_ban_commission"("month");

-- CreateIndex
CREATE INDEX "sale_ban_commission_line_sheet_id_idx" ON "sale_ban_commission_line"("sheet_id");

-- CreateIndex
CREATE INDEX "sale_ban_commission_line_contract_id_idx" ON "sale_ban_commission_line"("contract_id");

-- CreateIndex
CREATE INDEX "sale_ban_commission_line_user_id_idx" ON "sale_ban_commission_line"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "sale_setting_intake_key_key" ON "sale_setting"("intake_key");

-- AddForeignKey
ALTER TABLE "sale_ban_commission_line" ADD CONSTRAINT "sale_ban_commission_line_sheet_id_fkey" FOREIGN KEY ("sheet_id") REFERENCES "sale_ban_commission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

