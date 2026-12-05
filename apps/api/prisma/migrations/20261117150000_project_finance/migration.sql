-- CreateEnum
CREATE TYPE "BudgetScope" AS ENUM ('PROJECT', 'OPERATING');

-- CreateEnum
CREATE TYPE "SpendKind" AS ENUM ('CONTRACT_PAYMENT', 'ADVANCE', 'SETTLEMENT', 'EXPENSE');

-- CreateEnum
CREATE TYPE "SpendStatus" AS ENUM ('DRAFT', 'IN_APPROVAL', 'APPROVED', 'REJECTED', 'CANCELLED', 'EXPORTED', 'PAID_PART', 'PAID');

-- CreateEnum
CREATE TYPE "CashDirection" AS ENUM ('IN', 'OUT');

-- CreateTable
CREATE TABLE "budget_line" (
    "id" UUID NOT NULL,
    "scope" "BudgetScope" NOT NULL,
    "project_code" TEXT,
    "lot_code" TEXT,
    "cost_group_code" TEXT,
    "fiscal_year" INTEGER,
    "department_code" TEXT,
    "category" TEXT,
    "name" TEXT NOT NULL,
    "amount" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "quarters" DECIMAL(5,2)[] DEFAULT ARRAY[]::DECIMAL(5,2)[],
    "pending_amount" DECIMAL(18,0),
    "pending_reason" TEXT,
    "approval_request_id" UUID,
    "approved_at" TIMESTAMP(3),
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "budget_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "spend_request" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "kind" "SpendKind" NOT NULL,
    "project_code" TEXT,
    "budget_line_id" UUID,
    "contract_id" UUID,
    "payment_claim_id" UUID,
    "advance_id" UUID,
    "payee" TEXT NOT NULL,
    "bank_account" TEXT NOT NULL DEFAULT '',
    "purpose" TEXT NOT NULL,
    "amount" DECIMAL(18,0) NOT NULL,
    "due_on" DATE NOT NULL,
    "settle_by" DATE,
    "over_budget" BOOLEAN NOT NULL DEFAULT false,
    "over_reason" TEXT,
    "status" "SpendStatus" NOT NULL DEFAULT 'DRAFT',
    "approval_request_id" UUID,
    "exported_at" TIMESTAMP(3),
    "paid_amount" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "created_by_id" UUID NOT NULL,
    "search" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "spend_request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "spend_payment" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "paid_on" DATE NOT NULL,
    "amount" DECIMAL(18,0) NOT NULL,
    "voucher_no" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "spend_payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_plan_line" (
    "id" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "direction" "CashDirection" NOT NULL,
    "category" TEXT NOT NULL,
    "project_code" TEXT,
    "amount" DECIMAL(18,0) NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cash_plan_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_balance" (
    "id" UUID NOT NULL,
    "on" DATE NOT NULL,
    "account" TEXT NOT NULL,
    "amount" DECIMAL(18,0) NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cash_balance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_actual" (
    "id" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "project_code" TEXT,
    "cost_group_code" TEXT,
    "department_code" TEXT,
    "category" TEXT,
    "amount" DECIMAL(18,0) NOT NULL,
    "imported_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_actual_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_debt" (
    "id" UUID NOT NULL,
    "as_of" DATE NOT NULL,
    "contract_number" TEXT NOT NULL,
    "partner" TEXT NOT NULL DEFAULT '',
    "amount" DECIMAL(18,0) NOT NULL,
    "imported_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmed_at" TIMESTAMP(3),
    "confirmed_by_id" UUID,
    "note" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "ledger_debt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "budget_line_scope_project_code_idx" ON "budget_line"("scope", "project_code");

-- CreateIndex
CREATE INDEX "budget_line_scope_fiscal_year_idx" ON "budget_line"("scope", "fiscal_year");

-- CreateIndex
CREATE UNIQUE INDEX "spend_request_code_key" ON "spend_request"("code");

-- CreateIndex
CREATE UNIQUE INDEX "spend_request_payment_claim_id_key" ON "spend_request"("payment_claim_id");

-- CreateIndex
CREATE INDEX "spend_request_status_idx" ON "spend_request"("status");

-- CreateIndex
CREATE INDEX "spend_request_project_code_idx" ON "spend_request"("project_code");

-- CreateIndex
CREATE INDEX "spend_request_created_by_id_kind_idx" ON "spend_request"("created_by_id", "kind");

-- CreateIndex
CREATE INDEX "spend_payment_request_id_idx" ON "spend_payment"("request_id");

-- CreateIndex
CREATE INDEX "cash_plan_line_month_idx" ON "cash_plan_line"("month");

-- CreateIndex
CREATE UNIQUE INDEX "cash_balance_on_account_key" ON "cash_balance"("on", "account");

-- CreateIndex
CREATE INDEX "ledger_actual_month_idx" ON "ledger_actual"("month");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_debt_as_of_contract_number_key" ON "ledger_debt"("as_of", "contract_number");

-- AddForeignKey
ALTER TABLE "spend_request" ADD CONSTRAINT "spend_request_budget_line_id_fkey" FOREIGN KEY ("budget_line_id") REFERENCES "budget_line"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "spend_payment" ADD CONSTRAINT "spend_payment_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "spend_request"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "contract" ADD COLUMN "budget_line_id" UUID;

ALTER TABLE "spend_request" ADD CONSTRAINT "spend_request_advance_id_fkey" FOREIGN KEY ("advance_id") REFERENCES "spend_request"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Rights of the finance screens (Phụ lục H §7, Quy chế tài chính Điều 4, 17).
UPDATE "position" SET "permissions" = array_append("permissions", 'fin.view')
WHERE "code" IN ('HOME-BOD-01', 'HOME-PMO-01', 'HOME-PMO-04', 'HOME-FIN-01', 'HOME-FIN-02', 'HOME-IC-01') AND NOT ('fin.view' = ANY("permissions"));
UPDATE "position" SET "permissions" = array_append("permissions", 'fin.budget')
WHERE "code" IN ('HOME-PMO-04', 'HOME-FIN-01') AND NOT ('fin.budget' = ANY("permissions"));
UPDATE "position" SET "permissions" = array_append("permissions", 'fin.pay')
WHERE "code" IN ('HOME-FIN-02') AND NOT ('fin.pay' = ANY("permissions"));
UPDATE "position" SET "permissions" = array_append("permissions", 'fin.cash')
WHERE "code" IN ('HOME-FIN-01', 'HOME-FIN-02') AND NOT ('fin.cash' = ANY("permissions"));
