CREATE TABLE "sale_loan_pay" (
    "id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "period_from" DATE NOT NULL,
    "period_to" DATE NOT NULL,
    "due_on" DATE NOT NULL,
    "amount" DECIMAL(18,0) NOT NULL,
    "paid_on" DATE,
    "paid_amount" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "note" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "sale_loan_pay_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "sale_loan_pay_contract_id_due_on_idx" ON "sale_loan_pay"("contract_id", "due_on");
ALTER TABLE "sale_loan_pay" ADD CONSTRAINT "sale_loan_pay_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "sale_contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;
