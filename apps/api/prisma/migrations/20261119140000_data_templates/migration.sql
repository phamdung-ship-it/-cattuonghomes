ALTER TABLE "project" ADD COLUMN "extra" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "work" ADD COLUMN "extra" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "standard_item" ADD COLUMN "extra" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "package" ADD COLUMN "extra" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "contract" ADD COLUMN "extra" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "budget_line" ADD COLUMN "extra" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "term_loan" ADD COLUMN "extra" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "guarantee" ADD COLUMN "extra" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "legal_document" ADD COLUMN "extra" JSONB NOT NULL DEFAULT '{}';

CREATE TABLE "partner" (
    "tax_code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "short_name" TEXT NOT NULL DEFAULT '',
    "role" TEXT NOT NULL,
    "address" TEXT NOT NULL DEFAULT '',
    "representative" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "bank" TEXT NOT NULL,
    "account_no" TEXT NOT NULL,
    "branch" TEXT NOT NULL DEFAULT '',
    "profile" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "search" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "partner_pkey" PRIMARY KEY ("tax_code")
);

CREATE TABLE "project_account" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "owner" TEXT NOT NULL,
    "bank" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "branch" TEXT NOT NULL DEFAULT '',
    "purpose" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "project_account_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "project_account_bank_number_key" ON "project_account"("bank", "number");
