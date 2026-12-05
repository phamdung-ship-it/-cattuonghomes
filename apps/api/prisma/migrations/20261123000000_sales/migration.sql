-- CreateEnum
CREATE TYPE "SaleUnitStatus" AS ENUM ('NOT_LAUNCHED', 'AVAILABLE', 'RESERVED', 'DEPOSITED', 'CONTRACTED', 'HANDED_OVER', 'TITLED', 'BLOCKED');

-- CreateEnum
CREATE TYPE "SaleRoundStatus" AS ENUM ('DRAFT', 'IN_APPROVAL', 'ACTIVE', 'RETIRED');

-- CreateEnum
CREATE TYPE "SalePolicyKind" AS ENUM ('DISCOUNT', 'PAYMENT_PLAN', 'GIFT');

-- CreateEnum
CREATE TYPE "SaleLeadSource" AS ENUM ('ADS', 'FACEBOOK', 'ZALO', 'WEBSITE', 'AGENT', 'REFERRAL', 'EVENT', 'WALK_IN', 'OTHER');

-- CreateEnum
CREATE TYPE "SaleLeadStatus" AS ENUM ('NEW', 'ASSIGNED', 'CONTACTED', 'QUALIFIED', 'CONVERTED', 'LOST');

-- CreateEnum
CREATE TYPE "SaleBookingStatus" AS ENUM ('PENDING_APPROVAL', 'HELD', 'DEPOSITED', 'CONVERTED', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SaleContractStatus" AS ENUM ('DRAFT', 'LEGAL_REVIEW', 'READY', 'SIGNED', 'LIQUIDATING', 'LIQUIDATED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SaleTicketStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'ANSWERED', 'ESCALATED', 'CLOSED');

-- AlterTable
ALTER TABLE "user" ADD COLUMN     "sale_agent_id" UUID;

-- CreateTable
CREATE TABLE "sale_setting" (
    "project_code" TEXT NOT NULL,
    "hold_hours" INTEGER NOT NULL DEFAULT 72,
    "hold_amount" DECIMAL(18,0) NOT NULL DEFAULT 50000000,
    "grace_days" INTEGER NOT NULL DEFAULT 10,
    "late_rate_per_day" DECIMAL(6,3) NOT NULL DEFAULT 0.05,
    "commission_after" INTEGER NOT NULL DEFAULT 1,
    "staff_commission" DECIMAL(6,3) NOT NULL DEFAULT 0.5,
    "account" TEXT NOT NULL DEFAULT '',
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_setting_pkey" PRIMARY KEY ("project_code")
);

-- CreateTable
CREATE TABLE "sale_unit" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "work_code" TEXT,
    "block" TEXT NOT NULL DEFAULT '',
    "floor" INTEGER,
    "code" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "bedrooms" INTEGER,
    "land_area" DECIMAL(10,2),
    "floor_area" DECIMAL(10,2),
    "direction" TEXT NOT NULL DEFAULT '',
    "view" TEXT NOT NULL DEFAULT '',
    "list_price" DECIMAL(18,0),
    "status" "SaleUnitStatus" NOT NULL DEFAULT 'NOT_LAUNCHED',
    "note" TEXT NOT NULL DEFAULT '',
    "search" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_unit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_price_list" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "SaleRoundStatus" NOT NULL DEFAULT 'DRAFT',
    "effective_from" DATE,
    "effective_to" DATE,
    "note" TEXT NOT NULL DEFAULT '',
    "approval_request_id" UUID,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_price_list_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_price_item" (
    "price_list_id" UUID NOT NULL,
    "unit_id" UUID NOT NULL,
    "price" DECIMAL(18,0) NOT NULL,
    "vat_rate" DECIMAL(5,2) NOT NULL DEFAULT 10,
    "deposit" DECIMAL(18,0),

    CONSTRAINT "sale_price_item_pkey" PRIMARY KEY ("price_list_id","unit_id")
);

