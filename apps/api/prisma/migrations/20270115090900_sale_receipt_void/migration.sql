-- «Hủy phiếu thu»: cancelled receipts leave sale_receipt and are kept here.
CREATE TABLE "sale_receipt_void" (
  "id" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "contract_id" UUID,
  "installment_id" UUID,
  "booking_id" UUID,
  "kind" TEXT NOT NULL,
  "amount" DECIMAL(18,0) NOT NULL,
  "paid_on" DATE NOT NULL,
  "method" TEXT NOT NULL,
  "account" TEXT NOT NULL DEFAULT '',
  "bank_ref" TEXT NOT NULL DEFAULT '',
  "note" TEXT NOT NULL DEFAULT '',
  "created_by_id" UUID NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL,
  "reason" TEXT NOT NULL,
  "cancelled_by_id" UUID NOT NULL,
  "cancelled_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sale_receipt_void_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "sale_receipt_void_code_key" ON "sale_receipt_void"("code");
CREATE INDEX "sale_receipt_void_paid_on_idx" ON "sale_receipt_void"("paid_on");
