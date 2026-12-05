-- «Phiếu chi» of the Khối's app.
CREATE TABLE "sale_payment" (
  "id" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "contract_id" UUID,
  "project_code" TEXT NOT NULL,
  "group" TEXT NOT NULL,
  "amount" DECIMAL(18,0) NOT NULL,
  "paid_on" DATE NOT NULL,
  "payee" TEXT NOT NULL DEFAULT '',
  "method" TEXT NOT NULL DEFAULT 'BANK',
  "note" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'VALID',
  "cancel_reason" TEXT NOT NULL DEFAULT '',
  "created_by_id" UUID NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sale_payment_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "sale_payment_code_key" ON "sale_payment"("code");
CREATE INDEX "sale_payment_paid_on_idx" ON "sale_payment"("paid_on");
