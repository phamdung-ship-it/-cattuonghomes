-- CreateEnum
CREATE TYPE "CreditLimitStatus" AS ENUM ('ACTIVE', 'RENEWED', 'CLOSED');
-- CreateEnum
CREATE TYPE "LoanTransactionKind" AS ENUM ('DRAW', 'REPAY');
-- CreateEnum
CREATE TYPE "GuaranteeKind" AS ENUM ('ADVANCE', 'PERFORMANCE', 'WARRANTY', 'BUYER', 'OTHER');
-- CreateEnum
CREATE TYPE "GuaranteeStatus" AS ENUM ('ACTIVE', 'RELEASED');
-- AlterTable
ALTER TABLE "spend_payment" ADD COLUMN     "account" TEXT NOT NULL DEFAULT '';
-- CreateTable
CREATE TABLE "credit_limit" (
    "id" UUID NOT NULL,
    "entity_code" TEXT,
    "bank" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "total" DECIMAL(18,0) NOT NULL,
    "eligible" DECIMAL(18,0),
    "initial_drawn" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "as_of" DATE,
    "expires_on" DATE,
    "status" "CreditLimitStatus" NOT NULL DEFAULT 'ACTIVE',
    "renewed_to_id" UUID,
    "renewed_on" DATE,
    "note" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "credit_limit_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "loan_transaction" (
    "id" UUID NOT NULL,
    "limit_id" UUID NOT NULL,
    "kind" "LoanTransactionKind" NOT NULL,
    "on" DATE NOT NULL,
    "receipt_no" TEXT NOT NULL,
    "amount" DECIMAL(18,0) NOT NULL,
    "interest" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "due_on" DATE,
    "rate" DECIMAL(6,3),
    "project_code" TEXT,
    "note" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "loan_transaction_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "term_loan" (
    "id" UUID NOT NULL,
    "entity_code" TEXT,
    "bank" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "signed_on" DATE,
    "drawn_on" DATE,
    "matures_on" DATE,
    "credit" DECIMAL(18,0) NOT NULL,
    "principal" DECIMAL(18,0) NOT NULL,
    "rate" DECIMAL(6,3),
    "project_code" TEXT,
    "note" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "term_loan_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "term_installment" (
    "id" UUID NOT NULL,
    "loan_id" UUID NOT NULL,
    "no" INTEGER NOT NULL,
    "due_on" DATE NOT NULL,
    "principal" DECIMAL(18,0) NOT NULL,
    "interest" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "paid_principal" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "paid_interest" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "paid_on" DATE,
    "note" TEXT NOT NULL DEFAULT '',
    CONSTRAINT "term_installment_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "guarantee" (
    "id" UUID NOT NULL,
    "kind" "GuaranteeKind" NOT NULL,
    "number" TEXT NOT NULL,
    "bank" TEXT NOT NULL,
    "party" TEXT NOT NULL,
    "amount" DECIMAL(18,0) NOT NULL,
    "issued_on" DATE,
    "expires_on" DATE NOT NULL,
    "contract_id" UUID,
    "project_code" TEXT,
    "status" "GuaranteeStatus" NOT NULL DEFAULT 'ACTIVE',
    "released_on" DATE,
    "note" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "guarantee_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE UNIQUE INDEX "credit_limit_number_key" ON "credit_limit"("number");
-- CreateIndex
CREATE INDEX "loan_transaction_limit_id_receipt_no_idx" ON "loan_transaction"("limit_id", "receipt_no");
-- CreateIndex
CREATE UNIQUE INDEX "term_loan_number_key" ON "term_loan"("number");
-- CreateIndex
CREATE UNIQUE INDEX "term_installment_loan_id_no_key" ON "term_installment"("loan_id", "no");
-- CreateIndex
CREATE UNIQUE INDEX "guarantee_bank_number_key" ON "guarantee"("bank", "number");
-- AddForeignKey
ALTER TABLE "loan_transaction" ADD CONSTRAINT "loan_transaction_limit_id_fkey" FOREIGN KEY ("limit_id") REFERENCES "credit_limit"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "term_installment" ADD CONSTRAINT "term_installment_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "term_loan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
