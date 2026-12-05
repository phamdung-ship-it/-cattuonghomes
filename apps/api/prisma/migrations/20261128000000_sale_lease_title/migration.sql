-- AlterTable
ALTER TABLE "sale_handover" ADD COLUMN     "checklist" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "debt_at" TIMESTAMP(3),
ADD COLUMN     "debt_by_id" UUID,
ADD COLUMN     "debt_note" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "defects" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "electricity" DECIMAL(12,1),
ADD COLUMN     "keys" INTEGER,
ADD COLUMN     "notice_on" DATE,
ADD COLUMN     "proxy" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "recipient" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "record_no" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "rescheduled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "water" DECIMAL(12,1);

-- AlterTable
ALTER TABLE "sale_setting" ADD COLUMN     "care_rules" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "lease_rules" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "sale_lease_price" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "project_code" TEXT NOT NULL,
    "quarter" TEXT NOT NULL,
    "lines" JSONB NOT NULL DEFAULT '[]',
    "note" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "approval_request_id" UUID,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_lease_price_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_lease_prospect" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "project_code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'PERSON',
    "need" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT 'OTHER',
    "assigned_to_id" UUID,
    "contact_by" TIMESTAMP(3) NOT NULL,
    "contacted_at" TIMESTAMP(3),
    "id_no" TEXT NOT NULL DEFAULT '',
    "purpose" TEXT NOT NULL DEFAULT '',
    "occupants" INTEGER,
    "pay_note" TEXT NOT NULL DEFAULT '',
    "checked_at" TIMESTAMP(3),
    "checked_by_id" UUID,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "lost_reason" TEXT NOT NULL DEFAULT '',
    "search" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_lease_prospect_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_lease" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "project_code" TEXT NOT NULL,
    "prospect_id" UUID,
    "tenant_name" TEXT NOT NULL,
    "tenant_kind" TEXT NOT NULL DEFAULT 'PERSON',
    "tenant_id_no" TEXT NOT NULL DEFAULT '',
    "tenant_phone" TEXT NOT NULL DEFAULT '',
    "tenant_address" TEXT NOT NULL DEFAULT '',
    "purpose" TEXT NOT NULL DEFAULT '',
    "from_on" DATE NOT NULL,
    "to_on" DATE,
    "pay_months" INTEGER NOT NULL DEFAULT 1,
    "template_id" UUID,
    "body" TEXT NOT NULL DEFAULT '',
    "edited" BOOLEAN NOT NULL DEFAULT false,
    "sale_clause" BOOLEAN NOT NULL DEFAULT true,
    "legacy" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "deposit_on" DATE,
    "deposit_ref" TEXT NOT NULL DEFAULT '',
    "money_by_id" UUID,
    "money_at" TIMESTAMP(3),
    "approval_request_id" UUID,
    "signed_on" DATE,
    "handover" JSONB,
    "option" TEXT,
    "option_note" TEXT NOT NULL DEFAULT '',
    "option_at" TIMESTAMP(3),
    "extensions" JSONB NOT NULL DEFAULT '[]',
    "ending" JSONB,
    "search" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_lease_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_lease_line" (
    "id" UUID NOT NULL,
    "lease_id" UUID NOT NULL,
    "unit_id" UUID NOT NULL,
    "rent" DECIMAL(18,0) NOT NULL,
    "deposit" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "ended_on" DATE,

    CONSTRAINT "sale_lease_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_lease_period" (
    "id" UUID NOT NULL,
    "lease_id" UUID NOT NULL,
    "no" INTEGER NOT NULL,
    "from_on" DATE NOT NULL,
    "to_on" DATE NOT NULL,
    "due_on" DATE NOT NULL,
    "amount" DECIMAL(18,0) NOT NULL,
    "paid_amount" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "paid_on" DATE,
    "bank_ref" TEXT NOT NULL DEFAULT '',
    "debt_at" TIMESTAMP(3),

    CONSTRAINT "sale_lease_period_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_lease_offer" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "project_code" TEXT NOT NULL,
    "unit_id" UUID NOT NULL,
    "lease_id" UUID NOT NULL,
    "review" TEXT NOT NULL DEFAULT '',
    "review_at" TIMESTAMP(3),
    "review_by_id" UUID,
    "price" DECIMAL(18,0),
    "perk" TEXT NOT NULL DEFAULT '',
    "sent_on" DATE,
    "reply_by" DATE,
    "reply" TEXT,
    "reply_on" DATE,
    "viewings" JSONB NOT NULL DEFAULT '[]',
    "plan" TEXT,
    "tenant_agreed" BOOLEAN NOT NULL DEFAULT false,
    "plan_note" TEXT NOT NULL DEFAULT '',
    "plan_at" TIMESTAMP(3),
    "plan_by_id" UUID,
    "reconcile" JSONB,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_lease_offer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_repair" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "project_code" TEXT NOT NULL,
    "unit_id" UUID NOT NULL,
    "lease_id" UUID,
    "requester" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT 'TENANT',
    "description" TEXT NOT NULL,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "respond_by" TIMESTAMP(3) NOT NULL,
    "responded_at" TIMESTAMP(3),
    "priority" TEXT,
    "payer" TEXT,
    "items" JSONB NOT NULL DEFAULT '[]',
    "estimate" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "note" TEXT NOT NULL DEFAULT '',
    "approval_request_id" UUID,
    "approved_at" TIMESTAMP(3),
    "due_by" TIMESTAMP(3),
    "done_at" TIMESTAMP(3),
    "cost" DECIMAL(18,0),
    "accepted_at" TIMESTAMP(3),
    "tenant_confirm" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_repair_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_title_batch" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "project_code" TEXT NOT NULL,
    "service" TEXT NOT NULL DEFAULT '',
    "collect_on" DATE,
    "investor_at" TIMESTAMP(3),
    "investor_by_id" UUID,
    "investor_note" TEXT NOT NULL DEFAULT '',
    "notice_on" DATE,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_title_batch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_title" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "unit_code" TEXT NOT NULL,
    "unit_id" UUID,
    "contract_id" UUID,
    "customer_name" TEXT NOT NULL,
    "customer_phone" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT 'APP',
    "category" TEXT NOT NULL DEFAULT 'MISSING',
    "batch_id" UUID,
    "papers" JSONB NOT NULL DEFAULT '[]',
    "papers_due_on" DATE,
    "papers_done_on" DATE,
    "papers_by_id" UUID,
    "debt_at" TIMESTAMP(3),
    "debt_by_id" UUID,
    "tax_amount" DECIMAL(18,0),
    "tax_note" TEXT NOT NULL DEFAULT '',
    "checked_at" TIMESTAMP(3),
    "checked_by_id" UUID,
    "submitted_on" DATE,
    "receipt_no" TEXT NOT NULL DEFAULT '',
    "appointment_on" DATE,
    "returned_on" DATE,
    "return_kind" TEXT NOT NULL DEFAULT '',
    "return_reason" TEXT NOT NULL DEFAULT '',
    "fix_by" DATE,
    "returns" INTEGER NOT NULL DEFAULT 0,
    "issued_on" DATE,
    "issue_no" TEXT NOT NULL DEFAULT '',
    "book_no" TEXT NOT NULL DEFAULT '',
    "final_debt_at" TIMESTAMP(3),
    "final_debt_by_id" UUID,
    "notice_on" DATE,
    "delivered_on" DATE,
    "recipient" TEXT NOT NULL DEFAULT '',
    "recipient_id_no" TEXT NOT NULL DEFAULT '',
    "proxy" BOOLEAN NOT NULL DEFAULT false,
    "record_no" TEXT NOT NULL DEFAULT '',
    "search" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_title_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_title_count" (
    "id" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "counted_on" DATE NOT NULL,
    "expected" INTEGER NOT NULL,
    "found" INTEGER NOT NULL,
    "missing" TEXT NOT NULL DEFAULT '',
    "counted_by_id" UUID NOT NULL,
    "witness_id" UUID,
    "witness_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sale_title_count_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sale_lease_price_code_key" ON "sale_lease_price"("code");

-- CreateIndex
CREATE INDEX "sale_lease_price_project_code_status_idx" ON "sale_lease_price"("project_code", "status");

-- CreateIndex
CREATE UNIQUE INDEX "sale_lease_prospect_code_key" ON "sale_lease_prospect"("code");

-- CreateIndex
CREATE INDEX "sale_lease_prospect_project_code_status_idx" ON "sale_lease_prospect"("project_code", "status");

-- CreateIndex
CREATE UNIQUE INDEX "sale_lease_code_key" ON "sale_lease"("code");

-- CreateIndex
CREATE INDEX "sale_lease_project_code_status_idx" ON "sale_lease"("project_code", "status");

-- CreateIndex
CREATE INDEX "sale_lease_line_unit_id_idx" ON "sale_lease_line"("unit_id");

-- CreateIndex
CREATE UNIQUE INDEX "sale_lease_line_lease_id_unit_id_key" ON "sale_lease_line"("lease_id", "unit_id");

-- CreateIndex
CREATE INDEX "sale_lease_period_due_on_idx" ON "sale_lease_period"("due_on");

-- CreateIndex
CREATE UNIQUE INDEX "sale_lease_period_lease_id_no_key" ON "sale_lease_period"("lease_id", "no");

-- CreateIndex
CREATE UNIQUE INDEX "sale_lease_offer_code_key" ON "sale_lease_offer"("code");

-- CreateIndex
CREATE INDEX "sale_lease_offer_unit_id_idx" ON "sale_lease_offer"("unit_id");

-- CreateIndex
CREATE UNIQUE INDEX "sale_repair_code_key" ON "sale_repair"("code");

-- CreateIndex
CREATE INDEX "sale_repair_project_code_status_idx" ON "sale_repair"("project_code", "status");

-- CreateIndex
CREATE UNIQUE INDEX "sale_title_batch_code_key" ON "sale_title_batch"("code");

-- CreateIndex
CREATE INDEX "sale_title_batch_project_code_idx" ON "sale_title_batch"("project_code");

-- CreateIndex
CREATE INDEX "sale_title_batch_id_idx" ON "sale_title"("batch_id");

-- CreateIndex
CREATE UNIQUE INDEX "sale_title_project_code_unit_code_key" ON "sale_title"("project_code", "unit_code");

-- CreateIndex
CREATE UNIQUE INDEX "sale_title_count_month_key" ON "sale_title_count"("month");

-- AddForeignKey
ALTER TABLE "sale_lease_line" ADD CONSTRAINT "sale_lease_line_lease_id_fkey" FOREIGN KEY ("lease_id") REFERENCES "sale_lease"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_lease_line" ADD CONSTRAINT "sale_lease_line_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "sale_unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_lease_period" ADD CONSTRAINT "sale_lease_period_lease_id_fkey" FOREIGN KEY ("lease_id") REFERENCES "sale_lease"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_repair" ADD CONSTRAINT "sale_repair_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "sale_unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_title" ADD CONSTRAINT "sale_title_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "sale_title_batch"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Leasing (QT-08…10) for the Giám đốc Ban and the lease manager, pink books (QT-14) for the Giám đốc Ban and the pink-book officer.
UPDATE "position" SET "permissions" = array_append("permissions", 'sale.lease') WHERE "code" IN ('HOME-BKD-01', 'HOME-BKD-03') AND NOT ('sale.lease' = ANY("permissions"));
UPDATE "position" SET "permissions" = array_append("permissions", 'sale.title') WHERE "code" IN ('HOME-BKD-01', 'HOME-BKD-07') AND NOT ('sale.title' = ANY("permissions"));
