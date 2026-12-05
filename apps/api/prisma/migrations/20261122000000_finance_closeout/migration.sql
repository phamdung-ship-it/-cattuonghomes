-- CreateEnum
CREATE TYPE "TransferStatus" AS ENUM ('DRAFT', 'IN_APPROVAL', 'READY', 'SENT', 'CANCELLED');

-- CreateEnum
CREATE TYPE "FinanceReportKind" AS ENUM ('MONTH', 'QUARTER');

-- AlterTable
ALTER TABLE "spend_request" ADD COLUMN     "submitted_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "spend_invoice" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "file_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "series" TEXT NOT NULL DEFAULT '',
    "issued_on" DATE,
    "seller_name" TEXT NOT NULL,
    "seller_tax_code" TEXT NOT NULL,
    "before_tax" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "vat" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "total" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "issues" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "spend_invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transfer_order" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "account" TEXT NOT NULL,
    "status" "TransferStatus" NOT NULL DEFAULT 'DRAFT',
    "approval_request_id" UUID,
    "sent_on" DATE,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transfer_order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transfer_item" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "payee" TEXT NOT NULL,
    "bank" TEXT NOT NULL,
    "account_no" TEXT NOT NULL,
    "amount" DECIMAL(18,0) NOT NULL,
    "content" TEXT NOT NULL,

    CONSTRAINT "transfer_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_report" (
    "id" UUID NOT NULL,
    "kind" "FinanceReportKind" NOT NULL,
    "period" TEXT NOT NULL,
    "figures" JSONB NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "approved_at" TIMESTAMP(3),
    "approved_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "finance_report_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "spend_invoice_seller_tax_code_number_idx" ON "spend_invoice"("seller_tax_code", "number");

-- CreateIndex
CREATE UNIQUE INDEX "spend_invoice_request_id_file_id_key" ON "spend_invoice"("request_id", "file_id");

-- CreateIndex
CREATE UNIQUE INDEX "transfer_order_code_key" ON "transfer_order"("code");

-- CreateIndex
CREATE INDEX "transfer_order_status_idx" ON "transfer_order"("status");

-- CreateIndex
CREATE INDEX "transfer_item_order_id_idx" ON "transfer_item"("order_id");

-- CreateIndex
CREATE INDEX "transfer_item_request_id_idx" ON "transfer_item"("request_id");

-- CreateIndex
CREATE UNIQUE INDEX "finance_report_kind_period_key" ON "finance_report"("kind", "period");

-- AddForeignKey
ALTER TABLE "spend_invoice" ADD CONSTRAINT "spend_invoice_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "spend_request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfer_item" ADD CONSTRAINT "transfer_item_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "transfer_order"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Requests already sent keep their real start for the time limits.
UPDATE "spend_request" s SET "submitted_at" = a."created_at" FROM "approval_request" a WHERE a."id" = s."approval_request_id" AND s."submitted_at" IS NULL;
