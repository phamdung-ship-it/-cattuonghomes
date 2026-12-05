CREATE TABLE "sale_journal_entry" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "unit_code" TEXT NOT NULL,
    "on" DATE NOT NULL,
    "text" TEXT NOT NULL,
    "debit_account" TEXT NOT NULL DEFAULT '',
    "credit_account" TEXT NOT NULL DEFAULT '',
    "amount" DECIMAL(18,0) NOT NULL,
    "part" TEXT NOT NULL DEFAULT 'HOUSE',
    "note" TEXT NOT NULL DEFAULT '',
    "search" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "sale_journal_entry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "sale_journal_entry_project_code_unit_code_on_idx" ON "sale_journal_entry"("project_code", "unit_code", "on");
CREATE INDEX "sale_journal_entry_on_idx" ON "sale_journal_entry"("on");

CREATE TABLE "sale_debt_note" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "unit_code" TEXT NOT NULL,
    "side" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "parent_id" UUID,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "sale_debt_note_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "sale_debt_note_project_code_unit_code_idx" ON "sale_debt_note"("project_code", "unit_code");
CREATE INDEX "sale_debt_note_side_status_idx" ON "sale_debt_note"("side", "status");
ALTER TABLE "sale_debt_note" ADD CONSTRAINT "sale_debt_note_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "sale_debt_note"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "sale_debt_call" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "unit_code" TEXT NOT NULL,
    "called_at" TIMESTAMP(3) NOT NULL,
    "outcome" TEXT NOT NULL,
    "promised_on" DATE,
    "note" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "sale_debt_call_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "sale_debt_call_project_code_unit_code_idx" ON "sale_debt_call"("project_code", "unit_code");
