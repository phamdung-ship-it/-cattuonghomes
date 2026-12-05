-- CreateEnum
CREATE TYPE "ContractAcceptanceKind" AS ENUM ('PERIOD', 'COMPLETION', 'TERMINATION');

-- CreateEnum
CREATE TYPE "InvoiceKind" AS ENUM ('ADVANCE', 'ACCEPTANCE', 'SETTLEMENT', 'ADJUSTMENT', 'OTHER');

-- CreateEnum
CREATE TYPE "ContractEventKind" AS ENUM ('SIGNED', 'STARTED', 'EXTENDED', 'SUSPENDED', 'RESUMED', 'COMPLETED', 'TERMINATED', 'LIQUIDATED', 'OTHER');

-- CreateEnum
CREATE TYPE "GroupTier" AS ENUM ('A_B', 'B_B1', 'B1_B2', 'OTHER');

-- CreateEnum
CREATE TYPE "GroupContractStatus" AS ENUM ('DRAFT', 'AWAITING_SIGNATURE', 'EFFECTIVE', 'IN_PROGRESS', 'SUSPENDED', 'COMPLETED', 'SETTLED', 'LIQUIDATED', 'TERMINATED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "GroupEntryKind" AS ENUM ('OPENING', 'APPENDIX', 'ADVANCE', 'ACCEPTANCE', 'PAYMENT', 'ADVANCE_RECOVERY', 'RETENTION', 'RETENTION_RELEASE', 'SETTLEMENT');

-- AlterTable
ALTER TABLE "contract" ADD COLUMN     "advance_max" DECIMAL(18,0),
ADD COLUMN     "cost_code" TEXT,
ADD COLUMN     "flags" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "party_a" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "payment_term_days" INTEGER,
ADD COLUMN     "source_key" TEXT,
ADD COLUMN     "tax_amount" DECIMAL(18,0),
ADD COLUMN     "value_before_tax" DECIMAL(18,0),
ADD COLUMN     "vat_rate" DECIMAL(5,2);

-- CreateTable
CREATE TABLE "cost_code" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "short_name" TEXT NOT NULL DEFAULT '',
    "level" INTEGER NOT NULL DEFAULT 1,
    "parent_code" TEXT,
    "in_tmdt" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT NOT NULL DEFAULT '',
    "search" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cost_code_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "contract_acceptance" (
    "id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "kind" "ContractAcceptanceKind" NOT NULL DEFAULT 'PERIOD',
    "minutes_on" DATE NOT NULL,
    "from_on" DATE,
    "to_on" DATE,
    "minutes_ref" TEXT NOT NULL DEFAULT '',
    "value_before_tax" DECIMAL(18,0) NOT NULL,
    "tax" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "value" DECIMAL(18,0) NOT NULL,
    "extra_value" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "appendix_id" UUID,
    "note" TEXT NOT NULL DEFAULT '',
    "source_key" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contract_acceptance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_advance" (
    "id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "requested_on" DATE NOT NULL,
    "docs_complete_on" DATE,
    "amount" DECIMAL(18,0) NOT NULL,
    "document_ref" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "source_key" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contract_advance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_invoice" (
    "id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "symbol" TEXT NOT NULL DEFAULT '',
    "number" TEXT NOT NULL,
    "issued_on" DATE NOT NULL,
    "kind" "InvoiceKind" NOT NULL DEFAULT 'ACCEPTANCE',
    "seller_tax_code" TEXT NOT NULL DEFAULT '',
    "seller_name" TEXT NOT NULL DEFAULT '',
    "before_tax" DECIMAL(18,0) NOT NULL,
    "vat_rate" DECIMAL(5,2),
    "tax" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "total" DECIMAL(18,0) NOT NULL,
    "acceptance_id" UUID,
    "advance_id" UUID,
    "claim_id" UUID,
    "checked" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT NOT NULL DEFAULT '',
    "source_key" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contract_invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_event" (
    "id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "kind" "ContractEventKind" NOT NULL,
    "on" DATE NOT NULL,
    "effective_on" DATE,
    "reason" TEXT NOT NULL DEFAULT '',
    "basis_ref" TEXT NOT NULL DEFAULT '',
    "sunk_cost" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contract_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "group_contract" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tier" "GroupTier" NOT NULL,
    "parent_id" UUID,
    "party_a" TEXT NOT NULL DEFAULT '',
    "party_b" TEXT NOT NULL DEFAULT '',
    "partner_tax_code" TEXT,
    "value" DECIMAL(18,0),
    "signed_on" DATE,
    "status" "GroupContractStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "needs_confirmation" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT NOT NULL DEFAULT '',
    "source_key" TEXT,
    "search" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "group_contract_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "group_contract_item" (
    "id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "category" TEXT,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL DEFAULT '',
    "quantity" DECIMAL(18,4) NOT NULL,
    "unit_price" DECIMAL(18,2) NOT NULL,
    "amount" DECIMAL(18,0) NOT NULL,

    CONSTRAINT "group_contract_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "group_contract_entry" (
    "id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "kind" "GroupEntryKind" NOT NULL,
    "ref_code" TEXT,
    "on" DATE,
    "description" TEXT NOT NULL,
    "debit" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "credit" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "info" DECIMAL(18,0),
    "batch" UUID,
    "manual" BOOLEAN NOT NULL DEFAULT false,
    "source_key" TEXT,
    "created_by_id" UUID,
    "cancelled_at" TIMESTAMP(3),
    "cancelled_by_id" UUID,
    "cancel_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "group_contract_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "group_contract_acceptance" (
    "id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "planned_on" DATE,
    "actual_on" DATE,
    "minutes_no" TEXT,
    "value" DECIMAL(18,0),
    "cumulative_pct" DECIMAL(5,2),
    "result" TEXT,
    "note" TEXT NOT NULL DEFAULT '',
    "source_key" TEXT,

    CONSTRAINT "group_contract_acceptance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "group_contract_appendix" (
    "id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "kind" TEXT,
    "source_key" TEXT,

    CONSTRAINT "group_contract_appendix_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "contract_acceptance_source_key_key" ON "contract_acceptance"("source_key");

-- CreateIndex
CREATE UNIQUE INDEX "contract_acceptance_contract_id_number_key" ON "contract_acceptance"("contract_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "contract_advance_source_key_key" ON "contract_advance"("source_key");

-- CreateIndex
CREATE UNIQUE INDEX "contract_advance_contract_id_number_key" ON "contract_advance"("contract_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "contract_invoice_source_key_key" ON "contract_invoice"("source_key");

-- CreateIndex
CREATE UNIQUE INDEX "contract_invoice_contract_id_symbol_number_key" ON "contract_invoice"("contract_id", "symbol", "number");

-- CreateIndex
CREATE INDEX "contract_event_contract_id_on_idx" ON "contract_event"("contract_id", "on");

-- CreateIndex
CREATE UNIQUE INDEX "group_contract_source_key_key" ON "group_contract"("source_key");

-- CreateIndex
CREATE INDEX "group_contract_project_code_tier_idx" ON "group_contract"("project_code", "tier");

-- CreateIndex
CREATE INDEX "group_contract_item_contract_id_line_no_idx" ON "group_contract_item"("contract_id", "line_no");

-- CreateIndex
CREATE UNIQUE INDEX "group_contract_entry_source_key_key" ON "group_contract_entry"("source_key");

-- CreateIndex
CREATE INDEX "group_contract_entry_contract_id_idx" ON "group_contract_entry"("contract_id");

-- CreateIndex
CREATE UNIQUE INDEX "group_contract_acceptance_source_key_key" ON "group_contract_acceptance"("source_key");

-- CreateIndex
CREATE INDEX "group_contract_acceptance_contract_id_idx" ON "group_contract_acceptance"("contract_id");

-- CreateIndex
CREATE UNIQUE INDEX "group_contract_appendix_source_key_key" ON "group_contract_appendix"("source_key");

-- CreateIndex
CREATE INDEX "group_contract_appendix_contract_id_idx" ON "group_contract_appendix"("contract_id");

-- CreateIndex
CREATE UNIQUE INDEX "contract_source_key_key" ON "contract"("source_key");

-- AddForeignKey
ALTER TABLE "contract" ADD CONSTRAINT "contract_cost_code_fkey" FOREIGN KEY ("cost_code") REFERENCES "cost_code"("code") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cost_code" ADD CONSTRAINT "cost_code_parent_code_fkey" FOREIGN KEY ("parent_code") REFERENCES "cost_code"("code") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_acceptance" ADD CONSTRAINT "contract_acceptance_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_advance" ADD CONSTRAINT "contract_advance_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_invoice" ADD CONSTRAINT "contract_invoice_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_event" ADD CONSTRAINT "contract_event_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_contract" ADD CONSTRAINT "group_contract_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "group_contract"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_contract_item" ADD CONSTRAINT "group_contract_item_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "group_contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_contract_entry" ADD CONSTRAINT "group_contract_entry_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "group_contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_contract_acceptance" ADD CONSTRAINT "group_contract_acceptance_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "group_contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_contract_appendix" ADD CONSTRAINT "group_contract_appendix_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "group_contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

