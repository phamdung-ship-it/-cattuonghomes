-- Receipt source (their «Nguồn»), receipts not counted while the other source is in use, and module-wide sales settings.
ALTER TABLE "sale_receipt" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'KD';

CREATE TABLE "sale_receipt_off" (
  "id" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "contract_id" UUID NOT NULL,
  "amount" DECIMAL(18,0) NOT NULL,
  "paid_on" DATE NOT NULL,
  "method" TEXT NOT NULL DEFAULT 'BANK',
  "bank_ref" TEXT NOT NULL DEFAULT '',
  "note" TEXT NOT NULL DEFAULT '',
  "source" TEXT NOT NULL,
  "created_by_id" UUID NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sale_receipt_off_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "sale_receipt_off_code_key" ON "sale_receipt_off"("code");
CREATE INDEX "sale_receipt_off_paid_on_idx" ON "sale_receipt_off"("paid_on");

CREATE TABLE "sale_option" (
  "key" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  "updated_by_id" UUID,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sale_option_pkey" PRIMARY KEY ("key")
);

ALTER TABLE "sale_debt_call" ADD COLUMN "content" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "next_on" DATE;

ALTER TABLE "sale_collect_plan_line" ADD COLUMN "fund_source" TEXT NOT NULL DEFAULT 'SELF',
  ADD COLUMN "scope" TEXT NOT NULL DEFAULT 'SALE',
  ADD COLUMN "explain" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "owner_id" UUID;
