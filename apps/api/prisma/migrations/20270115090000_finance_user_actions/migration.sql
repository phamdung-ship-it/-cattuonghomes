ALTER TABLE "spend_request" ADD COLUMN "plan_line_id" UUID;
CREATE INDEX "spend_request_plan_line_id_idx" ON "spend_request"("plan_line_id");

ALTER TABLE "spend_payment" ADD COLUMN "credit_limit_id" UUID, ADD COLUMN "term_loan_id" UUID, ADD COLUMN "drawdown_no" TEXT NOT NULL DEFAULT '', ADD COLUMN "loan_transaction_id" UUID;

ALTER TABLE "intercompany_transfer" ADD COLUMN "scope" TEXT NOT NULL DEFAULT 'BLOCK';

CREATE TABLE "cash_receipt" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "received_on" DATE NOT NULL,
    "amount" DECIMAL(18,0) NOT NULL,
    "account_id" UUID NOT NULL,
    "account" TEXT NOT NULL,
    "entity_code" TEXT NOT NULL,
    "plan_line_id" UUID,
    "category" TEXT NOT NULL,
    "project_code" TEXT,
    "counterparty" TEXT NOT NULL DEFAULT '',
    "content" TEXT NOT NULL DEFAULT '',
    "voucher_no" TEXT NOT NULL DEFAULT '',
    "credit_limit_id" UUID,
    "term_loan_id" UUID,
    "drawdown_no" TEXT NOT NULL DEFAULT '',
    "loan_due_on" DATE,
    "loan_transaction_id" UUID,
    "search" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "cash_receipt_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "cash_receipt_code_key" ON "cash_receipt"("code");
CREATE INDEX "cash_receipt_received_on_idx" ON "cash_receipt"("received_on");
CREATE INDEX "cash_receipt_plan_line_id_idx" ON "cash_receipt"("plan_line_id");

CREATE TABLE "savings_book" (
    "id" UUID NOT NULL,
    "entity_code" TEXT NOT NULL,
    "book_no" TEXT NOT NULL,
    "bank" TEXT NOT NULL,
    "deposit_on" DATE NOT NULL,
    "matures_on" DATE NOT NULL,
    "amount" DECIMAL(18,0) NOT NULL,
    "rate" DECIMAL(6,3) NOT NULL DEFAULT 0,
    "settled_on" DATE,
    "note" TEXT NOT NULL DEFAULT '',
    "search" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "savings_book_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "savings_book_bank_book_no_key" ON "savings_book"("bank", "book_no");
