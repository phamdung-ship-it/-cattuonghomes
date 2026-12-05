-- «HĐ thỏa thuận hoàn thiện» of the Khối's app.
CREATE TABLE "sale_finish_contract" (
  "id" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "contract_no" TEXT,
  "contract_id" UUID NOT NULL,
  "value" DECIMAL(18,0) NOT NULL,
  "discount" DECIMAL(18,0) NOT NULL DEFAULT 0,
  "signed_on" DATE,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "note" TEXT NOT NULL DEFAULT '',
  "created_by_id" UUID NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sale_finish_contract_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "sale_finish_contract_code_key" ON "sale_finish_contract"("code");
CREATE UNIQUE INDEX "sale_finish_contract_contract_no_key" ON "sale_finish_contract"("contract_no");
CREATE INDEX "sale_finish_contract_contract_id_idx" ON "sale_finish_contract"("contract_id");
