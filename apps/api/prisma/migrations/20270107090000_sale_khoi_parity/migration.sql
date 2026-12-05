ALTER TABLE "sale_customer" ADD COLUMN "phone2" TEXT NOT NULL DEFAULT '', ADD COLUMN "tax_code" TEXT NOT NULL DEFAULT '', ADD COLUMN "bank_account" TEXT NOT NULL DEFAULT '';
ALTER TABLE "sale_contract" ADD COLUMN "loan_status" TEXT, ADD COLUMN "loan_bank" TEXT NOT NULL DEFAULT '', ADD COLUMN "loan_doc3" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "sale_noxh_file" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "project_code" TEXT NOT NULL,
    "unit_id" UUID,
    "customer_id" UUID,
    "kind" TEXT NOT NULL DEFAULT 'BUY',
    "received_on" DATE NOT NULL,
    "plan_sign_on" DATE,
    "sign_place" TEXT NOT NULL DEFAULT '',
    "household" JSONB NOT NULL DEFAULT '[]',
    "target" TEXT NOT NULL DEFAULT '',
    "items" JSONB NOT NULL DEFAULT '[]',
    "supplement_note" TEXT NOT NULL DEFAULT '',
    "supplement_due" DATE,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "sxd_submit_on" DATE,
    "sxd_result" TEXT,
    "sxd_doc_no" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "sale_noxh_file_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "sale_noxh_file_code_key" ON "sale_noxh_file"("code");
CREATE INDEX "sale_noxh_file_project_code_idx" ON "sale_noxh_file"("project_code");

CREATE TABLE "sale_handover_notice" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "project_code" TEXT NOT NULL,
    "block" TEXT NOT NULL DEFAULT '',
    "doc_no" TEXT NOT NULL DEFAULT '',
    "from_on" DATE NOT NULL,
    "to_on" DATE NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "issued_on" DATE,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "sale_handover_notice_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "sale_handover_notice_code_key" ON "sale_handover_notice"("code");
