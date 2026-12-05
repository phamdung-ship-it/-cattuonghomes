-- CreateEnum
CREATE TYPE "StatementStatus" AS ENUM ('PENDING', 'CONFIRMED', 'DISPUTED');

-- AlterTable
ALTER TABLE "project" ADD COLUMN     "appraisal_irr" DECIMAL(6,2);

-- AlterTable
ALTER TABLE "work" ADD COLUMN     "planned_revenue" DECIMAL(18,0),
ADD COLUMN     "saleable_area" DECIMAL(14,2);

-- AlterTable
ALTER TABLE "ledger_actual" ADD COLUMN     "work_code" TEXT;

-- AlterTable
ALTER TABLE "credit_limit" ADD COLUMN     "project_shares" JSONB NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "term_loan" ADD COLUMN     "project_shares" JSONB NOT NULL DEFAULT '[]';

-- CreateTable
CREATE TABLE "debt_statement" (
    "id" UUID NOT NULL,
    "contractor" TEXT NOT NULL,
    "as_of" DATE NOT NULL,
    "lines" JSONB NOT NULL DEFAULT '[]',
    "status" "StatementStatus" NOT NULL DEFAULT 'PENDING',
    "partner_note" TEXT NOT NULL DEFAULT '',
    "answered_at" TIMESTAMP(3),
    "answered_by_id" UUID,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "debt_statement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loan_condition" (
    "id" UUID NOT NULL,
    "limit_id" UUID,
    "term_loan_id" UUID,
    "text" TEXT NOT NULL,
    "due_on" DATE,
    "met_on" DATE,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "loan_condition_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "debt_statement_contractor_idx" ON "debt_statement"("contractor");

-- CreateIndex
CREATE INDEX "loan_condition_limit_id_idx" ON "loan_condition"("limit_id");

-- CreateIndex
CREATE INDEX "loan_condition_term_loan_id_idx" ON "loan_condition"("term_loan_id");

-- AddForeignKey
ALTER TABLE "loan_condition" ADD CONSTRAINT "loan_condition_limit_id_fkey" FOREIGN KEY ("limit_id") REFERENCES "credit_limit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_condition" ADD CONSTRAINT "loan_condition_term_loan_id_fkey" FOREIGN KEY ("term_loan_id") REFERENCES "term_loan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