-- CreateTable
CREATE TABLE "sale_policy" (
    "id" UUID NOT NULL,
    "price_list_id" UUID NOT NULL,
    "kind" "SalePolicyKind" NOT NULL,
    "name" TEXT NOT NULL,
    "percent" DECIMAL(6,3),
    "amount" DECIMAL(18,0),
    "plan" JSONB NOT NULL DEFAULT '[]',
    "gift" TEXT NOT NULL DEFAULT '',
    "condition" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "sale_policy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_launch_check" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "basis" TEXT NOT NULL DEFAULT '',
    "document_ref" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "confirmed_by_id" UUID,
    "confirmed_at" TIMESTAMP(3),
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sale_launch_check_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_agent" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tax_code" TEXT NOT NULL DEFAULT '',
    "contract_no" TEXT NOT NULL DEFAULT '',
    "contract_from" DATE,
    "contract_to" DATE,
    "commission_rate" DECIMAL(6,3) NOT NULL DEFAULT 2,
    "contact" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_agent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_campaign" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "project_code" TEXT,
    "name" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "budget" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "spent" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "from_on" DATE NOT NULL,
    "to_on" DATE NOT NULL,
    "goal_leads" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "approval_request_id" UUID,
    "result" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_campaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_content" (
    "id" UUID NOT NULL,
    "campaign_id" UUID,
    "title" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT '',
    "body" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "checked_by_id" UUID,
    "checked_at" TIMESTAMP(3),
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_content_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_lead" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "source" "SaleLeadSource" NOT NULL DEFAULT 'OTHER',
    "status" "SaleLeadStatus" NOT NULL DEFAULT 'NEW',
    "score" INTEGER NOT NULL DEFAULT 0,
    "project_code" TEXT,
    "campaign_id" UUID,
    "agent_id" UUID,
    "assigned_to_id" UUID,
    "assigned_at" TIMESTAMP(3),
    "contacted_at" TIMESTAMP(3),
    "budget" DECIMAL(18,0),
    "interest" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "lost_reason" TEXT NOT NULL DEFAULT '',
    "consent" BOOLEAN NOT NULL DEFAULT false,
    "consent_at" TIMESTAMP(3),
    "duplicate_of" TEXT,
    "customer_id" UUID,
    "created_by_id" UUID,
    "search" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_lead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_customer" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'PERSON',
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "id_no" TEXT NOT NULL DEFAULT '',
    "id_issued_on" DATE,
    "id_issued_by" TEXT NOT NULL DEFAULT '',
    "birth_date" DATE,
    "address" TEXT NOT NULL DEFAULT '',
    "source" "SaleLeadSource" NOT NULL DEFAULT 'OTHER',
    "agent_id" UUID,
    "consent" BOOLEAN NOT NULL DEFAULT false,
    "consent_at" TIMESTAMP(3),
    "note" TEXT NOT NULL DEFAULT '',
    "search" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_customer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_interaction" (
    "id" UUID NOT NULL,
    "lead_id" UUID,
    "customer_id" UUID,
    "user_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "content" TEXT NOT NULL DEFAULT '',
    "outcome" TEXT NOT NULL DEFAULT '',
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "next_at" TIMESTAMP(3),

    CONSTRAINT "sale_interaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_booking" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "unit_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "lead_id" UUID,
    "agent_id" UUID,
    "sales_user_id" UUID NOT NULL,
    "price_list_id" UUID NOT NULL,
    "policy_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "plan_id" UUID,
    "base_price" DECIMAL(18,0) NOT NULL,
    "policy_discount" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "extra_discount" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "extra_reason" TEXT NOT NULL DEFAULT '',
    "net_price" DECIMAL(18,0) NOT NULL,
    "vat_rate" DECIMAL(5,2) NOT NULL DEFAULT 10,
    "hold_amount" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "deposit_amount" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "deposit_on" DATE,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "status" "SaleBookingStatus" NOT NULL DEFAULT 'HELD',
    "approval_request_id" UUID,
    "cancel_reason" TEXT NOT NULL DEFAULT '',
    "cancelled_at" TIMESTAMP(3),
    "note" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_booking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_template" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "updated_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_contract" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'SPA',
    "contract_no" TEXT,
    "booking_id" UUID,
    "project_code" TEXT NOT NULL,
    "unit_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "agent_id" UUID,
    "sales_user_id" UUID NOT NULL,
    "template_id" UUID,
    "template_version" INTEGER,
    "body" TEXT NOT NULL DEFAULT '',
    "edited" BOOLEAN NOT NULL DEFAULT false,
    "price" DECIMAL(18,0) NOT NULL,
    "discount" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "total" DECIMAL(18,0) NOT NULL,
    "late_rate_per_day" DECIMAL(6,3) NOT NULL DEFAULT 0.05,
    "grace_days" INTEGER NOT NULL DEFAULT 10,
    "status" "SaleContractStatus" NOT NULL DEFAULT 'DRAFT',
    "sign_method" TEXT,
    "signed_on" DATE,
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMP(3),
    "review_note" TEXT NOT NULL DEFAULT '',
    "approval_request_id" UUID,
    "liquidation" JSONB,
    "liquidated_on" DATE,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_contract_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_appendix" (
    "id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "no" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL DEFAULT '',
    "signed_on" DATE,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sale_appendix_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_transfer" (
    "id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "from_customer_id" UUID NOT NULL,
    "to_customer_id" UUID NOT NULL,
    "fee" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "note" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'IN_APPROVAL',
    "approval_request_id" UUID,
    "done_on" DATE,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sale_transfer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_installment" (
    "id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "no" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "percent" DECIMAL(6,3),
    "amount" DECIMAL(18,0) NOT NULL,
    "due_on" DATE NOT NULL,
    "paid_amount" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "paid_on" DATE,
    "waived" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "invoice_no" TEXT NOT NULL DEFAULT '',
    "invoice_on" DATE,

    CONSTRAINT "sale_installment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_receipt" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "contract_id" UUID,
    "installment_id" UUID,
    "booking_id" UUID,
    "kind" TEXT NOT NULL DEFAULT 'INSTALLMENT',
    "amount" DECIMAL(18,0) NOT NULL,
    "paid_on" DATE NOT NULL,
    "method" TEXT NOT NULL DEFAULT 'BANK',
    "account" TEXT NOT NULL DEFAULT '',
    "bank_ref" TEXT NOT NULL DEFAULT '',
    "bank_line_id" UUID,
    "note" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sale_receipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_bank_line" (
    "id" UUID NOT NULL,
    "account" TEXT NOT NULL,
    "on" DATE NOT NULL,
    "amount" DECIMAL(18,0) NOT NULL,
    "content" TEXT NOT NULL,
    "ref" TEXT NOT NULL DEFAULT '',
    "imported_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sale_bank_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_commission" (
    "id" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "lines" JSONB NOT NULL DEFAULT '[]',
    "total" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "approval_request_id" UUID,
    "paid_on" DATE,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_commission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_ticket" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "customer_id" UUID NOT NULL,
    "contract_id" UUID,
    "kind" TEXT NOT NULL DEFAULT 'REQUEST',
    "category" TEXT NOT NULL DEFAULT 'OTHER',
    "channel" TEXT NOT NULL DEFAULT 'HOTLINE',
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL DEFAULT '',
    "status" "SaleTicketStatus" NOT NULL DEFAULT 'OPEN',
    "assigned_seat" TEXT,
    "assigned_to_id" UUID,
    "respond_by" TIMESTAMP(3) NOT NULL,
    "resolve_by" TIMESTAMP(3) NOT NULL,
    "answer" TEXT NOT NULL DEFAULT '',
    "answered_at" TIMESTAMP(3),
    "escalated_at" TIMESTAMP(3),
    "closed_at" TIMESTAMP(3),
    "rating" INTEGER,
    "rating_note" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_ticket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_handover" (
    "contract_id" UUID NOT NULL,
    "planned_on" DATE,
    "handed_on" DATE,
    "rating" INTEGER,
    "title_steps" JSONB NOT NULL DEFAULT '[]',
    "note" TEXT NOT NULL DEFAULT '',
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_handover_pkey" PRIMARY KEY ("contract_id")
);

-- CreateIndex
CREATE INDEX "sale_unit_project_code_status_idx" ON "sale_unit"("project_code", "status");

-- CreateIndex
CREATE UNIQUE INDEX "sale_unit_project_code_code_key" ON "sale_unit"("project_code", "code");

-- CreateIndex
CREATE UNIQUE INDEX "sale_price_list_code_key" ON "sale_price_list"("code");

-- CreateIndex
CREATE UNIQUE INDEX "sale_price_list_project_code_version_key" ON "sale_price_list"("project_code", "version");

-- CreateIndex
CREATE INDEX "sale_launch_check_project_code_idx" ON "sale_launch_check"("project_code");

-- CreateIndex
CREATE UNIQUE INDEX "sale_agent_code_key" ON "sale_agent"("code");

-- CreateIndex
CREATE UNIQUE INDEX "sale_campaign_code_key" ON "sale_campaign"("code");

-- CreateIndex
CREATE UNIQUE INDEX "sale_lead_code_key" ON "sale_lead"("code");

-- CreateIndex
CREATE INDEX "sale_lead_phone_idx" ON "sale_lead"("phone");

-- CreateIndex
CREATE INDEX "sale_lead_status_assigned_to_id_idx" ON "sale_lead"("status", "assigned_to_id");

-- CreateIndex
CREATE UNIQUE INDEX "sale_customer_code_key" ON "sale_customer"("code");

-- CreateIndex
CREATE INDEX "sale_customer_phone_idx" ON "sale_customer"("phone");

-- CreateIndex
CREATE INDEX "sale_customer_id_no_idx" ON "sale_customer"("id_no");

-- CreateIndex
CREATE INDEX "sale_interaction_lead_id_idx" ON "sale_interaction"("lead_id");

-- CreateIndex
CREATE INDEX "sale_interaction_customer_id_idx" ON "sale_interaction"("customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "sale_booking_code_key" ON "sale_booking"("code");

-- CreateIndex
CREATE INDEX "sale_booking_unit_id_status_idx" ON "sale_booking"("unit_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "sale_contract_code_key" ON "sale_contract"("code");

-- CreateIndex
CREATE UNIQUE INDEX "sale_contract_contract_no_key" ON "sale_contract"("contract_no");

-- CreateIndex
CREATE UNIQUE INDEX "sale_contract_booking_id_key" ON "sale_contract"("booking_id");

-- CreateIndex
CREATE INDEX "sale_contract_project_code_status_idx" ON "sale_contract"("project_code", "status");

-- CreateIndex
CREATE UNIQUE INDEX "sale_appendix_contract_id_no_key" ON "sale_appendix"("contract_id", "no");

-- CreateIndex
CREATE INDEX "sale_installment_due_on_idx" ON "sale_installment"("due_on");

-- CreateIndex
CREATE UNIQUE INDEX "sale_installment_contract_id_no_key" ON "sale_installment"("contract_id", "no");

-- CreateIndex
CREATE UNIQUE INDEX "sale_receipt_code_key" ON "sale_receipt"("code");

-- CreateIndex
CREATE UNIQUE INDEX "sale_receipt_bank_line_id_key" ON "sale_receipt"("bank_line_id");

-- CreateIndex
CREATE INDEX "sale_receipt_paid_on_idx" ON "sale_receipt"("paid_on");

-- CreateIndex
CREATE UNIQUE INDEX "sale_bank_line_account_on_amount_content_key" ON "sale_bank_line"("account", "on", "amount", "content");

-- CreateIndex
CREATE UNIQUE INDEX "sale_commission_month_key" ON "sale_commission"("month");

-- CreateIndex
CREATE UNIQUE INDEX "sale_ticket_code_key" ON "sale_ticket"("code");

-- CreateIndex
CREATE INDEX "sale_ticket_status_idx" ON "sale_ticket"("status");

-- AddForeignKey
ALTER TABLE "sale_setting" ADD CONSTRAINT "sale_setting_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_unit" ADD CONSTRAINT "sale_unit_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_price_item" ADD CONSTRAINT "sale_price_item_price_list_id_fkey" FOREIGN KEY ("price_list_id") REFERENCES "sale_price_list"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_price_item" ADD CONSTRAINT "sale_price_item_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "sale_unit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_policy" ADD CONSTRAINT "sale_policy_price_list_id_fkey" FOREIGN KEY ("price_list_id") REFERENCES "sale_price_list"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_content" ADD CONSTRAINT "sale_content_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "sale_campaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_lead" ADD CONSTRAINT "sale_lead_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "sale_campaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_lead" ADD CONSTRAINT "sale_lead_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "sale_agent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_lead" ADD CONSTRAINT "sale_lead_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "sale_customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_customer" ADD CONSTRAINT "sale_customer_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "sale_agent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_interaction" ADD CONSTRAINT "sale_interaction_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "sale_lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_interaction" ADD CONSTRAINT "sale_interaction_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "sale_customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_booking" ADD CONSTRAINT "sale_booking_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "sale_unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_booking" ADD CONSTRAINT "sale_booking_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "sale_customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_booking" ADD CONSTRAINT "sale_booking_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "sale_agent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_booking" ADD CONSTRAINT "sale_booking_price_list_id_fkey" FOREIGN KEY ("price_list_id") REFERENCES "sale_price_list"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_contract" ADD CONSTRAINT "sale_contract_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "sale_booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_contract" ADD CONSTRAINT "sale_contract_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "sale_unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_contract" ADD CONSTRAINT "sale_contract_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "sale_customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_contract" ADD CONSTRAINT "sale_contract_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "sale_agent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_appendix" ADD CONSTRAINT "sale_appendix_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "sale_contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_transfer" ADD CONSTRAINT "sale_transfer_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "sale_contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_installment" ADD CONSTRAINT "sale_installment_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "sale_contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_receipt" ADD CONSTRAINT "sale_receipt_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "sale_contract"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_receipt" ADD CONSTRAINT "sale_receipt_installment_id_fkey" FOREIGN KEY ("installment_id") REFERENCES "sale_installment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_receipt" ADD CONSTRAINT "sale_receipt_bank_line_id_fkey" FOREIGN KEY ("bank_line_id") REFERENCES "sale_bank_line"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_ticket" ADD CONSTRAINT "sale_ticket_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "sale_customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_ticket" ADD CONSTRAINT "sale_ticket_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "sale_contract"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_handover" ADD CONSTRAINT "sale_handover_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "sale_contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Sales rights for the seats that own them (Phụ lục H §11).
UPDATE "position" SET permissions = array_append(permissions, 'sale.view') WHERE code = 'HOME-SAL-01' AND NOT ('sale.view' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'sale.products') WHERE code = 'HOME-SAL-01' AND NOT ('sale.products' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'sale.crm') WHERE code = 'HOME-SAL-01' AND NOT ('sale.crm' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'sale.deal') WHERE code = 'HOME-SAL-01' AND NOT ('sale.deal' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'sale.agents') WHERE code = 'HOME-SAL-01' AND NOT ('sale.agents' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'sale.marketing') WHERE code = 'HOME-SAL-01' AND NOT ('sale.marketing' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'sale.care') WHERE code = 'HOME-SAL-01' AND NOT ('sale.care' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'sale.view') WHERE code = 'HOME-SAL-02' AND NOT ('sale.view' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'sale.crm') WHERE code = 'HOME-SAL-02' AND NOT ('sale.crm' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'sale.deal') WHERE code = 'HOME-SAL-02' AND NOT ('sale.deal' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'sale.care') WHERE code = 'HOME-SAL-02' AND NOT ('sale.care' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'sale.view') WHERE code = 'HOME-SAL-03' AND NOT ('sale.view' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'sale.crm') WHERE code = 'HOME-SAL-03' AND NOT ('sale.crm' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'sale.marketing') WHERE code = 'HOME-SAL-03' AND NOT ('sale.marketing' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'sale.view') WHERE code = 'HOME-ADM-02' AND NOT ('sale.view' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'sale.launch') WHERE code = 'HOME-ADM-02' AND NOT ('sale.launch' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'sale.view') WHERE code = 'HOME-FIN-01' AND NOT ('sale.view' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'sale.view') WHERE code = 'HOME-FIN-02' AND NOT ('sale.view' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'sale.receipts') WHERE code = 'HOME-FIN-02' AND NOT ('sale.receipts' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'sale.view') WHERE code = 'HOME-BOD-01' AND NOT ('sale.view' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'sale.view') WHERE code = 'HOME-IC-01' AND NOT ('sale.view' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'sale.view') WHERE code = 'HOME-PMO-02' AND NOT ('sale.view' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'sale.care') WHERE code = 'HOME-PMO-02' AND NOT ('sale.care' = ANY(permissions));
